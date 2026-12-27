// Aplica las migraciones pendientes con el usuario propietario del esquema y
// prepara el usuario de conexión del servidor, sin privilegios propios.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

/** Migraciones que faltan, sin aplicar nada. Falla si la base es de una versión posterior o una migración aplicada cambió. */
export async function pendientes(c: pg.Client, carpeta: string): Promise<string[]> {
  const existe = (await c.query(`SELECT to_regclass('public.lacasa_migraciones') AS t`)).rows[0].t;
  const previas = new Map<string, string>(existe ? (await c.query('SELECT nombre, sha256 FROM public.lacasa_migraciones')).rows.map((f) => [f.nombre, f.sha256]) : []);
  const archivos = (await readdir(carpeta)).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort(); const faltan: string[] = [];
  for (const n of previas.keys()) if (!archivos.includes(n)) throw new Error(`La base tiene la migración ${n}, que no existe en esta versión. Usa una versión igual o posterior.`);
  for (const f of archivos) { const h = createHash('sha256').update(await readFile(path.join(carpeta, f))).digest('hex'); if (!previas.has(f)) faltan.push(f); else if (previas.get(f) !== h) throw new Error(`La migración ${f} cambió después de aplicarse.`); }
  return faltan;
}

export async function migrar(o: { url: string; ssl?: boolean; carpeta: string; claveServidor?: string; aviso?: (t: string) => void }): Promise<string[]> {
  const c = new pg.Client({ connectionString: o.url, ssl: o.ssl ? { rejectUnauthorized: true } : undefined });
  await c.connect(); const aplicadas: string[] = [];
  try {
    await c.query(`SELECT pg_advisory_lock(hashtext('lacasa.migraciones'))`);
    await c.query('CREATE TABLE IF NOT EXISTS public.lacasa_migraciones (nombre text PRIMARY KEY, sha256 text NOT NULL, aplicada_en timestamptz NOT NULL DEFAULT now())');
    for (const f of await pendientes(c, o.carpeta)) {
      const sql = await readFile(path.join(o.carpeta, f), 'utf8'); const h = createHash('sha256').update(sql).digest('hex');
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
