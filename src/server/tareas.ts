// Tareas programadas dentro del servicio. Un bloqueo en la base evita ejecuciones dobles.
import type { Tx } from './bd';
import { cargarCartera, leerReglas } from './cartera';
import type { Servicios } from './contexto';
import { recogerErrores } from './incidencias';
import { lunesDe, NOMBRE_OPERACION, sumarDias } from '../shared/dominio';
import { detalleCorte } from './rutas/reuniones';

interface Registro { info(o: unknown, m?: string): void; error(o: unknown, m?: string): void }
type Tarea = { tipo: string; clave: (hoy: string) => string; toca: (hoy: string, hora: number) => boolean; hacer: (tx: Tx, hoy: string, s: Servicios) => Promise<string> };

const TAREAS: Tarea[] = [
  { tipo: 'corte_semanal', clave: lunesDe, toca: (hoy, hora) => hoy > lunesDe(hoy) || hora >= 5, async hacer(tx, hoy) {
    if (!(await tx.uno('SELECT 1 FROM organizacion')) || !(await tx.uno('SELECT 1 FROM iniciativas LIMIT 1'))) return 'Sin cartera todavía';
    const c = await cargarCartera(tx, { archivadas: false }, null);
    const id = (await tx.uno('SELECT registrar_corte($1, $2, $3, NULL, $4, $5) AS id', ['semanal', lunesDe(hoy), c.ejercicio, c.ultimo_cerrado, detalleCorte(c.filas)]))!.id; return id ? `${c.filas.length} iniciativas` : 'Ya existía';
  } },
  { tipo: 'recordatorios', clave: (h) => h, toca: (_h, hora) => hora >= 7, async hacer(tx, hoy) {
    const { reglas } = await leerReglas(tx); let n = 0; const semana = lunesDe(hoy);
    const avisar = async (u: string | null, tipo: string, titulo: string, cuerpo: string, enlace: string, clave: string) => { if (!u) return; await tx.q('SELECT avisar($1, $2, $3, $4, $5, $6)', [u, tipo, titulo, cuerpo, enlace, clave]); n++; };
    for (const i of await tx.q(`SELECT i.codigo, i.titulo, coalesce(i.responsable_id, i.suplente_id) AS persona FROM iniciativas i LEFT JOIN LATERAL (SELECT max(creado_en) AS ultima FROM actualizaciones a WHERE a.iniciativa_id = i.id) a ON true
      WHERE i.archivada_en IS NULL AND i.situacion = 'activa' AND i.etapa >= 1 AND coalesce(a.ultima, i.creado_en) < now() - make_interval(days => $1)`, [reglas.diasSinActualizar])) await avisar(i.persona, 'actualizacion', `${i.codigo} · Falta la actualización semanal`, i.titulo, `/libro/iniciativas?ficha=${i.codigo}&seccion=semanal`, `semanal-${i.codigo}-${semana}`);
    for (const h of await tx.q(`SELECT h.id, h.titulo, h.responsable_id, i.codigo FROM hitos h JOIN iniciativas i ON i.id = h.iniciativa_id WHERE h.eliminado_en IS NULL AND h.fecha_real IS NULL AND i.archivada_en IS NULL AND i.situacion = 'activa' AND coalesce(h.fecha_prevista, h.fecha_comprometida) < $1`, [hoy])) await avisar(h.responsable_id, 'vencido', `${h.codigo} · Hito vencido`, h.titulo, `/libro/iniciativas?ficha=${h.codigo}&seccion=hitos`, `hito-vencido-${h.id}-${semana}`);
    for (const a of await tx.q(`SELECT id, titulo, responsable_id FROM acciones WHERE estado IN ('pendiente','en_curso') AND fecha < $1`, [hoy])) await avisar(a.responsable_id, 'vencido', 'Acción vencida', a.titulo, '/paneles/mi-trabajo', `accion-vencida-${a.id}-${semana}`);
    for (const d of await tx.q(`SELECT id, decision, decisor_id FROM decisiones WHERE estado = 'pendiente' AND fecha_limite <= $1`, [sumarDias(hoy, 2)])) await avisar(d.decisor_id, 'decision', 'Decisión con fecha límite próxima', d.decision, '/paneles/mi-trabajo', `decision-limite-${d.id}-${semana}`);
    const org = await tx.uno('SELECT * FROM organizacion');
    if (org && Number(hoy.slice(8)) >= org.dia_cierre && hoy >= org.fecha_inicio) {
      const previo = sumarDias(`${hoy.slice(0, 7)}-01`, -1); const [a, m] = [Number(previo.slice(0, 4)), Number(previo.slice(5, 7))];
      if (previo >= org.fecha_inicio && !(await tx.uno(`SELECT 1 FROM periodos WHERE ejercicio = $1 AND mes = $2 AND estado = 'cerrado'`, [a, m]))) for (const p of await tx.q(`SELECT p AS id FROM personas_con_rol('finanzas', NULL, NULL) p`)) await avisar(p.id, 'cierre', `Cierre pendiente: ${String(m).padStart(2, '0')}/${a}`, 'El mes ha terminado y sigue abierto.', `/paneles/impacto-financiero?cierre=${a}-${m}`, `cierre-${a}-${m}-${semana}`);
    }
    return `${n} recordatorios`;
  } },
  { tipo: 'limpieza', clave: (h) => h, toca: (_h, hora) => hora >= 3, async hacer(tx, _hoy, s) {
    await tx.q(`DELETE FROM idempotencia WHERE creado_en < now() - interval '7 days'`); await tx.q(`DELETE FROM intentos_acceso WHERE momento < now() - interval '2 days'`);
    await s.almacen.comprobar(); return 'Registros técnicos caducados retirados y almacén comprobado';
  } },
  // Las copias se hacen fuera del servicio. Si dejan de registrarse, Administración recibe una alerta.
  { tipo: 'vigilancia_copias', clave: (h) => h, toca: (_h, hora) => hora >= 8, async hacer(tx, _hoy, s) {
    if (s.config.ENTORNO !== 'produccion') return 'No se exige fuera de producción';
    const tipos = s.config.ALMACEN === 'archivos' ? ['copia_base', 'copia_evidencias'] : ['copia_base'];
    if (!(await tx.uno(`SELECT 1 FROM usuarios WHERE creado_en < now() - interval '26 hours'`))) return 'Instalación reciente';
    const n = (await tx.uno(`SELECT count(DISTINCT tipo) AS n FROM operaciones WHERE tipo = ANY ($1) AND estado = 'correcta' AND inicio > now() - interval '26 hours'`, [tipos]))!.n;
    if (n < tipos.length) throw Object.assign(new Error('Sin copia reciente'), { code: 'SIN_COPIA_RECIENTE' }); return 'Copias al día';
  } },
];

export async function ejecutarTareas(s: Servicios, log: Registro, ahora = new Date()): Promise<void> {
  const [hoy, hora] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' }).format(ahora).split(' ') as [string, string];
  for (const t of TAREAS) {
    if (!t.toca(hoy, Number(hora.slice(0, 2)))) continue;
    const marca = `${t.clave(hoy)}`;
    try {
      await s.bd.tx('lacasa_tareas', null, async (tx) => {
        if (!(await tx.uno('SELECT pg_try_advisory_xact_lock(hashtext($1)) AS ok', [`lacasa.tarea.${t.tipo}`]))!.ok) return;
        if (await tx.uno(`SELECT 1 FROM operaciones WHERE tipo = $1 AND estado = 'correcta' AND detalle LIKE $2`, [t.tipo, `${marca} · %`])) return;
        const detalle = await t.hacer(tx, hoy, s); if (detalle === 'Sin cartera todavía') return;
        await tx.q(`INSERT INTO operaciones (tipo, estado, fin, detalle) VALUES ($1, 'correcta', clock_timestamp(), $2)`, [t.tipo, `${marca} · ${detalle}`]);
      });
    } catch (e) {
      log.error({ tarea: t.tipo, codigo: (e as { code?: string }).code }, 'Ha fallado una tarea programada');
      // Un registro por tarea y periodo: los reintentos no llenan el historial.
      const detalle = `${marca} · Código ${(e as { code?: string }).code ?? 'sin código'}`;
      await s.bd.tx('lacasa_tareas', null, (tx) => tx.q(`INSERT INTO operaciones (tipo, estado, fin, detalle) SELECT $1, 'fallida', clock_timestamp(), $2::text WHERE NOT EXISTS (SELECT 1 FROM operaciones WHERE tipo = $1 AND estado = 'fallida' AND detalle = $2)`, [t.tipo, detalle])).catch(() => undefined);
    }
  }
  const errores = recogerErrores();
  if (errores) await s.bd.tx('lacasa_tareas', null, (tx) => tx.q(`INSERT INTO operaciones (tipo, estado, fin, detalle) VALUES ('errores', 'fallida', clock_timestamp(), $1)`, [errores]));
  await alertar(s, log);
}

/** Avisa a Administración, dentro de la aplicación y por correo, de cada operación fallida: tareas, copias, restauraciones o despliegues. */
async function alertar(s: Servicios, log: Registro): Promise<void> {
  const pendientes: Array<{ correo: string; titulo: string }> = [];
  await s.bd.tx('lacasa_tareas', null, async (tx) => {
    const fallos = await tx.q(`SELECT id, tipo FROM operaciones WHERE estado = 'fallida' AND inicio > now() - interval '24 hours' ORDER BY id`); if (!fallos.length) return;
    const admins = await tx.q(`SELECT DISTINCT u.id, u.correo FROM asignaciones a JOIN usuarios u ON u.id = a.usuario_id AND u.estado = 'activo' WHERE a.rol = 'administrador'`);
    for (const f of fallos) for (const p of admins) {
      const titulo = `Ha fallado: ${NOMBRE_OPERACION[f.tipo] ?? f.tipo}`;
      if ((await tx.uno('SELECT avisar($1, $2, $3, $4, $5, $6) AS nuevo', [p.id, 'supervision', titulo, 'Consulta el detalle en Supervisión.', '/administracion/supervision', `operacion-${f.id}`]))!.nuevo) pendientes.push({ correo: p.correo, titulo });
    }
  });
  if (!s.correo.disponible) return;
  for (const p of pendientes) await s.correo.enviar(p.correo, `LACASA · ${p.titulo}`, `${p.titulo}.\n\nConsulta el detalle en ${s.config.URL_PUBLICA.replace(/\/$/, '')}/administracion/supervision`).catch(() => log.error({}, 'No se pudo enviar una alerta por correo'));
}
export function iniciarTareas(s: Servicios, log: Registro): () => void {
  let activa = false; const pulso = async () => { if (activa) return; activa = true; try { await ejecutarTareas(s, log); } catch { log.error({}, 'No se pudieron ejecutar las tareas'); } finally { activa = false; } };
  const primero = setTimeout(pulso, 15_000); const reloj = setInterval(pulso, 5 * 60_000); return () => { clearTimeout(primero); clearInterval(reloj); };
}
