import path from 'node:path';
import pg from 'pg';
import { migrar } from '../../src/server/migraciones';
import { asegurarEntornoDePruebas, conBase, PREFIJO, URL_ADMIN } from './entorno';

export const PLANTILLA = `${PREFIJO}plantilla`;
export default async function preparar() {
  asegurarEntornoDePruebas(URL_ADMIN);
  const c = new pg.Client({ connectionString: URL_ADMIN }); await c.connect();
  const limpiar = async () => { for (const f of (await c.query(`SELECT datname FROM pg_database WHERE datname LIKE $1`, [`${PREFIJO}%`])).rows) if (f.datname.startsWith(PREFIJO)) await c.query(`DROP DATABASE IF EXISTS "${f.datname}" WITH (FORCE)`); };
  await limpiar(); await c.query(`CREATE DATABASE "${PLANTILLA}"`);
  await migrar({ url: conBase(PLANTILLA), carpeta: path.resolve('migraciones'), claveServidor: 'solo-pruebas' });
  // Al terminar se eliminan todas las bases efímeras.
  return async () => { await limpiar(); await c.end(); };
}
