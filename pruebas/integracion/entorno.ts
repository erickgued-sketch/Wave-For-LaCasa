// Salvaguarda: las pruebas crean y borran bases. Nunca pueden apuntar a producción.
export const PREFIJO = 'lacasa_pruebas_';
export function asegurarEntornoDePruebas(url: string, env: NodeJS.ProcessEnv = process.env): void {
  const u = new URL(url); const locales = ['127.0.0.1', 'localhost', '::1', '[::1]', 'postgres'];
  if (env.ENTORNO === 'produccion') throw new Error('Pruebas canceladas: ENTORNO=produccion.');
  if (!locales.includes(u.hostname)) throw new Error(`Pruebas canceladas: ${u.hostname} no es un servidor local de pruebas.`);
  for (const k of ['BD_URL', 'BD_URL_MIGRACION']) { const v = env[k]; if (!v) continue; const o = new URL(v); if (o.host === u.host && !o.pathname.slice(1).startsWith(PREFIJO)) throw new Error(`Pruebas canceladas: el servidor coincide con el configurado en ${k}.`); }
}
export const URL_ADMIN = process.env.PRUEBAS_BD_URL ?? 'postgres://postgres@127.0.0.1:55432/postgres';
export const conBase = (nombre: string, usuario?: string, clave?: string) => { const u = new URL(URL_ADMIN); u.pathname = `/${nombre}`; if (usuario) { u.username = usuario; u.password = clave ?? ''; } return u.toString(); };
