import { z } from 'zod';
import { calcularCaso, type Plantilla } from '../../shared/caso';
import { CONCEPTOS, ROLES, type Concepto, type Etapa, type Rol } from '../../shared/dominio';
import { firmasPara, listaParaSolicitar, recomendar } from '../../shared/etapas';
import { ritmoAnualizado } from '../../shared/motor';
import { ErrorApp, type Fila, type Tx } from '../bd';
import { cargarCartera, leerReglas, recurrenteMensual } from '../cartera';
import { actualizar, cts, fechaIso, insertar, motivoTexto, nulo, obligatorio, texto, uuid, type Ruta } from '../contexto';
import { aprobadores, datosEtapa, faltaAprobador, iniciativaPorId, requisitos } from '../etapas';

const campos = {
  titulo: z.string().trim().min(3, 'El título necesita al menos tres caracteres.').max(200), problema: nulo(texto()), propuesta: nulo(texto()), alcance: nulo(texto()), exclusiones: nulo(texto()), resultado_esperado: nulo(texto()), apoyo_requerido: nulo(texto()),
  indicador_inicial: nulo(texto(500)), dependencias: nulo(texto()), frente_id: uuid, pais_id: nulo(uuid), centro_id: nulo(uuid), marca_id: nulo(uuid), canal_id: nulo(uuid), etiquetas: z.array(z.string().trim().min(1).max(40)).max(20),
  tipo_beneficio: z.enum(['recurrente', 'puntual', 'no_financiero']), patrocinador_id: nulo(uuid), responsable_id: nulo(uuid), suplente_id: nulo(uuid), sostenimiento_id: nulo(uuid),
  fecha_analisis: nulo(fechaIso), fecha_inicio: nulo(fechaIso), fecha_fin: nulo(fechaIso), estimacion_cts: nulo(cts),
};
const cambiosZ = z.object(campos).partial().strict();

async function programaDe(tx: Tx, frente: string): Promise<string> {
  const f = await tx.uno('SELECT programa_id FROM frentes WHERE id = $1 AND activo', [frente]); if (!f) throw new ErrorApp(422, 'Elige un frente activo.'); return f.programa_id;
}
export async function avisarAsignacion(tx: Tx, persona: string | null | undefined, autor: string, codigo: string, titulo: string, papel: string) {
  if (persona && persona !== autor) await tx.q('SELECT avisar($1, $2, $3, $4, $5, $6)', [persona, 'asignacion', `${codigo} · Te han asignado como ${papel}`, titulo, `/libro/iniciativas?ficha=${codigo}`, `asignado-${codigo}-${papel}-${Date.now()}`]);
}
export async function guardarValores(tx: Tx, l: Array<{ linea_id: string; ejercicio: number; mes: number; escenario: string; importe_cts: number | null; version_base: number; iniciativa_id: string }>, o: { motivo?: string | null; referencia?: string | null; evidencia?: string | null }) {
  for (const v of l) await tx.q(
    `INSERT INTO valores_impacto (linea_id, iniciativa_id, ejercicio, mes, escenario, version, importe_cts, estado, motivo, referencia_origen, evidencia_id, fecha_corte, creado_por) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, hoy(), usuario_actual())`,
    [v.linea_id, v.iniciativa_id, v.ejercicio, v.mes, v.escenario, v.version_base + 1, v.importe_cts, v.escenario === 'plan' ? 'borrador' : v.escenario === 'prevision' ? 'vigente' : 'declarado', o.motivo ?? null, o.referencia ?? null, o.evidencia ?? null]);
}

export function rutasIniciativas(ruta: Ruta) {
  ruta('POST', '/iniciativas', { cuerpo: z.object(campos).partial().extend({ titulo: campos.titulo, frente_id: uuid }).strict() }, async ({ tx, usuario, cuerpo: b }) => {
    await insertarIniciativa(tx, usuario, b);
    const i = (await tx.uno('SELECT id, codigo, titulo FROM iniciativas WHERE creado_por = $1 ORDER BY creado_en DESC, codigo DESC LIMIT 1', [usuario]))!;
    await avisarAsignacion(tx, b.responsable_id, usuario, i.codigo, i.titulo, 'responsable');
    return i;
  });

  ruta('GET', '/iniciativas/por-codigo/:codigo', { consulta: z.object({ ejercicio: z.coerce.number().int().optional() }) }, async ({ tx, params, consulta, usuario, sesion }) => {
    const i = await tx.uno('SELECT * FROM iniciativas WHERE codigo = $1', [params.codigo]);
    if (!i) throw new ErrorApp(404, 'No se encuentra la iniciativa o no tienes acceso.');
    const c = await cargarCartera(tx, { ejercicio: consulta.ejercicio, codigo: [i.codigo], archivadas: true }, usuario); const fila = c.filas[0]!; const r = c.resultados.get(i.id)!;
    const id = [i.id]; const { reglas } = await leerReglas(tx); const datos = await datosEtapa(tx, i); const siguiente = (i.etapa + 1) as Etapa;
    const porEtapa: Record<number, unknown> = {}; for (const e of [1, 2, 3, 4, 5] as Etapa[]) porEtapa[e] = await requisitos(tx, i, reglas, e, datos);
    const reqs = i.etapa < 5 ? (porEtapa[siguiente] as Awaited<ReturnType<typeof requisitos>>) : [];
    const caso = await tx.q('SELECT * FROM casos_negocio WHERE iniciativa_id = $1 ORDER BY version DESC', id);
    const permisos = (await tx.uno(`SELECT $1::uuid IN (SELECT iniciativas_editables()) AS editar, $1::uuid IN (SELECT iniciativas_de_finanzas()) AS finanzas, tiene_rol(ARRAY['transformacion','lider_frente'], $2, $3) AS gestionar`, [i.id, i.programa_id, i.frente_id]))!;
    const firmas = i.etapa < 5 ? firmasPara('etapa', siguiente, i.tipo_beneficio, reglas, i.etapa) : []; const gente = await aprobadores(tx, i, firmas, null); let falta = firmas.length ? faltaAprobador(gente) : null;
    // Quien solicita no puede firmar: si su firma es la única disponible, debe solicitarlo otra persona.
    if (!falta && permisos.editar && firmas.length && faltaAprobador(await aprobadores(tx, i, firmas, usuario))) falta = 'Tu firma es necesaria en esta etapa, así que la solicitud debe hacerla otra persona, por ejemplo quien es responsable de la iniciativa.';
    return {
      iniciativa: i, fila, resultado: r, ejercicio: c.ejercicio, ultimo_cerrado: c.ultimo_cerrado, hoy: c.hoy, reglas,
      ritmo: ritmoAnualizado(r.meses, recurrenteMensual(c.resultados, i.id, c.valores, c.contexto), caso[0]?.estacional ?? false),
      requisitos: porEtapa, aprobadores: gente, falta_aprobador: falta, puede: { ...permisos, editar: permisos.editar && i.situacion !== 'cancelada', firmar: [...new Set(sesion.roles.map((x) => x.rol))] },
      recomendaciones: recomendar({ requisitos: reqs, financiero: fila.financiero, ejecucion: fila.ejecucion, diasSinActualizar: fila.dias_sin_actualizar, sinPrevision: r.faltantes.filter((x) => x.falta === 'prevision').length, etapa: i.etapa, reglas, bloqueos: fila.bloqueos }),
      caso, etapas: await tx.q('SELECT * FROM etapas_historial WHERE iniciativa_id = $1 ORDER BY momento, id', id),
      solicitudes: await tx.q(`SELECT s.*, coalesce((SELECT json_agg(f.* ORDER BY f.creado_en) FROM firmas f WHERE f.solicitud_id = s.id), '[]') AS firmas FROM solicitudes s WHERE s.iniciativa_id = $1 ORDER BY s.creado_en DESC`, id),
      lineas: await tx.q('SELECT * FROM lineas_impacto WHERE iniciativa_id = $1 AND activa ORDER BY creado_en', id),
      valores: await tx.q('SELECT v.* FROM valores_impacto v JOIN lineas_impacto l ON l.id = v.linea_id AND l.activa WHERE v.iniciativa_id = $1 AND v.ejercicio = $2 ORDER BY v.linea_id, v.escenario, v.mes, v.version', [i.id, c.ejercicio]),
      atribuidos: c.valores.filter((v) => v.iniciativaId === i.id && (v.origenId !== i.id || v.hastaPb - v.desdePb < 10000)),
      repartos: await tx.q(`SELECT r.*, (SELECT json_agg(json_build_object('iniciativa_id', d.iniciativa_id, 'codigo', x.codigo, 'porcentaje_pb', d.porcentaje_pb) ORDER BY d.orden) FROM repartos_detalle d LEFT JOIN iniciativas x ON x.id = d.iniciativa_id WHERE d.reparto_id = r.id) AS detalle FROM repartos r WHERE r.iniciativa_id = $1 OR r.id IN (SELECT reparto_id FROM repartos_detalle WHERE iniciativa_id = $1) ORDER BY r.propuesto_en DESC`, id),
      solapamientos: await tx.q('SELECT * FROM posibles_solapamientos($1)', id),
      objetivos: await tx.q(`SELECT * FROM objetivos WHERE iniciativa_id = $1 AND ejercicio = $2 ORDER BY version DESC`, [i.id, c.ejercicio]),
      hitos: await tx.q(`SELECT h.*, coalesce((SELECT array_agg(d.predecesora_id) FROM hitos_dependencias d WHERE d.hito_id = h.id), '{}') AS predecesoras FROM hitos h WHERE h.iniciativa_id = $1 AND h.eliminado_en IS NULL ORDER BY coalesce(h.fecha_inicio, h.fecha_comprometida) NULLS LAST, h.creado_en`, id),
      indicadores: await tx.q(`SELECT i.*, coalesce((SELECT json_agg(json_build_object('fecha', v.fecha, 'valor', v.valor, 'version', v.version, 'nota', v.nota) ORDER BY v.fecha) FROM (SELECT DISTINCT ON (fecha) * FROM indicadores_valores WHERE indicador_id = i.id ORDER BY fecha, version DESC) v), '[]') AS valores FROM indicadores i WHERE i.iniciativa_id = $1 AND i.eliminado_en IS NULL ORDER BY i.creado_en`, id),
      riesgos: await tx.q(`SELECT * FROM riesgos WHERE iniciativa_id = $1 ORDER BY (estado = 'abierto') DESC, probabilidad * impacto DESC`, id),
      decisiones: await tx.q(`SELECT * FROM decisiones WHERE iniciativa_id = $1 ORDER BY (estado = 'pendiente') DESC, fecha_limite`, id),
      acciones: await tx.q(`SELECT * FROM acciones WHERE iniciativa_id = $1 ORDER BY (estado IN ('pendiente','en_curso')) DESC, fecha`, id),
      actualizaciones: await tx.q('SELECT DISTINCT ON (semana) * FROM actualizaciones WHERE iniciativa_id = $1 ORDER BY semana DESC, version DESC', id),
      evidencias: await tx.q('SELECT id, tipo, hito_id, nombre, descripcion, tipo_mime, tamano, estado, motivo, subido_por, subido_en, revisado_por, revisado_en FROM evidencias WHERE iniciativa_id = $1 ORDER BY subido_en DESC', id),
      comentarios: await tx.q('SELECT * FROM comentarios WHERE iniciativa_id = $1 ORDER BY creado_en DESC', id),
    };
  });
  ruta('GET', '/iniciativas/:id/historial', { consulta: z.object({ antes: z.coerce.number().int().optional() }) }, async ({ tx, id, consulta }) =>
    tx.q('SELECT id, momento, usuario_id, entidad, entidad_id, accion, motivo, anterior, nuevo FROM auditoria WHERE iniciativa_id = $1 AND ($2::bigint IS NULL OR id < $2) ORDER BY id DESC LIMIT 100', [id, consulta.antes ?? null]));

  ruta('PATCH', '/iniciativas/:id', { cuerpo: z.object({ version: z.number().int(), motivo: texto().optional(), cambios: cambiosZ }) }, async ({ tx, id, cuerpo: b, usuario }) => { await cambiarIniciativa(tx, id, b.version, b.cambios, usuario); return tx.uno('SELECT * FROM iniciativas WHERE id = $1', [id]); });
  ruta('POST', '/iniciativas/lote', { cuerpo: z.object({ elementos: z.array(z.object({ id: uuid, version: z.number().int() })).min(1).max(200), motivo: motivoTexto, cambios: cambiosZ.pick({ responsable_id: true, suplente_id: true, patrocinador_id: true, pais_id: true, centro_id: true, marca_id: true, canal_id: true, etiquetas: true, frente_id: true, fecha_fin: true }) }) }, async ({ tx, cuerpo: b, usuario }) => {
    if (!Object.keys(b.cambios).length) throw new ErrorApp(422, 'Elige al menos un dato para cambiar.');
    for (const e of b.elementos) await cambiarIniciativa(tx, e.id, e.version, b.cambios, usuario);
    return { modificadas: b.elementos.length };
  });
  ruta('POST', '/iniciativas/:id/archivar', { cuerpo: z.object({ motivo: motivoTexto }) }, async ({ tx, id, cuerpo: b }) => { await iniciativaPorId(tx, id); await tx.q('SELECT archivar_iniciativa($1, $2, true)', [id, b.motivo]); });
  ruta('POST', '/iniciativas/:id/restaurar', { cuerpo: z.object({ motivo: motivoTexto }) }, async ({ tx, id, cuerpo: b }) => { await iniciativaPorId(tx, id); await tx.q('SELECT archivar_iniciativa($1, $2, false)', [id, b.motivo]); });

  ruta('POST', '/iniciativas/:id/duplicar', { cuerpo: z.object({ titulo: campos.titulo.optional() }) }, async ({ tx, id, cuerpo: b, usuario }) => {
    const o = await iniciativaPorId(tx, id); const datos: Record<string, unknown> = {};
    for (const k of Object.keys(campos)) datos[k] = o[k];
    await insertarIniciativa(tx, usuario, { ...datos, titulo: b.titulo ?? `Copia de ${o.titulo}`.slice(0, 200), origen_duplicado: id } as never);
    const n = (await tx.uno('SELECT id, codigo, titulo FROM iniciativas WHERE creado_por = $1 ORDER BY creado_en DESC, codigo DESC LIMIT 1', [usuario]))!;
    // Se copian caso, líneas y plan como borrador. Nunca reales, previsiones, evidencias ni aprobaciones.
    const caso = await tx.uno('SELECT * FROM casos_negocio WHERE iniciativa_id = $1 ORDER BY version DESC LIMIT 1', [id]);
    if (caso) { const { id: _i, iniciativa_id: _n, version: _v, aprobado_en: _a, creado_por: _c, creado_en: _e, motivo: _m, ...x } = caso; await insertar(tx, 'casos_negocio', { ...x, parametros: JSON.stringify(x.parametros), solapamientos_revisados: false, iniciativa_id: n.id, motivo: `Copia de ${o.codigo}` }); }
    for (const l of await tx.q('SELECT * FROM lineas_impacto WHERE iniciativa_id = $1 AND activa', [id])) {
      const linea = await insertar(tx, 'lineas_impacto', { iniciativa_id: n.id, concepto: l.concepto, descripcion: l.descripcion ?? (l.clave_atribucion ? `Copiada de ${o.codigo}. Define su clave de atribución.` : null), centro_id: l.centro_id, sociedad_id: l.sociedad_id, cuenta_id: l.cuenta_id, centro_coste_id: l.centro_coste_id, clave_atribucion: null }).catch((e) => { throw e; });
      const plan = await tx.q(`SELECT x.* FROM (SELECT DISTINCT ON (ejercicio, mes) * FROM valores_impacto WHERE linea_id = $1 AND escenario = 'plan' ORDER BY ejercicio, mes, version DESC) x WHERE importe_cts IS NOT NULL AND NOT periodo_cerrado(x.ejercicio, x.mes)`, [l.id]);
      await guardarValores(tx, plan.map((v) => ({ linea_id: linea, iniciativa_id: n.id, ejercicio: v.ejercicio, mes: v.mes, escenario: 'plan', importe_cts: v.importe_cts, version_base: 0 })), { motivo: `Copia de ${o.codigo}` });
    }
    const mapa = new Map<string, string>();
    for (const h of await tx.q('SELECT * FROM hitos WHERE iniciativa_id = $1 AND eliminado_en IS NULL', [id])) mapa.set(h.id, await insertar(tx, 'hitos', { iniciativa_id: n.id, titulo: h.titulo, fecha_inicio: h.fecha_inicio, fecha_comprometida: h.fecha_comprometida, responsable_id: h.responsable_id, peso: h.peso, critico: h.critico, imprescindible: h.imprescindible }));
    for (const d of await tx.q('SELECT * FROM hitos_dependencias WHERE iniciativa_id = $1', [id])) if (mapa.has(d.hito_id) && mapa.has(d.predecesora_id)) await tx.q('INSERT INTO hitos_dependencias (hito_id, predecesora_id, iniciativa_id) VALUES ($1, $2, $3)', [mapa.get(d.hito_id), mapa.get(d.predecesora_id), n.id]);
    for (const k of await tx.q('SELECT * FROM indicadores WHERE iniciativa_id = $1 AND eliminado_en IS NULL', [id])) await insertar(tx, 'indicadores', { iniciativa_id: n.id, nombre: k.nombre, tipo: k.tipo, unidad: k.unidad, origen: k.origen, frecuencia: k.frecuencia, sentido: k.sentido, base: k.base, objetivo: k.objetivo });
    return n;
  });

  // ------------------------------------------------------- Caso de negocio
  const dec = z.record(z.string().regex(/^[a-z_]+$/), z.string().trim().max(40));
  ruta('POST', '/iniciativas/:id/caso', { cuerpo: z.object({
    version_base: z.number().int().min(0), motivo: nulo(texto()), linea_base: nulo(texto()), fuente: nulo(texto()), periodo_referencia: nulo(texto(200)), hipotesis: nulo(texto()), plantilla: nulo(z.enum(['volumen_margen', 'precio_neto', 'merma', 'compras', 'manual'])), parametros: dec,
    estacional: z.boolean(), estacionalidad: nulo(texto()), efecto_mix: nulo(texto()), canibalizacion: nulo(texto()), canibalizacion_cts: nulo(cts), costes_adicionales_cts: nulo(cts), coste_implantacion_cts: nulo(cts), solapamientos: nulo(texto()), solapamientos_revisados: z.boolean() }).strict() }, async ({ tx, id, cuerpo: b }) => {
    await iniciativaPorId(tx, id); const { version_base, ...x } = b;
    const calculo = calcularCaso((b.plantilla ?? null) as Plantilla | null, b.parametros, b.canibalizacion_cts ?? null, b.costes_adicionales_cts ?? null);
    await insertar(tx, 'casos_negocio', { ...x, parametros: JSON.stringify(b.parametros), iniciativa_id: id, version: version_base + 1, impacto_neto_cts: calculo.netoCts });
    return { impacto_neto_cts: calculo.netoCts, aviso: calculo.error };
  });

  // ---------------------------------------------------- Líneas e importes
  const linea = { concepto: z.enum(Object.keys(CONCEPTOS) as [Concepto, ...Concepto[]]), descripcion: nulo(texto(300)), centro_id: nulo(uuid), sociedad_id: nulo(uuid), cuenta_id: nulo(uuid), centro_coste_id: nulo(uuid), clave_atribucion: nulo(texto(160)) };
  ruta('POST', '/iniciativas/:id/lineas', { cuerpo: z.object(linea).strict() }, async ({ tx, id, cuerpo: b }) => { await iniciativaPorId(tx, id); return { id: await insertar(tx, 'lineas_impacto', { ...b, iniciativa_id: id }) }; });
  ruta('PATCH', '/lineas/:id', { cuerpo: z.object({ version: z.number().int(), cambios: z.object({ ...linea, activa: z.boolean() }).partial().strict() }) }, async ({ tx, id, cuerpo: b }) => { await actualizar(tx, 'lineas_impacto', id, b.version, b.cambios); });
  ruta('POST', '/lineas/:id/clasificar', { cuerpo: z.object({ version: z.number().int(), en_ebitda: z.boolean(), motivo: motivoTexto }) }, async ({ tx, id, cuerpo: b }) => { await tx.q('SELECT clasificar_linea($1, $2, $3)', [id, b.en_ebitda, b.version]); });
  ruta('POST', '/iniciativas/:id/valores', { cuerpo: z.object({
    valores: z.array(z.object({ linea_id: uuid, ejercicio: z.number().int(), mes: z.number().int().min(1).max(12), escenario: z.enum(['plan', 'prevision', 'real']), importe_cts: cts.nullable(), version_base: z.number().int().min(0) })).min(1).max(500),
    motivo: nulo(texto()), referencia: nulo(texto(300)), evidencia_id: nulo(uuid) }) }, async ({ tx, id, cuerpo: b, usuario }) => {
    const i = await iniciativaPorId(tx, id);
    const lineas = new Set((await tx.q('SELECT id FROM lineas_impacto WHERE iniciativa_id = $1', [id])).map((l) => l.id));
    if (b.valores.some((v) => !lineas.has(v.linea_id))) throw new ErrorApp(422, 'Alguna línea no pertenece a la iniciativa.');
    await guardarValores(tx, b.valores.map((v) => ({ ...v, iniciativa_id: id })), { motivo: b.motivo, referencia: b.referencia, evidencia: b.evidencia_id });
    const reales = b.valores.filter((v) => v.escenario === 'real');
    if (reales.length) for (const p of (await aprobadores(tx, i, ['finanzas'], usuario))[0]!.personas) await tx.q('SELECT avisar($1, $2, $3, $4, $5, $6)', [p, 'validacion', `${i.codigo} · Reales pendientes de validar`, `${reales.length} importes declarados.`, '/paneles/aprobaciones', `reales-${id}-${reales[0]!.ejercicio}-${reales[0]!.mes}-${reales[0]!.version_base}`]);
    return { guardados: b.valores.length };
  });
  ruta('POST', '/valores/resolver', { cuerpo: z.object({ ids: z.array(uuid).min(1).max(200), decision: z.enum(['validado', 'devuelto']), motivo: nulo(texto()) }) }, async ({ tx, cuerpo: b }) => { for (const v of b.ids) await tx.q('SELECT validar_real($1, $2, $3)', [v, b.decision, b.motivo ?? null]); return { resueltos: b.ids.length }; });

  // -------------------------------------------------------------- Repartos
  ruta('POST', '/repartos', { cuerpo: z.object({ linea_id: uuid, desde_ejercicio: z.number().int(), desde_mes: z.number().int().min(1).max(12), motivo: motivoTexto, detalle: z.array(z.object({ codigo: z.string().max(20), porcentaje_pb: z.number().int().min(1).max(10000) })).min(2).max(10) }) }, async ({ tx, usuario, cuerpo: b }) => {
    const l = await tx.uno('SELECT l.*, i.codigo FROM lineas_impacto l JOIN iniciativas i ON i.id = l.iniciativa_id WHERE l.id = $1 AND l.activa', [b.linea_id]); if (!l) throw new ErrorApp(404, 'No se encuentra la línea.');
    if (b.detalle.reduce((s, d) => s + d.porcentaje_pb, 0) !== 10000) throw new ErrorApp(422, 'El reparto debe sumar exactamente 100 %.');
    const inis = await tx.q('SELECT id, codigo FROM iniciativas WHERE codigo = ANY ($1) AND archivada_en IS NULL', [b.detalle.map((d) => d.codigo.toUpperCase())]);
    if (inis.length !== b.detalle.length) throw new ErrorApp(422, 'Alguna iniciativa del reparto no existe, está repetida o no tienes acceso.');
    if (!inis.some((i) => i.id === l.iniciativa_id)) throw new ErrorApp(422, `El reparto debe incluir ${l.codigo}, donde está registrado el beneficio.`);
    const id = await insertar(tx, 'repartos', { linea_id: l.id, iniciativa_id: l.iniciativa_id, desde_ejercicio: b.desde_ejercicio, desde_mes: b.desde_mes, motivo: b.motivo, propuesto_por: usuario });
    for (const [n, d] of b.detalle.entries()) await tx.q('INSERT INTO repartos_detalle (reparto_id, iniciativa_id, porcentaje_pb, orden) VALUES ($1, $2, $3, $4)', [id, inis.find((i) => i.codigo === d.codigo.toUpperCase())!.id, d.porcentaje_pb, n]);
    return { id };
  });
  ruta('POST', '/repartos/:id/resolver', { cuerpo: z.object({ decision: z.enum(['aprobado', 'devuelto']), motivo: nulo(texto()) }) }, async ({ tx, id, cuerpo: b }) => { await tx.q('SELECT resolver_reparto($1, $2, $3)', [id, b.decision, b.motivo ?? null]); });

  // ------------------------------------------------ Solicitudes y firmas
  ruta('POST', '/iniciativas/:id/solicitudes', { cuerpo: z.object({ tipo: z.enum(['etapa', 'plan', 'situacion']), accion: nulo(z.enum(['pausar', 'cancelar', 'reabrir', 'retroceder'])), etapa_destino: nulo(z.number().int().min(0).max(5)), motivo: nulo(texto()) }) }, async ({ tx, id, cuerpo: b, usuario }) => {
    const i = await iniciativaPorId(tx, id); const { reglas } = await leerReglas(tx); const datos = await datosEtapa(tx, i); let destino = b.etapa_destino ?? null;
    if (b.tipo === 'etapa') {
      destino ??= i.etapa + 1;
      if (destino !== i.etapa + 1 || destino! > 5) throw new ErrorApp(422, i.etapa >= 5 ? 'La iniciativa ya está en la última etapa.' : `No se pueden saltar etapas: la siguiente es L${i.etapa + 1}.`);
      const l = await requisitos(tx, i, reglas, destino as Etapa, datos);
      if (!listaParaSolicitar(l)) throw new ErrorApp(422, `Todavía no se puede solicitar L${destino}. Falta: ${l.filter((q) => q.estado === 'pendiente' || q.estado === 'devuelto').map((q) => q.titulo).join(', ')}.`, { requisitos: l }, 'requisitos');
    } else if (b.tipo === 'plan') {
      const l = (await requisitos(tx, i, reglas, (i.etapa >= 3 ? 3 : 2) as Etapa, datos)).filter((q) => (i.etapa >= 3 ? q.clave === 'plan_mensual' : true));
      if (!listaParaSolicitar(l)) throw new ErrorApp(422, `La nueva versión está incompleta: ${l.filter((q) => q.estado !== 'cumplido').map((q) => q.titulo).join(', ')}.`, { requisitos: l }, 'requisitos');
      if (!b.motivo) throw new ErrorApp(422, 'Explica el motivo del cambio.');
    } else if (!b.accion || (b.motivo ?? '').length < 5) throw new ErrorApp(422, 'Indica la acción y su motivo.');
    const firmas = firmasPara(b.tipo, destino, i.tipo_beneficio, reglas, i.etapa, b.accion); const gente = await aprobadores(tx, i, firmas, usuario); const falta = faltaAprobador(gente);
    if (falta) throw new ErrorApp(422, falta, undefined, 'sin_aprobador');
    const s = await insertar(tx, 'solicitudes', { iniciativa_id: id, tipo: b.tipo, etapa_destino: destino, accion: b.accion ?? null, version_contenido: i.version_contenido, firmas_requeridas: firmas, motivo: b.motivo ?? null, instantanea: JSON.stringify({ iniciativa: i, requisitos: b.tipo === 'etapa' ? datos : undefined }), solicitante_id: usuario });
    const que = b.tipo === 'etapa' ? `Pasar a L${destino}` : b.tipo === 'plan' ? 'Nueva versión de caso y plan' : `Situación: ${b.accion}`;
    for (const p of new Set(gente.flatMap((g) => g.personas))) await tx.q('SELECT avisar($1, $2, $3, $4, $5, $6)', [p, 'solicitud', `${i.codigo} · ${que}`, i.titulo, '/paneles/aprobaciones', `solicitud-${s}`]);
    return { id: s, firmas };
  });
  ruta('POST', '/solicitudes/:id/firmar', { cuerpo: z.object({ rol: z.string(), decision: z.enum(['aprobada', 'devuelta']), motivo: nulo(texto()), confirmaciones: z.array(z.string().max(40)).max(10).default([]), requisitos: z.array(z.string().max(40)).max(30).default([]) }) }, async ({ tx, id, cuerpo: b }) => {
    const s = await tx.uno('SELECT * FROM solicitudes WHERE id = $1', [id]); if (!s) throw new ErrorApp(404, 'No se encuentra la solicitud.');
    const i = await iniciativaPorId(tx, s.iniciativa_id);
    if (!(b.rol in ROLES)) throw new ErrorApp(422, 'Rol no reconocido.');
    if (s.tipo === 'etapa' && b.decision === 'devuelta' && !b.requisitos.length) throw new ErrorApp(422, 'Marca al menos un requisito que deban corregir.');
    if (s.tipo === 'etapa' && b.decision === 'aprobada' && s.estado === 'en_revision') {
      const { reglas } = await leerReglas(tx); const l = await requisitos(tx, i, reglas, s.etapa_destino as Etapa);
      if (!listaParaSolicitar(l)) throw new ErrorApp(422, `Ha dejado de cumplirse: ${l.filter((q) => q.estado === 'pendiente' || q.estado === 'devuelto').map((q) => q.titulo).join(', ')}.`, { requisitos: l }, 'requisitos');
      if (s.etapa_destino === 5 && b.rol === 'finanzas' && i.tipo_beneficio === 'recurrente' && !b.confirmaciones.includes('continuidad')) throw new ErrorApp(422, 'Confirma expresamente que el beneficio se mantendrá.', undefined, 'confirmacion');
    }
    return { estado: (await tx.uno('SELECT firmar_solicitud($1, $2, $3, $4, $5, $6) AS e', [id, b.rol as Rol, b.decision, b.motivo ?? null, b.confirmaciones, b.requisitos]))!.e };
  });
  ruta('POST', '/solicitudes/:id/anular', { cuerpo: z.object({ motivo: nulo(texto()) }) }, async ({ tx, id, cuerpo: b }) => { await tx.q('SELECT anular_solicitud($1, $2)', [id, b.motivo ?? null]); });
  ruta('POST', '/iniciativas/:id/comentarios', { cuerpo: z.object({ texto: obligatorio() }) }, async ({ tx, id, cuerpo: b, usuario }) => {
    const i = await iniciativaPorId(tx, id); const c = await insertar(tx, 'comentarios', { iniciativa_id: id, texto: b.texto, creado_por: usuario });
    if (i.responsable_id && i.responsable_id !== usuario) await tx.q('SELECT avisar($1, $2, $3, $4, $5, $6)', [i.responsable_id, 'comentario', `${i.codigo} · Nuevo comentario`, b.texto.slice(0, 200), `/libro/iniciativas?ficha=${i.codigo}&seccion=historial`, `comentario-${c}`]);
  });
}

export async function insertarIniciativa(tx: Tx, usuario: string, b: Record<string, unknown> & { titulo: string; frente_id?: unknown }): Promise<void> {
  const datos: Fila = { ...b, programa_id: await programaDe(tx, b.frente_id as string), proponente_id: usuario, creado_por: usuario, codigo: '' };
  const k = Object.keys(datos).filter((x) => datos[x] !== undefined);
  await tx.q(`INSERT INTO iniciativas (${k.join(', ')}) VALUES (${k.map((_, n) => `$${n + 1}`).join(', ')})`, k.map((x) => datos[x]));
}
async function cambiarIniciativa(tx: Tx, id: string, version: number, cambios: Record<string, unknown>, usuario: string) {
  const antes = await iniciativaPorId(tx, id); const c = { ...cambios };
  if (c.frente_id && c.frente_id !== antes.frente_id) c.programa_id = await programaDe(tx, c.frente_id as string);
  await actualizar(tx, 'iniciativas', id, version, c);
  if (c.responsable_id && c.responsable_id !== antes.responsable_id) await avisarAsignacion(tx, c.responsable_id as string, usuario, antes.codigo, (c.titulo as string) ?? antes.titulo, 'responsable');
  if (c.suplente_id && c.suplente_id !== antes.suplente_id) await avisarAsignacion(tx, c.suplente_id as string, usuario, antes.codigo, (c.titulo as string) ?? antes.titulo, 'suplente');
}
