// Servidor de las pruebas de navegador. Crea dos instalaciones desechables:
// una vacía, como quedaría tras instalar, y otra con una cartera de prueba.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { crearInvitacion } from '../../src/server/autenticacion';
import { sumarDias } from '../../src/shared/dominio';
import { avanzar, cambiar, cerrarMes, crearEntorno, crearEscenario, crearIdea, hastaL2, hastaL3, montarSeries, validarReales, type Escenario, type Persona } from '../integracion/ayuda';
import preparar from '../integracion/preparar';

export const PUERTOS = { vacia: 4571, cartera: 4572 }; export const ESTADO = path.resolve('test-results/estado-navegador.json');
const web = path.resolve('dist/web'); const url = (p: number) => `http://127.0.0.1:${p}`;

async function cartera(x: Escenario) {
  const { admin, transformacion: t, finanzas, responsable: r, lider, lider2 } = x; const hoy = (await r.ok('GET', '/yo')).hoy as string;
  for (const [tipo, l] of Object.entries({ centro: ['Centro uno', 'Centro dos', 'Centro tres'], marca: ['Marca uno', 'Marca dos'], canal: ['Canal uno', 'Canal dos'], pais: ['España', 'Portugal'], sociedad: ['Sociedad uno'], cuenta: ['Cuenta 600', 'Cuenta 700'] })) await admin.ok('POST', '/catalogos', { tipo, elementos: l.map((nombre, i) => ({ codigo: `${tipo.slice(0, 2).toUpperCase()}${i + 1}`, nombre })) });
  const { a, b } = await montarSeries(x); await validarReales(x); for (let m = 1; m <= 6; m++) await cerrarMes(x, m);
  const objetivo = (ambito: string, cts: number, extra = {}) => t.ok('POST', '/objetivos', { ejercicio: x.anio, ambito, importe_cts: cts, version_base: 0, vigente_desde: `${x.anio}-01-01`, motivo: 'Objetivo de prueba', ...extra });
  await objetivo('grupo', 180_000_000); await objetivo('programa', 180_000_000, { programa_id: x.programa }); await objetivo('frente', 160_000_000, { programa_id: x.programa, frente_id: x.frente });
  const mitad = (v: number) => Array.from({ length: 12 }, (_, m) => (m < 6 ? 0 : v * 100_000)); // Alta a mitad de ejercicio.
  const c = await hastaL3(x, { titulo: 'Optimización del embalaje secundario de prueba' }, mitad(12), 3); const d = await hastaL2(x, { titulo: 'Renegociación de transporte de prueba' });
  const e = await crearIdea(x, { titulo: 'Ajuste de turnos de envasado de prueba' }); await avanzar(x, e.codigo, [[lider, 'lider_frente']]); const f = await crearIdea(x, { titulo: 'Idea sin analizar de prueba' }); await hastaL3(x, { titulo: 'Mejora de seguridad de prueba', tipo: 'no_financiero' }, []);
  const g = await lider2.ok('POST', '/iniciativas', { titulo: 'Revisión de tarifas de prueba', frente_id: x.frente2 }); const semana = (p: Persona, id: string, v: Record<string, unknown>) => p.ok('POST', `/iniciativas/${id}/actualizaciones`, { version_base: 0, logros: 'Avance de prueba', proxima_accion: 'Siguiente paso de prueba', estado: 'verde', ...v });
  await semana(r, a.id, { estado: 'rojo', bloqueo: 'Falta una pieza de la línea', decision_solicitada: 'Autorizar la compra urgente de la pieza', decisor_id: x.direccion.id, fecha_limite: sumarDias(hoy, 4), expuesto_cts: 15_000_000 }); await semana(r, b.id, {}); await semana(r, c.id, { estado: 'ambar', bloqueo: 'Pendiente del proveedor' });
  await cambiar(r, d.codigo, { pais_id: null }); const solicitud = (await r.ok('POST', `/iniciativas/${f.id}/solicitudes`, { tipo: 'etapa' })).id;
  const reunion = (await t.ok('POST', '/reuniones', { programa_id: x.programa, frente_id: x.frente, fecha: hoy, titulo: 'Reunión semanal de prueba' })).id;
  await t.ok('POST', '/acciones', { titulo: 'Confirmar plazo con el proveedor', responsable_id: r.id, fecha: sumarDias(hoy, 3), iniciativa_id: a.id, reunion_id: reunion });
  return { a: a.codigo, b: b.codigo, c: c.codigo, d: d.codigo, e: e.codigo, f: f.codigo, g: g.codigo, solicitud, reunion, anio: x.anio, finanzas: finanzas.id };
}
const cerrarTodo: Array<() => Promise<unknown>> = [];
async function principal() {
  cerrarTodo.push(await preparar()); const [vacia, x] = await Promise.all([crearEntorno({ url: url(PUERTOS.vacia), web, correo: false }), crearEscenario({ url: url(PUERTOS.cartera), web })]); cerrarTodo.unshift(vacia.cerrar, x.e.cerrar);
  // La primera cuenta se crea igual que con la orden privada del operador.
  const [u] = await vacia.sql(`INSERT INTO app.usuarios (correo, nombre) VALUES ('operador@lacasa.prueba', 'Operación de prueba') RETURNING id`); await vacia.sql(`INSERT INTO app.asignaciones (usuario_id, rol) VALUES ($1, 'administrador')`, [u.id]); const { enlace } = await crearInvitacion(vacia.s, u.id, 'alta', null);
  const datos = await cartera(x); const personas = Object.fromEntries(Object.entries(x).filter((p): p is [string, Persona] => Boolean((p[1] as Persona)?.cookie)).map(([k, p]) => [k, { id: p.id, correo: p.correo, nombre: p.nombre, clave: p.clave, cookie: p.cookie, secreto: p.secreto }]));
  mkdirSync(path.dirname(ESTADO), { recursive: true }); writeFileSync(ESTADO, JSON.stringify({ urls: { vacia: url(PUERTOS.vacia), cartera: url(PUERTOS.cartera) }, invitacion: enlace, personas, datos }), { mode: 0o600 });
  await vacia.app.listen({ port: PUERTOS.vacia, host: '127.0.0.1' }); await x.e.app.listen({ port: PUERTOS.cartera, host: '127.0.0.1' }); console.log('Instalaciones de prueba listas');
}
let cerrando = false; const cerrar = async (codigo = 0) => { if (cerrando) return; cerrando = true; for (const f of cerrarTodo) await f().catch(() => undefined); process.exit(codigo); };
process.on('SIGTERM', () => void cerrar()); process.on('SIGINT', () => void cerrar()); principal().catch((e) => { console.error(e); void cerrar(1); });
