// Órdenes privadas del operador. Se ejecutan en el servidor, nunca desde la web.
//   admin comprobar                     valida la configuración y enumera las migraciones pendientes, sin cambiar nada
//   admin invitar-administrador --correo persona@empresa.es --nombre "Nombre" [--mostrar-enlace]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { crearAlmacen } from './almacen';
import { crearInvitacion, enviarInvitacion } from './autenticacion';
import { BaseDatos } from './bd';
import { leerConfig } from './config';
import { crearCorreo } from './correo';
import { pendientes } from './migraciones';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { correo: { type: 'string' }, nombre: { type: 'string' }, 'mostrar-enlace': { type: 'boolean' } } });
async function comprobar() {
  const config = leerConfig(); if (!process.env.BD_URL_MIGRACION) throw new Error('Falta BD_URL_MIGRACION.');
  await crearAlmacen(config).comprobar().catch(() => { throw new Error('El almacén de evidencias no responde o no permite escribir.'); });
  const c = new pg.Client({ connectionString: process.env.BD_URL_MIGRACION, ssl: config.BD_SSL === 'si' ? { rejectUnauthorized: true } : undefined }); await c.connect();
  try { const l = await pendientes(c, process.env.CARPETA_MIGRACIONES ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../migraciones')); console.log(`Configuración correcta. Migraciones pendientes: ${l.length ? l.join(', ') : 'ninguna'}.`); } finally { await c.end(); }
}
async function principal() {
  if (positionals[0] === 'comprobar') return comprobar();
  if (positionals[0] !== 'invitar-administrador' || !values.correo || !values.nombre) throw new Error('Uso: admin invitar-administrador --correo persona@empresa.es --nombre "Nombre y apellidos" [--mostrar-enlace]');
  if (!process.env.BD_URL_MIGRACION) throw new Error('Falta BD_URL_MIGRACION: esta orden requiere el usuario propietario de la base.');
  const config = leerConfig(); const correo = values.correo.trim().toLowerCase();
  const s = { config, bd: new BaseDatos(config), almacen: crearAlmacen(config), correo: crearCorreo(config) };
  if (!s.correo.disponible && !values['mostrar-enlace']) throw new Error('El correo no está configurado. Configura SMTP_URL o usa --mostrar-enlace en una consola privada.');
  const c = new pg.Client({ connectionString: process.env.BD_URL_MIGRACION, ssl: config.BD_SSL === 'si' ? { rejectUnauthorized: true } : undefined });
  await c.connect(); let id: string;
  try {
    await c.query('BEGIN'); await c.query(`SELECT pg_advisory_xact_lock(hashtext('lacasa.administradores'))`);
    const activo = (await c.query(`SELECT 1 FROM app.asignaciones a JOIN app.usuarios u ON u.id = a.usuario_id WHERE a.rol = 'administrador' AND u.estado = 'activo'`)).rowCount;
    if (activo) throw new Error('Ya hay una persona administradora activa. Las siguientes se invitan desde la aplicación.');
    const previo = (await c.query('SELECT id, estado FROM app.usuarios WHERE lower(correo) = $1', [correo])).rows[0];
    if (previo?.estado === 'desactivado') throw new Error('Esa cuenta está desactivada.');
    id = previo?.id ?? (await c.query('INSERT INTO app.usuarios (correo, nombre) VALUES ($1, $2) RETURNING id', [correo, values.nombre])).rows[0].id;
    await c.query(`INSERT INTO app.asignaciones (usuario_id, rol) VALUES ($1, 'administrador') ON CONFLICT DO NOTHING`, [id]);
    await c.query('COMMIT');
  } finally { await c.end(); }
  const { enlace, caduca } = await crearInvitacion(s, id, 'alta', null);
  if (await enviarInvitacion(s, correo, values.nombre, 'alta', enlace)) console.log('Invitación enviada por correo a la persona indicada.');
  if (values['mostrar-enlace']) console.log(`Enlace de un solo uso, válido hasta ${caduca.toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })}. Entrégalo solo a la persona destinataria:\n${enlace}`);
  await s.bd.cerrar();
}
principal().catch((e: Error) => { console.error(e.message); process.exit(1); });
