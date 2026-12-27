// Tareas programadas dentro del servicio. Un bloqueo en la base evita ejecuciones dobles.
import { lunesDe, sumarDias } from '../shared/dominio';
import type { Tx } from './bd';
import { cargarCartera, leerReglas } from './cartera';
import type { Servicios } from './contexto';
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
      // La alerta interna llega a Administración como máximo una vez al día por tarea.
      await s.bd.tx('lacasa_tareas', null, async (tx) => {
        await tx.q(`INSERT INTO operaciones (tipo, estado, fin, detalle) VALUES ($1, 'fallida', clock_timestamp(), $2)`, [t.tipo, `${marca} · Código ${(e as { code?: string }).code ?? 'sin código'}`]);
        for (const p of await tx.q(`SELECT DISTINCT a.usuario_id FROM asignaciones a JOIN usuarios u ON u.id = a.usuario_id AND u.estado = 'activo' WHERE a.rol = 'administrador'`)) await tx.q('SELECT avisar($1, $2, $3, $4, $5, $6)', [p.usuario_id, 'supervision', `Ha fallado la tarea «${t.tipo.replace('_', ' ')}»`, 'Se volverá a intentar. Revisa Supervisión si se repite.', '/administracion/supervision', `fallo-${t.tipo}-${hoy}`]);
      }).catch(() => undefined);
    }
  }
}
export function iniciarTareas(s: Servicios, log: Registro): () => void {
  let activa = false; const pulso = async () => { if (activa) return; activa = true; try { await ejecutarTareas(s, log); } catch { log.error({}, 'No se pudieron ejecutar las tareas'); } finally { activa = false; } };
  const primero = setTimeout(pulso, 15_000); const reloj = setInterval(pulso, 5 * 60_000); return () => { clearTimeout(primero); clearInterval(reloj); };
}
