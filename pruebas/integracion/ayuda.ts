import type { FastifyInstance } from 'fastify';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { crearAlmacen } from '../../src/server/almacen';
import { crearApp } from '../../src/server/app';
import { crearInvitacion } from '../../src/server/autenticacion';
import { BaseDatos } from '../../src/server/bd';
import { leerConfig } from '../../src/server/config';
import type { Servicios } from '../../src/server/contexto';
import { codigoTotp, pasoTotp } from '../../src/server/seguridad';
import type { Rol } from '../../src/shared/dominio';
import { milesACentimos, SERIES } from '../series';
import { conBase, PREFIJO, URL_ADMIN } from './entorno';

export interface Respuesta<T = any> { estado: number; datos: T; texto: string; cabeceras: Record<string, any> }
export interface Persona { id: string; correo: string; nombre: string; cookie: string; secreto?: string; clave: string; pedir: <T = any>(m: string, url: string, cuerpo?: unknown, extra?: Record<string, string>) => Promise<Respuesta<T>>; ok: <T = any>(m: string, url: string, cuerpo?: unknown) => Promise<T> }
export interface Entorno { app: FastifyInstance; s: Servicios; correos: Array<{ para: string; asunto: string; texto: string }>; sql: (q: string, v?: unknown[]) => Promise<any[]>; cerrar: () => Promise<void>; bd: string; reiniciar: () => Promise<void>; anonimo: Persona['pedir'] }

/** `url` y `web` solo se usan en las pruebas de navegador, que necesitan un servidor que escuche. */
export async function crearEntorno(o: { correo?: boolean; url?: string; web?: string } = {}): Promise<Entorno> {
  const url = o.url ?? 'https://lacasa.prueba';
  const bd = `${PREFIJO}${randomUUID().replaceAll('-', '').slice(0, 16)}`; const admin = new pg.Client({ connectionString: URL_ADMIN }); await admin.connect();
  // La copia de una plantilla exige que nadie más la use en ese instante.
  await admin.query(`SELECT pg_advisory_lock(hashtext('lacasa.pruebas.plantilla'))`); await admin.query(`CREATE DATABASE "${bd}" TEMPLATE "${PREFIJO}plantilla"`); await admin.query(`SELECT pg_advisory_unlock(hashtext('lacasa.pruebas.plantilla'))`);
  const carpeta = await mkdtemp(path.join(tmpdir(), 'lacasa-evidencias-')); const correos: Entorno['correos'] = [];
  const config = leerConfig({ ENTORNO: 'pruebas', URL_PUBLICA: url, BD_URL: conBase(bd, 'lacasa_servidor', 'solo-pruebas'), CLAVE_CIFRADO: randomBytes(32).toString('base64'), CLAVE_FIRMA: randomBytes(32).toString('base64'), ALMACEN_RUTA: carpeta, TAREAS: 'no' });
  const montar = (): Servicios => ({ config, bd: new BaseDatos(config), almacen: crearAlmacen(config), correo: { disponible: o.correo ?? false, enviar: async (para, asunto, texto) => { correos.push({ para, asunto, texto }); } } });
  const e = { s: montar(), correos, bd } as unknown as Entorno; e.app = crearApp(e.s, o.web); await e.app.ready();
  const directo = new pg.Client({ connectionString: conBase(bd) }); await directo.connect(); e.sql = async (q, v) => (await directo.query(q, v as unknown[])).rows;
  e.reiniciar = async () => { await e.app.close(); await e.s.bd.cerrar(); e.s = montar(); e.app = crearApp(e.s, o.web); await e.app.ready(); };
  e.anonimo = (m, url, cuerpo, extra) => pedir(e, null, m, url, cuerpo, extra);
  e.cerrar = async () => { await e.app.close(); await e.s.bd.cerrar(); await directo.end(); await admin.query(`DROP DATABASE IF EXISTS "${bd}" WITH (FORCE)`); await admin.end(); await rm(carpeta, { recursive: true, force: true }); };
  return e;
}
async function pedir(e: Entorno, p: Persona | null, m: string, url: string, cuerpo?: unknown, extra: Record<string, string> = {}): Promise<Respuesta> {
  const r = await e.app.inject({ method: m as 'GET', url: `/api${url}`, headers: { ...(m === 'GET' ? {} : { 'x-lacasa': '1', origin: e.s.config.URL_PUBLICA }), ...(p ? { cookie: p.cookie } : {}), ...(cuerpo !== undefined && !(cuerpo instanceof Buffer) ? { 'content-type': 'application/json' } : {}), ...extra }, payload: cuerpo === undefined ? undefined : cuerpo instanceof Buffer ? cuerpo : JSON.stringify(cuerpo) });
  const galleta = r.cookies.find((c) => c.name.includes('lacasa_sesion')); if (p && galleta) p.cookie = `${galleta.name}=${galleta.value}`;
  let datos: any = null; try { datos = r.json(); } catch { /* CSV o archivo */ }
  return { estado: r.statusCode, datos, texto: r.body, cabeceras: r.headers };
}
export function persona(e: Entorno, d: { id: string; correo: string; nombre: string; clave: string }): Persona {
  const p = { ...d, cookie: '' } as Persona; p.pedir = (m, u, c, x) => pedir(e, p, m, u, c, x);
  p.ok = async (m, u, c) => { const r = await p.pedir(m, u, c); if (r.estado !== 200) throw new Error(`${p.nombre}: ${m} ${u} → ${r.estado} ${r.texto.slice(0, 600)}`); return r.datos; }; return p;
}
export async function aceptar(e: Entorno, id: string, correo: string, nombre: string, token: string): Promise<Persona> {
  const p = persona(e, { id, correo, nombre, clave: 'Trufa-Nogal-Lluvia-83' }); await p.ok('POST', '/acceso/invitacion/aceptar', { token, clave: p.clave });
  const { paso } = await p.ok('GET', '/acceso/estado'); if (paso === 'configurar_segundo_factor') await activarMfa(p); return p;
}
export async function activarMfa(p: Persona) { const { secreto } = await p.ok('POST', '/acceso/segundo-factor/preparar'); p.secreto = secreto; await p.ok('POST', '/acceso/segundo-factor/activar', { codigo: codigoTotp(secreto, pasoTotp()) }); }
/** Primer administrador, con el mismo procedimiento que la orden privada del operador. */
export async function primerAdministrador(e: Entorno): Promise<Persona> {
  const [u] = await e.sql(`INSERT INTO app.usuarios (correo, nombre) VALUES ('admin@lacasa.prueba', 'Administración de prueba') RETURNING id`); await e.sql(`INSERT INTO app.asignaciones (usuario_id, rol) VALUES ($1, 'administrador')`, [u.id]);
  const { enlace } = await crearInvitacion(e.s, u.id, 'alta', null); return aceptar(e, u.id, 'admin@lacasa.prueba', 'Administración de prueba', enlace.split('#')[1]!);
}
export async function invitar(e: Entorno, admin: Persona, alias: string, asignaciones: Array<{ rol: Rol; programa_id?: string; frente_id?: string }>): Promise<Persona> {
  const correo = `${alias}@lacasa.prueba`; const { id } = await admin.ok('POST', '/usuarios', { correo, nombre: `Persona ${alias}`, asignaciones });
  const { enlace } = await admin.ok('POST', `/usuarios/${id}/invitacion`); const token = enlace?.split('#')[1] ?? e.correos.filter((c) => c.para === correo).at(-1)!.texto.match(/#(\S+)/)![1]; return aceptar(e, id, correo, `Persona ${alias}`, token);
}
export interface Escenario { e: Entorno; admin: Persona; direccion: Persona; transformacion: Persona; finanzas: Persona; lider: Persona; lider2: Persona; responsable: Persona; consulta: Persona; programa: string; frente: string; frente2: string; anio: number }
export async function crearEscenario(o: Parameters<typeof crearEntorno>[0] = {}): Promise<Escenario> {
  const e = await crearEntorno(o); return montarEscenario(e, await primerAdministrador(e));
}
export async function montarEscenario(e: Entorno, admin: Persona): Promise<Escenario> {
  const anio = Number((await admin.ok('GET', '/yo')).hoy.slice(0, 4)) - 1;
  await admin.ok('PUT', '/organizacion', { nombre: 'Organización de prueba', ejercicio: anio, fecha_inicio: `${anio}-01-01`, dia_cierre: 10 });
  const programa = (await admin.ok('POST', '/programas', { codigo: 'PRG-T', nombre: 'Programa de prueba' })).id; await admin.ok('POST', '/frentes', { programa_id: programa, nombres: ['Frente uno', 'Frente dos'] });
  const frentes = (await admin.ok('GET', '/yo')).frentes as Array<{ id: string; nombre: string }>; const frente = frentes.find((f) => f.nombre === 'Frente uno')!.id; const frente2 = frentes.find((f) => f.nombre === 'Frente dos')!.id;
  const [direccion, transformacion, finanzas, lider, lider2, responsable, consulta] = await Promise.all([
    invitar(e, admin, 'direccion', [{ rol: 'direccion' }]), invitar(e, admin, 'transformacion', [{ rol: 'transformacion' }]), invitar(e, admin, 'finanzas', [{ rol: 'finanzas' }]), invitar(e, admin, 'lider', [{ rol: 'lider_frente', frente_id: frente }]),
    invitar(e, admin, 'lider2', [{ rol: 'lider_frente', frente_id: frente2 }]), invitar(e, admin, 'responsable', [{ rol: 'responsable', frente_id: frente }]), invitar(e, admin, 'consulta', [{ rol: 'consulta', frente_id: frente2 }])]);
  return { e, admin, direccion: direccion!, transformacion: transformacion!, finanzas: finanzas!, lider: lider!, lider2: lider2!, responsable: responsable!, consulta: consulta!, programa, frente, frente2, anio };
}

export async function subir(p: Persona, iniciativa: string, campos: Record<string, string>, nombre = 'prueba.txt', contenido: Buffer | string = 'Evidencia de prueba'): Promise<Respuesta> {
  const limite = `----prueba${randomBytes(8).toString('hex')}`; const partes = Object.entries(campos).map(([k, v]) => `--${limite}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`).join('');
  const cuerpo = Buffer.concat([Buffer.from(`${partes}--${limite}\r\nContent-Disposition: form-data; name="archivo"; filename="${nombre}"\r\nContent-Type: application/octet-stream\r\n\r\n`), Buffer.from(contenido as string), Buffer.from(`\r\n--${limite}--\r\n`)]);
  return p.pedir('POST', `/iniciativas/${iniciativa}/evidencias`, cuerpo, { 'content-type': `multipart/form-data; boundary=${limite}` });
}
export const ficha = (p: Persona, codigo: string, anio?: number) => p.ok('GET', `/iniciativas/por-codigo/${codigo}${anio ? `?ejercicio=${anio}` : ''}`);
export async function cambiar(p: Persona, codigo: string, cambios: Record<string, unknown>) { const f = await ficha(p, codigo); return p.ok('PATCH', `/iniciativas/${f.iniciativa.id}`, { version: f.iniciativa.version, cambios }); }
/** Solicita la etapa siguiente y la firman las personas indicadas. */
export async function avanzar(x: Escenario, codigo: string, firmas: Array<[Persona, string]>, confirmaciones: string[] = [], solicitante = x.responsable): Promise<number> {
  const { iniciativa: i } = await ficha(solicitante, codigo); const { id } = await solicitante.ok('POST', `/iniciativas/${i.id}/solicitudes`, { tipo: 'etapa' });
  for (const [p, rol] of firmas) await p.ok('POST', `/solicitudes/${id}/firmar`, { rol, decision: 'aprobada', confirmaciones: rol === 'finanzas' ? confirmaciones : [] }); return (await ficha(solicitante, codigo)).iniciativa.etapa;
}
export interface Opciones { titulo: string; tipo?: 'recurrente' | 'puntual' | 'no_financiero'; concepto?: string; clave?: string; frente?: string; critico?: boolean }
export async function crearIdea(x: Escenario, o: Opciones): Promise<{ id: string; codigo: string }> {
  return x.responsable.ok('POST', '/iniciativas', { titulo: o.titulo, frente_id: o.frente ?? x.frente, tipo_beneficio: o.tipo ?? 'recurrente', problema: 'Problema de prueba', resultado_esperado: 'Resultado de prueba', responsable_id: x.responsable.id, alcance: 'Alcance de prueba', estimacion_cts: o.tipo === 'no_financiero' ? null : 1_000_00, indicador_inicial: 'Indicador de prueba', fecha_analisis: `${x.anio}-01-15`, dependencias: 'Sin dependencias', sostenimiento_id: x.responsable.id });
}
export async function hastaL2(x: Escenario, o: Opciones): Promise<{ id: string; codigo: string; linea: string | null }> {
  const i = await crearIdea(x, o); await avanzar(x, i.codigo, [[x.lider, 'lider_frente']]); let linea: string | null = null; const nf = o.tipo === 'no_financiero';
  await x.responsable.ok('POST', `/iniciativas/${i.id}/caso`, { version_base: 0, linea_base: 'Base de prueba', fuente: 'Fuente de prueba', hipotesis: 'Hipótesis de prueba', plantilla: nf ? null : 'manual', parametros: nf ? {} : { importe: '1000' }, estacional: false, costes_adicionales_cts: 0, coste_implantacion_cts: 0, solapamientos_revisados: true });
  if (nf) await x.responsable.ok('POST', `/iniciativas/${i.id}/indicadores`, { nombre: 'Merma de prueba', tipo: 'merma', unidad: '%', origen: 'Parte de prueba', frecuencia: 'mensual', sentido: 'bajar', base: 5, objetivo: 3 });
  else linea = (await x.responsable.ok('POST', `/iniciativas/${i.id}/lineas`, { concepto: o.concepto ?? 'ahorro_operativo', clave_atribucion: o.clave ?? `CLAVE ${i.codigo}` })).id;
  if (o.concepto === 'efecto_puntual') await x.finanzas.ok('POST', `/lineas/${linea}/clasificar`, { version: 1, en_ebitda: true, motivo: 'Clasificación de prueba' });
  const r = await subir(x.responsable, i.id, { tipo: 'caso' }); if (r.estado !== 200) throw new Error(r.texto);
  await avanzar(x, i.codigo, nf ? [[x.lider, 'lider_frente'], [x.transformacion, 'transformacion']] : [[x.finanzas, 'finanzas'], [x.lider, 'lider_frente']]); return { ...i, linea };
}
export async function guardarPlan(x: Escenario, i: { id: string; linea: string | null }, plan: ReadonlyArray<number | null>, anio = x.anio, escenario = 'plan', p = x.responsable) {
  const evidencia = escenario === 'real' ? (await subir(p, i.id, { tipo: 'real' })).datos.id : null;
  await p.ok('POST', `/iniciativas/${i.id}/valores`, { evidencia_id: evidencia, valores: plan.flatMap((v, m) => (v === null ? [] : [{ linea_id: i.linea, ejercicio: anio, mes: m + 1, escenario, importe_cts: v, version_base: 0 }])), referencia: escenario === 'real' ? 'Libro mayor de prueba' : null });
}
export async function crearHitos(x: Escenario, id: string, n = 1, extra: Record<string, unknown> = {}): Promise<string[]> {
  const l: string[] = []; for (let k = 1; k <= n; k++) l.push((await x.responsable.ok('POST', `/iniciativas/${id}/hitos`, { titulo: `Hito ${k}`, fecha_inicio: `${x.anio}-0${k}-01`, fecha_comprometida: `${x.anio}-0${k}-28`, responsable_id: x.responsable.id, peso: 1, critico: true, imprescindible: true, ...extra })).id); return l;
}
export async function hastaL3(x: Escenario, o: Opciones, plan: ReadonlyArray<number | null>, hitos = 1): Promise<{ id: string; codigo: string; linea: string | null; hitos: string[] }> {
  const i = await hastaL2(x, o); if (i.linea) await guardarPlan(x, i, plan); const h = await crearHitos(x, i.id, hitos);
  await x.responsable.ok('POST', `/iniciativas/${i.id}/riesgos`, { titulo: 'Riesgo de prueba', mitigacion: 'Mitigación de prueba' });
  if (o.tipo !== 'no_financiero') await x.responsable.ok('POST', `/iniciativas/${i.id}/indicadores`, { nombre: 'Indicador de prueba', tipo: 'oee', unidad: '%', origen: 'Parte', frecuencia: 'mensual', sentido: 'subir', base: 60, objetivo: 70 });
  await avanzar(x, i.codigo, o.tipo === 'no_financiero' ? [[x.transformacion, 'transformacion'], [x.lider, 'lider_frente']] : [[x.transformacion, 'transformacion'], [x.finanzas, 'finanzas']]); return { ...i, hitos: h };
}
export async function completarHitos(x: Escenario, id: string, hitos: string[], codigo: string) {
  for (const h of hitos) {
    const v = (await ficha(x.responsable, codigo)).hitos.find((y: { id: string }) => y.id === h).version; await x.responsable.ok('PATCH', `/hitos/${h}`, { version: v, cambios: { fecha_real: `${x.anio}-06-15`, avance: 100 } });
    const r = await subir(x.responsable, id, { tipo: 'hito', hito_id: h }); await x.lider.ok('POST', `/evidencias/${r.datos.id}/revisar`, { estado: 'aceptada' });
  }
}
export async function validarReales(x: Escenario) { const { reales } = await x.finanzas.ok('GET', '/aprobaciones'); if (reales.length) await x.finanzas.ok('POST', '/valores/resolver', { ids: reales.map((r: { id: string }) => r.id), decision: 'validado' }); return reales.length; }
export async function cerrarMes(x: Escenario, mes: number) {
  const c = await x.finanzas.ok('GET', `/cierre?ejercicio=${x.anio}&mes=${mes}`);
  for (const g of c.grupos) if (g.validado_cts && !g.conciliacion) await x.finanzas.ok('POST', '/cierre/conciliaciones', { ejercicio: x.anio, mes, sociedad_id: g.sociedad_id, centro_coste_id: g.centro_coste_id, cuenta_id: g.cuenta_id, concepto: g.concepto, importe_fuente_cts: g.validado_cts, referencia: `Mayor ${mes}` });
  await x.finanzas.ok('POST', '/cierre/cerrar', { ejercicio: x.anio, mes });
}
const aCentimos = (l: ReadonlyArray<number | null>) => l.map((v) => (v === null ? null : milesACentimos(v)));
/** Dos iniciativas con las series de referencia: objetivos, plan, previsión y reales declarados. La primera queda en L4. */
export async function montarSeries(x: Escenario) {
  const a = await hastaL3(x, { titulo: 'Serie A de prueba' }, aCentimos(SERIES.A.plan), 4); const b = await hastaL3(x, { titulo: 'Serie B de prueba' }, aCentimos(SERIES.B.plan));
  for (const [i, serie] of [[a, SERIES.A], [b, SERIES.B]] as const) {
    await x.transformacion.ok('POST', '/objetivos', { ejercicio: x.anio, ambito: 'iniciativa', iniciativa_id: i.id, importe_cts: aCentimos(serie.plan).reduce<number>((s, v) => s + v!, 0), version_base: 0, vigente_desde: `${x.anio}-01-01`, motivo: 'Objetivo igual al plan' });
    await guardarPlan(x, i, aCentimos(serie.prevision), x.anio, 'prevision'); await guardarPlan(x, i, aCentimos(serie.real), x.anio, 'real');
  }
  await completarHitos(x, a.id, a.hitos, a.codigo); await avanzar(x, a.codigo, [[x.lider, 'lider_frente'], [x.transformacion, 'transformacion']]); return { a, b };
}
