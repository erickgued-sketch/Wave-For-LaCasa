import { z } from 'zod';
import type { FilaCartera } from '../../shared/cartera';
import { sumarDias } from '../../shared/dominio';
import { ErrorApp, type Fila, type Tx } from '../bd';
import { cargarCartera, type CarteraInterna } from '../cartera';
import { actualizar, exigirRol, fechaIso, insertar, nulo, obligatorio, texto, uuid, type Ruta } from '../contexto';

/** Datos de un corte histórico a partir de la cartera calculada. */
export const detalleCorte = (l: FilaCartera[]) => JSON.stringify(l.map((x) => ({
  iniciativa_id: x.id, codigo: x.codigo, titulo: x.titulo, programa_id: x.programa_id, frente_id: x.frente_id, responsable_id: x.responsable_id, etapa: x.etapa, situacion: x.situacion, estado_semanal: x.estado_semanal,
  valor_etapa_cts: x.valor_etapa, plan_anual_cts: x.r.planAnual, plan_acum_cts: x.r.planAcumulado, real_acum_cts: x.r.realAcumulado, prevision_cts: x.r.prevision, riesgo_cts: x.r.valorEnRiesgo,
})));

async function agenda(tx: Tx, r: Fila, usuario: string): Promise<{ acta: Record<string, any>; cartera: CarteraInterna }> {
  const c = await cargarCartera(tx, { programa: !r.frente_id && r.programa_id ? [r.programa_id] : undefined, frente: r.frente_id ? [r.frente_id] : undefined }, usuario);
  const ids = c.filas.map((x) => x.id); const nombres = new Map((await tx.q('SELECT id, nombre FROM usuarios')).map((u) => [u.id as string, u.nombre as string])); const quien = (id: string | null) => (id ? nombres.get(id) ?? 'Persona no disponible' : 'Sin asignar');
  const anterior = await tx.uno(`SELECT id, fecha, cerrada_en, corte_id FROM reuniones WHERE estado = 'cerrada' AND id <> $1 AND programa_id IS NOT DISTINCT FROM $2 AND frente_id IS NOT DISTINCT FROM $3 AND fecha <= $4 ORDER BY fecha DESC, cerrada_en DESC LIMIT 1`, [r.id, r.programa_id, r.frente_id, r.fecha]);
  const desde = anterior?.cerrada_en ?? new Date(`${sumarDias(r.fecha, -7)}T00:00:00+01:00`);
  const acciones = (await tx.q(
    `SELECT a.*, i.codigo, i.titulo AS iniciativa, m.fecha AS fecha_reunion, coalesce(a.reunion_id = $1, false) AS propia FROM acciones a LEFT JOIN iniciativas i ON i.id = a.iniciativa_id LEFT JOIN reuniones m ON m.id = a.reunion_id
      WHERE a.reunion_id = $1 OR (a.estado IN ('pendiente','en_curso') AND ((m.id IS NOT NULL AND m.programa_id IS NOT DISTINCT FROM $2 AND m.frente_id IS NOT DISTINCT FROM $3) OR (a.iniciativa_id = ANY ($4) AND a.fecha < $5))) ORDER BY a.fecha, a.creado_en`, [r.id, r.programa_id, r.frente_id, ids, r.fecha]))
    .map((a) => ({ id: a.id, version: a.version, codigo: a.codigo, iniciativa: a.iniciativa, titulo: a.titulo, responsable_id: a.responsable_id, responsable: quien(a.responsable_id), fecha: a.fecha, estado: a.estado, comentario: a.comentario, propia: a.propia, vencida: ['pendiente', 'en_curso'].includes(a.estado) && a.fecha < r.fecha, reunion_origen: a.propia ? null : a.fecha_reunion }));
  const decisiones = (await tx.q(
    `SELECT d.*, i.codigo, i.titulo AS iniciativa FROM decisiones d LEFT JOIN iniciativas i ON i.id = d.iniciativa_id WHERE d.reunion_id = $1 OR (d.estado = 'pendiente' AND (d.iniciativa_id = ANY ($2) OR (d.iniciativa_id IS NULL AND d.programa_id IS NOT DISTINCT FROM $3 AND d.frente_id IS NOT DISTINCT FROM $4)))
      ORDER BY (d.estado = 'pendiente') DESC, d.expuesto_cts DESC NULLS LAST, d.fecha_limite`, [r.id, ids, r.programa_id, r.frente_id]))
    .map((d) => ({ id: d.id, version: d.version, codigo: d.codigo, iniciativa: d.iniciativa, iniciativa_id: d.iniciativa_id, causa: d.causa, decision: d.decision, decisor_id: d.decisor_id, decisor: quien(d.decisor_id), fecha_limite: d.fecha_limite, expuesto_cts: d.expuesto_cts, estado: d.estado, resolucion: d.resolucion, vencida: d.estado === 'pendiente' && d.fecha_limite < r.fecha }));
  const etapas = (await tx.q('SELECT h.*, i.codigo, i.titulo FROM etapas_historial h JOIN iniciativas i ON i.id = h.iniciativa_id WHERE h.iniciativa_id = ANY ($1) AND h.momento > $2 ORDER BY h.momento', [ids, desde]))
    .map((h) => ({ codigo: h.codigo, titulo: h.titulo, antes: h.etapa_antes, etapa: h.etapa, situacion: h.situacion, motivo: h.motivo, momento: h.momento }));
  const desviaciones = c.filas.filter((x) => x.r.desviacionAcumulada !== null && x.r.desviacionAcumulada < 0 || x.r.valorEnRiesgo > 0).sort((a, b) => b.r.valorEnRiesgo - a.r.valorEnRiesgo || (a.r.desviacionAcumulada ?? 0) - (b.r.desviacionAcumulada ?? 0))
    .map((x) => ({ codigo: x.codigo, titulo: x.titulo, responsable: quien(x.responsable_id), captura: x.r.captura, desviacion_acumulada: x.r.desviacionAcumulada, desviacion_plan: x.r.desviacionPlan, riesgo: x.r.valorEnRiesgo, semaforo: x.financiero }));
  const riesgos = (await tx.q(`SELECT r.*, i.codigo, i.titulo AS iniciativa FROM riesgos r JOIN iniciativas i ON i.id = r.iniciativa_id WHERE r.estado = 'abierto' AND i.id = ANY ($1) ORDER BY (r.tipo = 'bloqueo') DESC, r.probabilidad * r.impacto DESC, r.expuesto_cts DESC NULLS LAST LIMIT 30`, [ids]))
    .map((x) => ({ codigo: x.codigo, iniciativa: x.iniciativa, tipo: x.tipo, titulo: x.titulo, prioridad: x.probabilidad * x.impacto, expuesto_cts: x.expuesto_cts, mitigacion: x.mitigacion, responsable: quien(x.responsable_id), fecha_limite: x.fecha_limite }));
  const semanales = await tx.q(`SELECT * FROM (SELECT a.*, row_number() OVER (PARTITION BY a.iniciativa_id ORDER BY a.semana DESC) AS n FROM (SELECT DISTINCT ON (iniciativa_id, semana) * FROM actualizaciones WHERE iniciativa_id = ANY ($1) ORDER BY iniciativa_id, semana, version DESC) a) x WHERE n <= 2`, [ids]);
  const resumenDe = (a: Fila | undefined) => (a ? { semana: a.semana, estado: a.estado, logros: a.logros, proxima_accion: a.proxima_accion, bloqueo: a.bloqueo, decision_solicitada: a.decision_solicitada, expuesto_cts: a.expuesto_cts, prevision_cts: a.prevision_despues_cts, prevision_motivo: a.prevision_motivo } : null);
  const actualizaciones = c.filas.filter((x) => x.etapa >= 1 && x.situacion === 'activa').map((x) => {
    const l = semanales.filter((a) => a.iniciativa_id === x.id).sort((a, b) => a.n - b.n);
    return { codigo: x.codigo, titulo: x.titulo, responsable: quien(x.responsable_id), estado: x.estado_semanal, dias: x.dias_sin_actualizar, actual: resumenDe(l[0]), anterior: resumenDe(l[1]) };
  });
  return {
    cartera: c,
    acta: {
      generada_en: new Date().toISOString(), ejercicio: c.ejercicio, ultimo_cerrado: c.ultimo_cerrado, fecha_cierre: c.fecha_cierre, actualizado_en: c.actualizado_en, reunion_anterior: anterior ? { id: anterior.id, fecha: anterior.fecha } : null, corte_anterior: anterior?.corte_id ?? null,
      resumen: { iniciativas: c.filas.length, objetivo: c.objetivo.importe, objetivo_origen: c.objetivo.origen, plan_acumulado: c.kpi.planAcumulado, real_acumulado: c.kpi.realAcumulado, captura: c.kpi.captura, prevision: c.kpi.prevision, provisional: c.kpi.previsionProvisional, desviacion_anual: c.desviacion_anual, riesgo: c.kpi.valorEnRiesgo },
      acciones, decisiones, etapas, desviaciones, riesgos, actualizaciones,
    },
  };
}

export function rutasReuniones(ruta: Ruta) {
  ruta('GET', '/reuniones', {}, async ({ tx }) => tx.q(`SELECT r.id, r.programa_id, r.frente_id, r.fecha, r.titulo, r.estado, r.creado_por, r.cerrada_en, r.corte_id, (SELECT count(*)::int FROM acciones a WHERE a.reunion_id = r.id) AS acciones, (SELECT count(*)::int FROM acciones a WHERE a.reunion_id = r.id AND a.estado IN ('pendiente','en_curso')) AS pendientes FROM reuniones r ORDER BY r.fecha DESC, r.creado_en DESC`));
  ruta('POST', '/reuniones', { cuerpo: z.object({ programa_id: nulo(uuid), frente_id: nulo(uuid), fecha: fechaIso, titulo: obligatorio(200) }).strict() }, async ({ tx, cuerpo: b }) => {
    const hoy = (await tx.uno('SELECT hoy()'))!.hoy; if (b.fecha < hoy) throw new ErrorApp(422, 'No se crean actas retroactivas: elige hoy o una fecha posterior.');
    return { id: await insertar(tx, 'reuniones', b) };
  });
  ruta('GET', '/reuniones/:id', {}, async ({ tx, id, usuario }) => {
    const r = await tx.uno('SELECT * FROM reuniones WHERE id = $1', [id]); if (!r) throw new ErrorApp(404, 'No se encuentra la reunión o no tienes acceso.');
    const { acta: guardada, ...reunion } = r;
    const puede = (await tx.uno(`SELECT tiene_rol(ARRAY['transformacion','lider_frente'], $1, $2) AS p`, [r.programa_id, r.frente_id]))!.p;
    return { reunion, puede: puede && r.estado === 'preparacion', acta: r.estado === 'cerrada' ? guardada : { ...(await agenda(tx, r, usuario)).acta, notas: r.notas } };
  });
  ruta('PATCH', '/reuniones/:id', { cuerpo: z.object({ version: z.number().int(), cambios: z.object({ titulo: obligatorio(200), notas: nulo(texto(20000)), fecha: fechaIso }).partial().strict() }) }, async ({ tx, id, cuerpo: b }) => { await actualizar(tx, 'reuniones', id, b.version, b.cambios); return tx.uno('SELECT id, version, notas, titulo, fecha FROM reuniones WHERE id = $1', [id]); });
  ruta('POST', '/reuniones/:id/cerrar', { cuerpo: z.object({ version: z.number().int() }) }, async ({ tx, id, cuerpo: b, usuario, sesion }) => {
    exigirRol(sesion, 'transformacion', 'lider_frente');
    const r = await tx.uno('SELECT * FROM reuniones WHERE id = $1', [id]); if (!r) throw new ErrorApp(404, 'No se encuentra la reunión.');
    if (r.estado === 'cerrada') throw new ErrorApp(409, 'La reunión ya está cerrada.', undefined, 'conflicto');
    const hoy = (await tx.uno('SELECT hoy()'))!.hoy; if (r.fecha > hoy) throw new ErrorApp(422, 'La reunión todavía no se ha celebrado.');
    const { acta, cartera: c } = await agenda(tx, r, usuario);
    for (const a of acta.acciones as Array<{ id: string; propia: boolean; estado: string }>) if (!a.propia && ['pendiente', 'en_curso'].includes(a.estado)) await tx.q('INSERT INTO reuniones_acciones (reunion_id, accion_id, arrastrada) VALUES ($1, $2, true) ON CONFLICT DO NOTHING', [id, a.id]);
    const corte = (await tx.uno('SELECT registrar_corte($1, $2, $3, $4, $5, $6) AS id', ['reunion', r.fecha, c.ejercicio, id, c.ultimo_cerrado, detalleCorte(c.filas)]))!.id;
    const ambito = r.frente_id ? (await tx.uno('SELECT nombre FROM frentes WHERE id = $1', [r.frente_id]))!.nombre : r.programa_id ? (await tx.uno('SELECT nombre FROM programas WHERE id = $1', [r.programa_id]))!.nombre : (await tx.uno('SELECT nombre FROM organizacion'))?.nombre ?? 'Grupo';
    await actualizar(tx, 'reuniones', id, b.version, { estado: 'cerrada', corte_id: corte, cerrada_por: usuario, cerrada_en: new Date(), acta: JSON.stringify({ ...acta, notas: r.notas, ambito, cerrada_por: sesion.nombre }) });
    return { corte };
  });

  // ------------------------------------------------------ Cortes históricos
  ruta('GET', '/cortes', {}, async ({ tx }) => tx.q(`SELECT c.*, r.titulo AS reunion FROM cortes c LEFT JOIN reuniones r ON r.id = c.reunion_id ORDER BY c.creado_en DESC LIMIT 200`));
  ruta('GET', '/cortes/comparar', { consulta: z.object({ a: uuid, b: z.union([uuid, z.literal('actual')]) }) }, async ({ tx, consulta: q, usuario }) => {
    const leer = async (id: string) => { const c = await tx.uno('SELECT * FROM cortes WHERE id = $1', [id]); if (!c) throw new ErrorApp(404, 'No se encuentra el corte.'); return { corte: c, filas: await tx.q('SELECT * FROM cortes_detalle WHERE corte_id = $1', [id]) }; };
    const a = await leer(q.a); let b: { corte: Fila; filas: Fila[] };
    if (q.b === 'actual') { const c = await cargarCartera(tx, { ejercicio: a.corte.ejercicio }, usuario); b = { corte: { id: 'actual', fecha: c.hoy, tipo: 'actual', ejercicio: c.ejercicio, ultimo_mes_cerrado: c.ultimo_cerrado }, filas: JSON.parse(detalleCorte(c.filas)) }; } else b = await leer(q.b);
    const m = new Map<string, { codigo: string; titulo: string; antes: Fila | null; despues: Fila | null }>();
    for (const x of a.filas) m.set(x.iniciativa_id, { codigo: x.codigo, titulo: x.titulo, antes: x, despues: null });
    for (const x of b.filas) { const y = m.get(x.iniciativa_id); if (y) y.despues = x; else if (a.corte.tipo !== 'reunion') m.set(x.iniciativa_id, { codigo: x.codigo, titulo: x.titulo, antes: null, despues: x }); }
    return { a: a.corte, b: b.corte, filas: [...m.values()].sort((x, y) => x.codigo.localeCompare(y.codigo)) };
  });
}
