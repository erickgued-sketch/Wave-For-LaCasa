// Aplica las migraciones pendientes con el usuario propietario del esquema y
// prepara el usuario de conexión del servidor, sin privilegios propios.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';

export async function migrar(o: { url: string; ssl?: boolean; carpeta: string; claveServidor?: string; aviso?: (t: string) => void }): Promise<string[]> {
  const c = new pg.Client({ connectionString: o.url, ssl: o.ssl ? { rejectUnauthorized: true } : undefined });
  await c.connect(); const aplicadas: string[] = [];
  try {
    await c.query(`SELECT pg_advisory_lock(hashtext('lacasa.migraciones'))`);
    await c.query('CREATE TABLE IF NOT EXISTS public.lacasa_migraciones (nombre text PRIMARY KEY, sha256 text NOT NULL, aplicada_en timestamptz NOT NULL DEFAULT now())');
    const previas = new Map((await c.query('SELECT nombre, sha256 FROM public.lacasa_migraciones')).rows.map((f) => [f.nombre as string, f.sha256 as string]));
    const archivos = (await readdir(o.carpeta)).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
    for (const n of previas.keys()) if (!archivos.includes(n)) throw new Error(`La base tiene la migración ${n}, que no existe en esta versión. Usa una versión igual o posterior.`);
    for (const f of archivos) {
      const sql = await readFile(path.join(o.carpeta, f), 'utf8'); const h = createHash('sha256').update(sql).digest('hex');
      if (previas.has(f)) { if (previas.get(f) !== h) throw new Error(`La migración ${f} cambió después de aplicarse.`); continue; }
      await c.query('BEGIN');
      try { await c.query(sql); await c.query('INSERT INTO public.lacasa_migraciones (nombre, sha256) VALUES ($1, $2)', [f, h]); await c.query('COMMIT'); }
      catch (e) { await c.query('ROLLBACK'); throw new Error(`Falló ${f}: ${(e as Error).message}`); }
      aplicadas.push(f); o.aviso?.(`Aplicada ${f}`);
    }
    if (o.claveServidor) {
      const existe = (await c.query(`SELECT 1 FROM pg_roles WHERE rolname = 'lacasa_servidor'`)).rowCount;
      await c.query(`${existe ? 'ALTER' : 'CREATE'} ROLE lacasa_servidor LOGIN NOINHERIT PASSWORD ${c.escapeLiteral(o.claveServidor)}`);
      await c.query('GRANT lacasa_app, lacasa_auth, lacasa_tareas TO lacasa_servidor');
      o.aviso?.('Usuario de conexión del servidor preparado');
    }
    await c.query('REVOKE ALL ON public.lacasa_migraciones FROM PUBLIC');
  } finally { await c.end(); }
  return aplicadas;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const url = process.env.BD_URL_MIGRACION;
  if (!url) { console.error('Falta BD_URL_MIGRACION.'); process.exit(1); }
  const aqui = path.dirname(fileURLToPath(import.meta.url));
  migrar({ url, ssl: process.env.BD_SSL === 'si', carpeta: process.env.CARPETA_MIGRACIONES ?? path.resolve(aqui, '../../migraciones'), claveServidor: process.env.CLAVE_SERVIDOR_BD, aviso: (t) => console.log(t) })
    .then((l) => console.log(l.length ? `${l.length} migraciones aplicadas.` : 'La base ya está al día.'), (e: Error) => { console.error(e.message); process.exit(1); });
}
