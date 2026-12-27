// Recorrido de negocio contra una instalación desplegada, por HTTPS y con datos de prueba.
//   tsx recorrido.ts poblar | verificar | usar      (lo lanza ensayo.sh; nunca se dirige a producción)
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { request } from 'node:https';
import { codigoTotp, pasoTotp } from '../../src/server/seguridad';
import { aceptar, avanzar, cerrarMes, completarHitos, ficha, guardarPlan, hastaL3, montarEscenario, montarSeries, persona, subir, validarReales, type Entorno, type Escenario, type Persona } from '../integracion/ayuda';

const URL_BASE = process.env.ENSAYO_URL!; const ESTADO = process.env.ENSAYO_ESTADO!; const ca = readFileSync(process.env.ENSAYO_CA!);
const destino = new URL(URL_BASE); if (process.env.ENTORNO === 'produccion' || !destino.hostname.endsWith('.localhost')) throw new Error('El ensayo solo se ejecuta contra una instalación desechable en este equipo.');
const exigir = (ok: unknown, que: string) => { if (!ok) throw new Error(`No se cumple: ${que}`); console.log(`  ✓ ${que}`); };

// Mismas ayudas que en integración, con HTTPS real y certificado verificado en lugar de llamadas internas.
type Peticion = { method: string; url: string; headers: Record<string, string>; payload?: string | Buffer };
const inject = (o: Peticion) => new Promise((ok, mal) => {
  const r = request({ host: destino.hostname, port: destino.port, servername: destino.hostname, ca, lookup: (_h, op, cb) => (op.all ? (cb as (e: null, l: object[]) => void)(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4)), method: o.method, path: o.url, headers: { ...o.headers, ...(o.payload ? { 'content-length': Buffer.byteLength(o.payload) } : {}) } }, (res) => {
    const l: Buffer[] = []; res.on('data', (d) => l.push(d)); res.on('end', () => { const body = Buffer.concat(l).toString('utf8'); const cookies = (res.headers['set-cookie'] ?? []).map((c) => { const [k, v] = c.split(';')[0]!.split(/=(.*)/s); return { name: k!, value: v! }; }); ok({ statusCode: res.statusCode, body, headers: res.headers, cookies, json: () => JSON.parse(body) }); });
  }); r.on('error', mal); r.end(o.payload);
});
// Correos que el servicio ha enviado de verdad por SMTP al receptor de pruebas.
function correos(): Entorno['correos'] {
  return execFileSync('docker', ['logs', process.env.ENSAYO_RECEPTOR!], { encoding: 'utf8' }).split('\n').filter((l) => l.startsWith('{"para"')).map((l) => {
    const { para, correo } = JSON.parse(l) as { para: string; correo: string }; const [cabecera, cuerpo] = correo.split(/\n\n(.*)/s) as [string, string];
    return { para, asunto: '', texto: /transfer-encoding: base64/i.test(cabecera) ? Buffer.from(cuerpo, 'base64').toString('utf8') : cuerpo.replace(/=\n/g, '').replace(/=([0-9A-F]{2})/g, (_x, h: string) => String.fromCharCode(parseInt(h, 16))) };
  });
}
const e = { app: { inject }, s: { config: { URL_PUBLICA: destino.origin } }, get correos() { return correos(); } } as unknown as Entorno;
const entrar = async (p: Persona) => { p.cookie = ''; await p.ok('POST', '/acceso/entrar', { correo: p.correo, clave: p.clave }); if (p.secreto) await p.ok('POST', '/acceso/segundo-factor', { codigo: codigoTotp(p.secreto, pasoTotp()) }); };

async function cifras(p: Persona, a: string, b: string, anio: number) {
  const c = await p.ok('GET', `/cartera?ejercicio=${anio}&codigo=${a},${b}`); const { planAnual, planAcumulado, realAcumulado, captura, prevision, valorEnRiesgo, objetivo } = c.kpi; return { planAnual, planAcumulado, realAcumulado, captura: Math.round(captura * 100) / 100, prevision, valorEnRiesgo, objetivo };
}
async function poblar() {
  exigir((await persona(e, { id: '', correo: '', nombre: 'Anónimo', clave: '' }).pedir('GET', '/cartera')).estado === 401, 'sin sesión no hay datos'); const token = e.correos.filter((c) => c.para === 'admin@lacasa.prueba').at(-1)!.texto.match(/#(\S+)/)![1]!;
  const admin = await aceptar(e, '', 'admin@lacasa.prueba', 'Administración de prueba', token); admin.id = (await admin.ok('GET', '/yo')).usuario.id; exigir(admin.secreto, 'la primera persona administradora entra con la invitación del operador y segundo factor');
  exigir((await persona(e, { ...admin }).pedir('POST', '/acceso/invitacion/aceptar', { token, clave: 'Otra-Clave-Distinta-90' })).estado >= 400, 'la invitación solo sirve una vez');
  const x: Escenario = await montarEscenario(e, admin); exigir((await x.direccion.ok('GET', '/cartera')).filas.length === 0, 'la instalación empieza sin iniciativas');
  const { a, b } = await montarSeries(x); const p = await hastaL3(x, { titulo: 'Cobro puntual de prueba', tipo: 'puntual', concepto: 'efecto_puntual' }, [0, 500_00, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  await completarHitos(x, p.id, p.hitos, p.codigo); await avanzar(x, p.codigo, [[x.lider, 'lider_frente'], [x.transformacion, 'transformacion']]); await guardarPlan(x, p, [0, 500_00, 0, 0, 0, 0], x.anio, 'real');
  await validarReales(x); for (let m = 1; m <= 6; m++) await cerrarMes(x, m);
  const k = await subir(x.responsable, p.id, { tipo: 'comprobante' }); await x.finanzas.ok('POST', `/evidencias/${k.datos.id}/revisar`, { estado: 'aceptada' }); exigir((await avanzar(x, p.codigo, [[x.finanzas, 'finanzas'], [x.transformacion, 'transformacion']])) === 5, 'una iniciativa recorre L0–L5 con reales validados y seis cierres');
  const hoy = (await x.lider.ok('GET', '/yo')).hoy; await x.responsable.ok('POST', `/iniciativas/${a.id}/actualizaciones`, { version_base: 0, logros: 'Avance de prueba', proxima_accion: 'Siguiente paso', estado: 'verde' });
  const r = await x.lider.ok('POST', '/reuniones', { frente_id: x.frente, fecha: hoy, titulo: 'Reunión del ensayo' }); await x.lider.ok('POST', `/reuniones/${r.id}/cerrar`, { version: 1 }); const acta = (await x.lider.ok('GET', `/reuniones/${r.id}`)).acta; exigir((await x.lider.ok('GET', `/reuniones/${r.id}`)).reunion.estado === 'cerrada', 'la reunión semanal se cierra con su acta');
  exigir((await x.consulta.pedir('POST', '/iniciativas', { titulo: 'No permitida', frente_id: x.frente2 })).estado === 403 && (await x.lider2.pedir('GET', `/iniciativas/por-codigo/${a.codigo}`)).estado === 404 && (await x.admin.ok('GET', '/cartera')).filas.length === 0, 'cada perfil queda limitado a sus acciones y su ámbito');
  const ev = await subir(x.responsable, a.id, { tipo: 'otro' }, 'privada.txt', 'Contenido privado del ensayo'); const enlace = (await x.responsable.ok('GET', `/evidencias/${ev.datos.id}/enlace`)).url as string; exigir((await x.responsable.pedir('GET', enlace.replace(/^\/api/, ''))).texto === 'Contenido privado del ensayo' && (await x.lider2.pedir('GET', `/evidencias/${ev.datos.id}/enlace`)).estado === 404, 'la evidencia se sirve con enlace temporal y solo a quien tiene acceso');
  await admin.ok('POST', `/usuarios/${x.consulta.id}/desactivar`, { motivo: 'Fin de la prueba' }); exigir((await x.consulta.pedir('GET', '/yo')).estado === 401, 'desactivar una cuenta corta su sesión');
  const personas = Object.fromEntries((['admin', 'direccion', 'finanzas', 'responsable', 'lider'] as const).map((q) => { const { id, correo, nombre, clave, cookie, secreto } = x[q]; return [q, { id, correo, nombre, clave, cookie, secreto }]; }));
  const c = await cifras(x.direccion, a.codigo, b.codigo, x.anio); exigir(c.planAnual === 150_000_000 && c.planAcumulado === 75_000_000 && c.realAcumulado === 61_500_000 && c.captura === 82 && c.prevision === 133_000_000 && c.valorEnRiesgo === 20_000_000, 'los totales coinciden con el libro de referencia');
  writeFileSync(ESTADO, JSON.stringify({ personas, a, b, puntual: p, anio: x.anio, cifras: c, reunion: r.id, acta, evidencia: ev.datos.id }), { mode: 0o600 });
}
const cargar = () => { const d = JSON.parse(readFileSync(ESTADO, 'utf8')); const p = Object.fromEntries(Object.entries(d.personas as Record<string, Persona>).map(([k, v]) => { const q = persona(e, v); q.cookie = v.cookie; q.secreto = v.secreto; return [k, q]; })) as Record<'admin' | 'direccion' | 'finanzas' | 'responsable' | 'lider', Persona>; return { ...d, p }; };
async function verificar() {
  const d = cargar(); const { p } = d; if (process.env.ENSAYO_ENTRAR === 'si') { await entrar(p.direccion); await entrar(p.responsable); await entrar(p.lider); console.log('  ✓ las personas entran con sus claves de siempre'); }
  exigir(JSON.stringify(await cifras(p.direccion, d.a.codigo, d.b.codigo, d.anio)) === JSON.stringify(d.cifras), 'las cifras son idénticas'); exigir(JSON.stringify((await p.lider.ok('GET', `/reuniones/${d.reunion}`)).acta) === JSON.stringify(d.acta), 'el acta cerrada es idéntica');
  exigir((await ficha(p.responsable, d.puntual.codigo)).iniciativa.etapa === 5, 'la etapa y su historial se conservan'); const enlace = (await p.responsable.ok('GET', `/evidencias/${d.evidencia}/enlace`)).url as string; exigir((await p.responsable.pedir('GET', enlace.replace(/^\/api/, ''))).texto === 'Contenido privado del ensayo', 'las evidencias se abren');
}
/** Trabajo normal sobre la versión activa: confirma que admite escrituras. */
async function usar() { const { p, a } = cargar(); const { iniciativa: i } = await ficha(p.responsable, a.codigo); await p.responsable.ok('PATCH', `/iniciativas/${i.id}`, { version: i.version, cambios: { titulo: `${i.titulo} ·` } }); exigir((await ficha(p.responsable, a.codigo)).iniciativa.version > i.version, 'la versión activa guarda cambios'); }
await ({ poblar, verificar, usar } as Record<string, () => Promise<void>>)[process.argv[2] ?? '']!();
