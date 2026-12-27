// Orden de despliegue: aplica las migraciones pendientes. Se ejecuta antes de arrancar cada versión.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrar } from './migraciones';

const url = process.env.BD_URL_MIGRACION;
if (!url) { console.error('Falta BD_URL_MIGRACION.'); process.exit(1); }
const carpeta = process.env.CARPETA_MIGRACIONES ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../migraciones');
try {
  const l = await migrar({ url, ssl: process.env.BD_SSL === 'si', carpeta, claveServidor: process.env.CLAVE_SERVIDOR_BD, aviso: (t) => console.log(t) });
  console.log(l.length ? `Migraciones aplicadas: ${l.join(', ')}.` : 'La base ya está al día.');
} catch (e) { console.error((e as Error).message); process.exit(1); }
