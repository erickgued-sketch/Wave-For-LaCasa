import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { crearAlmacen } from './almacen';
import { crearApp } from './app';
import { BaseDatos } from './bd';
import { leerConfig } from './config';
import { crearCorreo } from './correo';
import { iniciarTareas } from './tareas';

const config = leerConfig();
const servicios = { config, bd: new BaseDatos(config), almacen: crearAlmacen(config), correo: crearCorreo(config) };
await servicios.almacen.comprobar();
const app = crearApp(servicios, path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web'));
await app.listen({ port: config.PUERTO, host: '0.0.0.0' });
app.log.info({ revision: config.REVISION, entorno: config.ENTORNO }, 'LACASA en marcha');
const detener = config.TAREAS === 'si' ? iniciarTareas(servicios, app.log) : () => undefined;
for (const senal of ['SIGTERM', 'SIGINT'] as const) process.on(senal, () => { detener(); void app.close().then(() => servicios.bd.cerrar()).then(() => process.exit(0)); });
