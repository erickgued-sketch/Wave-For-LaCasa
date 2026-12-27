import { z } from 'zod';
import { leerFiltros } from '../../shared/cartera';
import { TIPOS_INDICADOR, lunesDe, type TipoIndicador } from '../../shared/dominio';
import { ErrorApp, type Tx } from '../bd';
import { cargarCartera } from '../cartera';
import { actualizar, cts, fechaIso, insertar, nulo, obligatorio, texto, uuid, type Ruta } from '../contexto';
import { iniciativaPorId } from '../etapas';

const numero = z.number().finite().min(-1e13).max(1e13);
export async function avisarTarea(tx: Tx, persona: string | null | undefined, autor: string, titulo: string, cuerpo: string, enlace: string, clave: string) {
  if (persona && persona !== autor) await tx.q('SELECT avisar($1, $2, $3, $4, $5, $6)', [persona, 'tarea', titulo, cuerpo, enlace, clave]);
}
async function enlaceDe(tx: Tx, iniciativa: string | null | undefined, seccion: string) {
  if (!iniciativa) return '/paneles/mi-trabajo';
  const i = await tx.uno('SELECT codigo FROM iniciativas WHERE id = $1', [iniciativa]); return i ? `/libro/iniciativas?ficha=${i.codigo}&seccion=${seccion}` : '/paneles/mi-trabajo';
}

export function rutasSeguimiento(ruta: Ruta) {
  // ---------------------------------------------------------------- Hitos
  const hito = { titulo: obligatorio(300), fecha_inicio: nulo(fechaIso), fecha_comprometida: nulo(fechaIso), fecha_prevista: nulo(fechaIso), fecha_real: nulo(fechaIso), responsable_id: nulo(uuid), peso: nulo(z.number().min(0).max(9999)), critico: z.boolean(), imprescindible: z.boolean(), avance: z.number().int().min(0).max(100) };
  const fechas = (h: { fecha_inicio?: string | null; fecha_comprometida?: string | null; fecha_real?: string | null }, hoy: string) => {
    if (h.fecha_inicio && h.fecha_comprometida && h.fecha_comprometida < h.fecha_inicio) throw new ErrorApp(422, 'La fecha comprometida es anterior al inicio.');
    if (h.fecha_real && h.fecha_real > hoy) throw new ErrorApp(422, 'La fecha real no puede ser futura.');
  };
  ruta('POST', '/iniciativas/:id/hitos', { cuerpo: z.object(hito).partial().extend({ titulo: hito.titulo, predecesoras: z.array(uuid).max(50).optional() }).strict() }, async ({ tx, id, cuerpo: b, usuario }) => {
    await iniciativaPorId(tx, id); const { predecesoras, ...x } = b; const hoy = (await tx.uno('SELECT hoy()'))!.hoy; if (x.fecha_real) x.avance = 100; fechas(x, hoy);
    const n = await insertar(tx, 'hitos', { ...x, iniciativa_id: id }); for (const p of predecesoras ?? []) await tx.q('INSERT INTO hitos_dependencias (hito_id, predecesora_id, iniciativa_id) VALUES ($1, $2, $3)', [n, p, id]);
    await avisarTarea(tx, b.responsable_id, usuario, 'Tienes un hito nuevo', b.titulo, await enlaceDe(tx, id, 'hitos'), `hito-${n}`); return { id: n };
  });
  ruta('PATCH', '/hitos/:id', { cuerpo: z.object({ version: z.number().int(), motivo: texto().optional(), cambios: z.object(hito).partial().strict(), predecesoras: z.array(uuid).max(50).optional() }) }, async ({ tx, id, cuerpo: b, usuario }) => {
    const h = await tx.uno('SELECT * FROM hitos WHERE id = $1 AND eliminado_en IS NULL', [id]); if (!h) throw new ErrorApp(404, 'No se encuentra el hito o no tienes acceso.');
    const c = { ...b.cambios }; const hoy = (await tx.uno('SELECT hoy()'))!.hoy;
    if (c.fecha_real) c.avance = 100; else if (c.avance === 100 && !h.fecha_real && c.fecha_real === undefined) c.fecha_real = hoy; else if (c.avance !== undefined && c.avance < 100 && h.fecha_real) c.fecha_real = null;
    fechas({ ...h, ...c }, hoy);
    if (b.predecesoras) {
      const antes = (await tx.q('SELECT predecesora_id FROM hitos_dependencias WHERE hito_id = $1', [id])).map((d) => d.predecesora_id as string);
      for (const p of antes) if (!b.predecesoras.includes(p)) await tx.q('DELETE FROM hitos_dependencias WHERE hito_id = $1 AND predecesora_id = $2', [id, p]);
      for (const p of b.predecesoras) if (!antes.includes(p)) await tx.q('INSERT INTO hitos_dependencias (hito_id, predecesora_id, iniciativa_id) VALUES ($1, $2, $3)', [id, p, h.iniciativa_id]);
    }
    await actualizar(tx, 'hitos', id, b.version, c);
    if (c.responsable_id && c.responsable_id !== h.responsable_id) await avisarTarea(tx, c.responsable_id, usuario, 'Tienes un hito asignado', h.titulo, await enlaceDe(tx, h.iniciativa_id, 'hitos'), `hito-${id}-${c.responsable_id}`);
    return tx.uno('SELECT * FROM hitos WHERE id = $1', [id]);
  });
  ruta('POST', '/hitos/:id/retirar', { cuerpo: z.object({ version: z.number().int(), motivo: obligatorio(500) }) }, async ({ tx, id, cuerpo: b }) => {
    await tx.q('DELETE FROM hitos_dependencias WHERE hito_id = $1 OR predecesora_id = $1', [id]); await actualizar(tx, 'hitos', id, b.version, { eliminado_en: new Date() });
  });
  // Aplica en bloque el efecto de un retraso previamente mostrado a la persona.
  ruta('POST', '/iniciativas/:id/reprogramar', { cuerpo: z.object({ motivo: obligatorio(500), hitos: z.array(z.object({ id: uuid, version: z.number().int(), fecha_prevista: fechaIso })).min(1).max(200) }) }, async ({ tx, id, cuerpo: b }) => {
    const propios = new Set((await tx.q('SELECT id FROM hitos WHERE iniciativa_id = $1', [id])).map((h) => h.id)); if (b.hitos.some((h) => !propios.has(h.id))) throw new ErrorApp(422, 'Algún hito no pertenece a la iniciativa.');
    for (const h of b.hitos) await actualizar(tx, 'hitos', h.id, h.version, { fecha_prevista: h.fecha_prevista });
  });

  // ---------------------------------------------------------- Indicadores
  const ind = { nombre: obligatorio(200), tipo: z.enum(Object.keys(TIPOS_INDICADOR) as [TipoIndicador, ...TipoIndicador[]]), unidad: obligatorio(40), origen: nulo(texto(300)), frecuencia: z.enum(['semanal', 'mensual', 'trimestral']), sentido: z.enum(['subir', 'bajar']), base: nulo(numero), objetivo: nulo(numero) };
  ruta('POST', '/iniciativas/:id/indicadores', { cuerpo: z.object(ind).strict() }, async ({ tx, id, cuerpo: b }) => { await iniciativaPorId(tx, id); return { id: await insertar(tx, 'indicadores', { ...b, iniciativa_id: id }) }; });
  ruta('PATCH', '/indicadores/:id', { cuerpo: z.object({ version: z.number().int(), cambios: z.object(ind).partial().strict() }) }, async ({ tx, id, cuerpo: b }) => { await actualizar(tx, 'indicadores', id, b.version, b.cambios); });
  ruta('POST', '/indicadores/:id/retirar', { cuerpo: z.object({ version: z.number().int(), motivo: obligatorio(500) }) }, async ({ tx, id, cuerpo: b }) => { await actualizar(tx, 'indicadores', id, b.version, { eliminado_en: new Date() }); });
  ruta('POST', '/indicadores/:id/valores', { cuerpo: z.object({ fecha: fechaIso, valor: numero, nota: nulo(texto(500)), version_base: z.number().int().min(0) }) }, async ({ tx, id, cuerpo: b }) => {
    const i = await tx.uno('SELECT iniciativa_id, hoy() AS hoy FROM indicadores WHERE id = $1 AND eliminado_en IS NULL', [id]); if (!i) throw new ErrorApp(404, 'No se encuentra el indicador.');
    if (b.fecha > i.hoy) throw new ErrorApp(422, 'La fecha no puede ser futura.');
    return { id: await insertar(tx, 'indicadores_valores', { indicador_id: id, iniciativa_id: i.iniciativa_id, fecha: b.fecha, valor: b.valor, nota: b.nota, version: b.version_base + 1 }) };
  });

  // ------------------------------------------- Riesgos, decisiones, acciones
  const riesgo = { tipo: z.enum(['riesgo', 'bloqueo', 'dependencia']), titulo: obligatorio(300), probabilidad: z.number().int().min(1).max(5), impacto: z.number().int().min(1).max(5), expuesto_cts: nulo(cts), mitigacion: nulo(texto()), responsable_id: nulo(uuid), fecha_limite: nulo(fechaIso), estado: z.enum(['abierto', 'mitigado', 'cerrado']) };
  ruta('POST', '/iniciativas/:id/riesgos', { cuerpo: z.object(riesgo).partial().extend({ titulo: riesgo.titulo }).strict() }, async ({ tx, id, cuerpo: b }) => { await iniciativaPorId(tx, id); return { id: await insertar(tx, 'riesgos', { ...b, iniciativa_id: id }) }; });
  ruta('PATCH', '/riesgos/:id', { cuerpo: z.object({ version: z.number().int(), cambios: z.object(riesgo).partial().strict() }) }, async ({ tx, id, cuerpo: b }) => { await actualizar(tx, 'riesgos', id, b.version, b.cambios); });

  const ambito = { iniciativa_id: nulo(uuid), programa_id: nulo(uuid), frente_id: nulo(uuid), reunion_id: nulo(uuid) };
  const decision = { causa: obligatorio(), decision: obligatorio(), decisor_id: uuid, fecha_limite: fechaIso, expuesto_cts: nulo(cts) };
  ruta('POST', '/decisiones', { cuerpo: z.object({ ...ambito, ...decision }).strict() }, async ({ tx, cuerpo: b, usuario }) => {
    const id = await insertar(tx, 'decisiones', b); await avisarTarea(tx, b.decisor_id, usuario, 'Hay una decisión pendiente de ti', b.decision, await enlaceDe(tx, b.iniciativa_id, 'riesgos'), `decision-${id}`); return { id };
  });
  ruta('PATCH', '/decisiones/:id', { cuerpo: z.object({ version: z.number().int(), cambios: z.object({ ...decision, estado: z.enum(['pendiente', 'tomada', 'descartada']), resolucion: nulo(texto()), reunion_id: nulo(uuid) }).partial().strict() }) }, async ({ tx, id, cuerpo: b, usuario }) => {
    const c: Record<string, unknown> = { ...b.cambios };
    if (c.estado && c.estado !== 'pendiente') { if (!String(c.resolucion ?? '').trim()) throw new ErrorApp(422, 'Escribe la decisión adoptada.'); c.resuelta_por = usuario; c.resuelta_en = new Date(); }
    if (c.estado === 'pendiente') { c.resuelta_por = null; c.resuelta_en = null; }
    await actualizar(tx, 'decisiones', id, b.version, c);
  });
  const accion = { titulo: obligatorio(500), responsable_id: uuid, fecha: fechaIso };
  ruta('POST', '/acciones', { cuerpo: z.object({ ...ambito, ...accion, hito_id: nulo(uuid), decision_id: nulo(uuid) }).strict() }, async ({ tx, cuerpo: b, usuario }) => {
    const id = await insertar(tx, 'acciones', b);
    if (b.reunion_id) await tx.q('INSERT INTO reuniones_acciones (reunion_id, accion_id) VALUES ($1, $2)', [b.reunion_id, id]);
    await avisarTarea(tx, b.responsable_id, usuario, 'Tienes una acción nueva', b.titulo, await enlaceDe(tx, b.iniciativa_id, 'riesgos'), `accion-${id}`); return { id };
  });
  ruta('PATCH', '/acciones/:id', { cuerpo: z.object({ version: z.number().int(), cambios: z.object({ ...accion, estado: z.enum(['pendiente', 'en_curso', 'completada', 'cancelada']), comentario: nulo(texto()) }).partial().strict() }) }, async ({ tx, id, cuerpo: b }) => { await actualizar(tx, 'acciones', id, b.version, b.cambios); });

  // -------------------------------------------------- Actualización semanal
  ruta('POST', '/iniciativas/:id/actualizaciones', { cuerpo: z.object({ version_base: z.number().int().min(0), estado: z.enum(['verde', 'ambar', 'rojo']), logros: obligatorio(), proxima_accion: obligatorio(), bloqueo: nulo(texto()), decision_solicitada: nulo(texto()), decisor_id: nulo(uuid), fecha_limite: nulo(fechaIso), expuesto_cts: nulo(cts), prevision_motivo: nulo(texto()) }).strict() }, async ({ tx, id, cuerpo: b, usuario }) => {
    const i = await iniciativaPorId(tx, id); if (i.situacion !== 'activa' || i.archivada_en) throw new ErrorApp(422, 'Solo se actualizan iniciativas activas.');
    if (b.decision_solicitada && (!b.decisor_id || !b.fecha_limite)) throw new ErrorApp(422, 'Indica quién debe decidir y antes de qué fecha.');
    const c = await cargarCartera(tx, { codigo: [i.codigo] }, usuario); const semana = lunesDe(c.hoy); const ahora = c.filas[0]?.r.prevision ?? null;
    const previa = await tx.uno('SELECT * FROM actualizaciones WHERE iniciativa_id = $1 AND semana < $2 ORDER BY semana DESC, version DESC LIMIT 1', [id, semana]); const antes = previa?.prevision_despues_cts ?? null;
    if (previa && antes !== ahora && !b.prevision_motivo) throw new ErrorApp(422, 'La previsión ha cambiado desde la última actualización. Explica el motivo.', { campo: 'prevision_motivo', antes, ahora }, 'motivo_prevision');
    const { version_base, ...x } = b; const n = await insertar(tx, 'actualizaciones', { ...x, iniciativa_id: id, semana, version: version_base + 1, prevision_antes_cts: antes, prevision_despues_cts: ahora });
    if (b.decision_solicitada) {
      const ya = await tx.uno(`SELECT id, version FROM decisiones WHERE iniciativa_id = $1 AND estado = 'pendiente' AND actualizacion_id IN (SELECT id FROM actualizaciones WHERE iniciativa_id = $1 AND semana = $2)`, [id, semana]);
      const datos = { causa: b.bloqueo || b.logros, decision: b.decision_solicitada, decisor_id: b.decisor_id, fecha_limite: b.fecha_limite, expuesto_cts: b.expuesto_cts ?? null };
      if (ya) { try { await tx.q('SAVEPOINT d'); await actualizar(tx, 'decisiones', ya.id, ya.version, datos); await tx.q('RELEASE SAVEPOINT d'); } catch (e) { if (!(e instanceof ErrorApp)) throw e; await tx.q('ROLLBACK TO SAVEPOINT d'); } }
      else { const d = await insertar(tx, 'decisiones', { ...datos, iniciativa_id: id, actualizacion_id: n }); await avisarTarea(tx, b.decisor_id, usuario, `${i.codigo} · Se necesita tu decisión`, b.decision_solicitada, `/libro/iniciativas?ficha=${i.codigo}&seccion=riesgos`, `decision-${d}`); }
    }
    return { id: n };
  });

  // -------------------------------------------- Pestañas del libro de trabajo
  ruta('GET', '/libro/:entidad', {}, async ({ tx, params, req, usuario }) => {
    const f = leerFiltros(req.query as Record<string, unknown>); const c = await cargarCartera(tx, f, usuario); const ids = c.filas.map((x) => x.id);
    const base = { hoy: c.hoy, ejercicio: c.ejercicio, ultimo_cerrado: c.ultimo_cerrado, total: c.filas.length };
    const con = `i.codigo, i.titulo AS iniciativa, i.frente_id, i.programa_id, i.etapa`;
    switch (params.entidad) {
      case 'hitos': return { ...base, filas: await tx.q(`SELECT h.*, ${con}, coalesce((SELECT array_agg(d.predecesora_id) FROM hitos_dependencias d WHERE d.hito_id = h.id), '{}') AS predecesoras FROM hitos h JOIN iniciativas i ON i.id = h.iniciativa_id WHERE h.eliminado_en IS NULL AND i.id = ANY ($1) ORDER BY i.codigo, coalesce(h.fecha_inicio, h.fecha_comprometida) NULLS LAST`, [ids]) };
      case 'indicadores': return { ...base, filas: await tx.q(`SELECT k.*, ${con}, coalesce((SELECT json_agg(json_build_object('fecha', v.fecha, 'valor', v.valor) ORDER BY v.fecha) FROM (SELECT DISTINCT ON (fecha) * FROM indicadores_valores WHERE indicador_id = k.id ORDER BY fecha, version DESC) v), '[]') AS valores FROM indicadores k JOIN iniciativas i ON i.id = k.iniciativa_id WHERE k.eliminado_en IS NULL AND i.id = ANY ($1) ORDER BY i.codigo, k.nombre`, [ids]) };
      case 'riesgos': return { ...base, filas: await tx.q(`SELECT r.*, ${con} FROM riesgos r JOIN iniciativas i ON i.id = r.iniciativa_id WHERE i.id = ANY ($1) ORDER BY (r.estado = 'abierto') DESC, r.probabilidad * r.impacto DESC, i.codigo`, [ids]) };
      case 'acciones': return { ...base, filas: await tx.q(`SELECT a.*, ${con}, r.fecha AS fecha_reunion FROM acciones a LEFT JOIN iniciativas i ON i.id = a.iniciativa_id LEFT JOIN reuniones r ON r.id = a.reunion_id WHERE i.id = ANY ($1) OR (a.iniciativa_id IS NULL AND $2) ORDER BY (a.estado IN ('pendiente','en_curso')) DESC, a.fecha`, [ids, Object.keys(f).filter((k) => !['ejercicio', 'hasta'].includes(k) && f[k as keyof typeof f] !== undefined).length === 0]) };
      case 'impactos': {
        const permitidas = new Set(ids);
        const l = await tx.q(`SELECT l.*, ${con} FROM lineas_impacto l JOIN iniciativas i ON i.id = l.iniciativa_id WHERE l.activa AND i.id = ANY ($1) ORDER BY i.codigo, l.creado_en`, [ids]);
        return { ...base, filas: l, valores: c.valores.filter((v) => permitidas.has(v.iniciativaId)).map((v) => ({ iniciativa_id: v.iniciativaId, origen_id: v.origenId, origen_codigo: v.origen_codigo, linea_id: v.lineaId, valor_id: v.valorId, concepto: v.concepto, en_ebitda: v.enEbitda, mes: v.mes, medida: v.medida, version: v.version, importe_cts: v.importeCts, desde_pb: v.desdePb, hasta_pb: v.hastaPb, evidencia_id: v.evidenciaId, centro_id: v.centroId })) };
      }
      default: throw new ErrorApp(404, 'La vista no existe.');
    }
  });
}
