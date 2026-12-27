import type { Cartera, Decision, EstadoSemanal, FilaCartera, Filtros } from '../shared/cartera';
import { normalizar } from '../shared/cartera';
import { CONCEPTOS, diasEntre, type Concepto } from '../shared/dominio';
import { admite, agregar, aportacion, avancePonderado, calcularIniciativa, cascada, mesDeCorte, objetivoDelAmbito, REGLAS_INICIALES, semaforoEjecucion, semaforoFinanciero, type Contexto, type HitoMotor, type Objetivo, type Reglas, type Resultado, type Valor } from '../shared/motor';
import type { Fila, Tx } from './bd';

export type ReglasVigentes = Reglas & { requisitosOpcionales: string[] };
export async function leerReglas(tx: Tx): Promise<{ reglas: ReglasVigentes; confirmadas: Fila | null }> {
  const f = await tx.uno(`SELECT id, contenido, vigente_desde, confirmada_en, confirmada_por FROM reglas WHERE confirmada_en IS NOT NULL AND vigente_desde <= hoy() ORDER BY vigente_desde DESC, numero DESC LIMIT 1`);
  const c = (f?.contenido ?? {}) as Partial<ReglasVigentes>;
  return { reglas: { ...REGLAS_INICIALES, requisitosOpcionales: [], ...c, firmas: { ...REGLAS_INICIALES.firmas, ...(c.firmas ?? {}) } }, confirmadas: f ?? null };
}
export async function ultimoCerrado(tx: Tx, ejercicio: number): Promise<{ mes: number; fecha: string | null }> {
  // Meses cerrados de forma consecutiva desde enero.
  const f = await tx.q(`SELECT mes, cerrado_en FROM periodos WHERE ejercicio = $1 AND estado = 'cerrado' ORDER BY mes`, [ejercicio]);
  let mes = 0; let fecha: string | null = null;
  for (const p of f) { if (p.mes !== mes + 1) break; mes = p.mes; fecha = p.cerrado_en.toISOString(); }
  return { mes, fecha };
}
export async function leerValores(tx: Tx, ejercicio: number): Promise<Array<Valor & Fila>> {
  return (await tx.q('SELECT * FROM valores_atribuidos($1)', [ejercicio])).map((v) => ({
    ...v, iniciativaId: v.iniciativa_id, origenId: v.origen_id, lineaId: v.linea_id, valorId: v.valor_id, concepto: v.concepto as Concepto, enEbitda: v.en_ebitda, mes: v.mes, medida: v.medida,
    importeCts: v.importe_cts, desdePb: v.desde_pb, hastaPb: v.hasta_pb, centroId: v.centro_id, evidenciaId: v.evidencia_id, origenCancelada: v.origen_cancelada,
  }));
}
export const aHito = (h: Fila): HitoMotor & { responsableId: string | null; iniciativaId: string } => ({
  id: h.id, iniciativaId: h.iniciativa_id, titulo: h.titulo, critico: h.critico, imprescindible: h.imprescindible, avance: h.avance, peso: h.peso, fechaInicio: h.fecha_inicio, fechaComprometida: h.fecha_comprometida, fechaPrevista: h.fecha_prevista, fechaReal: h.fecha_real, responsableId: h.responsable_id });
export async function leerObjetivos(tx: Tx, ejercicio: number): Promise<Objetivo[]> {
  return (await tx.q(`SELECT DISTINCT ON (ambito, programa_id, frente_id, iniciativa_id) * FROM objetivos WHERE ejercicio = $1 AND vigente_desde <= hoy() ORDER BY ambito, programa_id, frente_id, iniciativa_id, version DESC`, [ejercicio]))
    .map((o) => ({ ambito: o.ambito, programaId: o.programa_id, frenteId: o.frente_id, iniciativaId: o.iniciativa_id, importeCts: o.importe_cts }));
}

const resumir = (r: Resultado) => { const { meses: _m, faltantes, ...x } = r; return { ...x, faltan: faltantes.length }; };
const agrupar = <T,>(l: T[], k: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of l) { const c = k(x); const g = m.get(c); if (g) g.push(x); else m.set(c, [x]); } return m; };

export interface CarteraInterna extends Cartera { resultados: Map<string, Resultado>; valores: Array<Valor & Fila>; reglas: ReglasVigentes; contexto: Contexto; canceladas: Map<string, string> }

/** Única fuente de los paneles, el libro, las reuniones, los cortes y las exportaciones. */
export async function cargarCartera(tx: Tx, f: Filtros, usuarioId: string | null): Promise<CarteraInterna> {
  const base = (await tx.uno('SELECT hoy() AS hoy, (SELECT ejercicio FROM organizacion) AS ejercicio'))!;
  const hoy = base.hoy as string; const ejercicio = f.ejercicio ?? base.ejercicio ?? Number(hoy.slice(0, 4));
  const cerrado = await ultimoCerrado(tx, ejercicio); const { reglas } = await leerReglas(tx);
  const [inis, vals, objetivos, hitos, bloqueos, actualizaciones, casos, estructura] = [
    await tx.q('SELECT * FROM iniciativas WHERE ($1 OR archivada_en IS NULL) ORDER BY codigo', [f.archivadas ?? false]),
    await leerValores(tx, ejercicio), await leerObjetivos(tx, ejercicio),
    (await tx.q('SELECT * FROM hitos WHERE eliminado_en IS NULL')).map(aHito),
    await tx.q(`SELECT iniciativa_id, titulo FROM riesgos WHERE tipo = 'bloqueo' AND estado = 'abierto'`),
    await tx.q('SELECT DISTINCT ON (iniciativa_id) iniciativa_id, semana, estado, bloqueo, creado_en FROM actualizaciones ORDER BY iniciativa_id, semana DESC, version DESC'),
    await tx.q('SELECT DISTINCT ON (iniciativa_id) iniciativa_id, impacto_neto_cts FROM casos_negocio WHERE aprobado_en IS NOT NULL ORDER BY iniciativa_id, version DESC'),
    await tx.q(`SELECT f.id AS frente_id, f.programa_id, f.nombre, tiene_rol(ARRAY['direccion','transformacion','finanzas','lider_frente','consulta'], f.programa_id, f.id) AS visible,
                       tiene_rol(ARRAY['direccion','transformacion','finanzas','lider_frente','consulta'], f.programa_id, NULL) AS programa_visible,
                       tiene_rol(ARRAY['direccion','transformacion','finanzas','lider_frente','consulta'], NULL, NULL) AS total FROM frentes f WHERE f.activo ORDER BY f.nombre`),
  ];
  const conceptoCentro = f.centro?.length === 1 ? f.centro[0]! : null;
  const contexto: Contexto = { ejercicio, ultimoCerrado: cerrado.mes, hasta: f.hasta ? Math.min(f.hasta, cerrado.mes) : cerrado.mes, tipo: (f.tipo as Contexto['tipo']) ?? null };
  const vPorIni = agrupar(vals, (v) => v.iniciativaId); const hPorIni = agrupar(hitos, (h) => h.iniciativaId); const bPorIni = agrupar(bloqueos, (b) => b.iniciativa_id);
  const aPorIni = new Map(actualizaciones.map((a) => [a.iniciativa_id as string, a])); const cPorIni = new Map(casos.map((c) => [c.iniciativa_id as string, c.impacto_neto_cts as number | null]));
  const objPorIni = new Map(objetivos.filter((o) => o.ambito === 'iniciativa').map((o) => [o.iniciativaId!, o.importeCts]));
  const q = f.q ? normalizar(f.q) : null;
  const en = (l: string[] | undefined, v: string | null) => !l?.length || (v !== null && l.includes(v));

  const filas: FilaCartera[] = []; const resultados = new Map<string, Resultado>();
  for (const i of inis) {
    if (!en(f.programa, i.programa_id) || !en(f.frente, i.frente_id) || !en(f.pais, i.pais_id) || !en(f.marca, i.marca_id) || !en(f.canal, i.canal_id) || !en(f.codigo, i.codigo)) continue;
    if (f.responsable?.length && !f.responsable.includes(i.responsable_id) && !f.responsable.includes(i.suplente_id)) continue;
    if (!en(f.etapa, String(i.etapa)) || !en(f.situacion, i.situacion)) continue;
    if (f.mias && ![i.responsable_id, i.suplente_id, i.proponente_id, i.patrocinador_id].includes(usuarioId)) continue;
    if (q && !normalizar([i.codigo, i.titulo, i.problema, i.referencia_externa, ...(i.etiquetas ?? [])].filter(Boolean).join(' ')).includes(q)) continue;
    let valores = vPorIni.get(i.id) ?? [];
    if (f.centro?.length) {
      const enCentro = valores.filter((v) => f.centro!.includes((v.centroId ?? i.centro_id) as string));
      if (!f.centro.includes(i.centro_id) && !enCentro.length) continue;
      valores = enCentro;
    }
    const h = hPorIni.get(i.id) ?? []; const a = aPorIni.get(i.id); const b = (bPorIni.get(i.id) ?? []).map((x) => x.titulo as string);
    if (a?.bloqueo) b.push(a.bloqueo);
    const dias = a ? diasEntre(a.creado_en.toISOString().slice(0, 10), hoy) : null;
    const estado: EstadoSemanal = dias === null || dias > reglas.diasSinActualizar ? 'sin_actualizar' : a!.estado;
    if (!en(f.estado, estado)) continue;
    const r = calcularIniciativa({ id: i.id, situacion: i.situacion, canceladaEn: i.cancelada_en, objetivoCts: objPorIni.get(i.id) ?? null }, valores, contexto);
    resultados.set(i.id, r);
    const proximo = h.filter((x) => !x.fechaReal && (x.fechaPrevista ?? x.fechaComprometida)).sort((x, y) => (x.fechaPrevista ?? x.fechaComprometida)!.localeCompare((y.fechaPrevista ?? y.fechaComprometida)!))[0];
    const validado = cPorIni.get(i.id) ?? null;
    filas.push({
      id: i.id, codigo: i.codigo, titulo: i.titulo, programa_id: i.programa_id, frente_id: i.frente_id, responsable_id: i.responsable_id, suplente_id: i.suplente_id, pais_id: i.pais_id, centro_id: i.centro_id, marca_id: i.marca_id, canal_id: i.canal_id,
      etiquetas: i.etiquetas, etapa: i.etapa, situacion: i.situacion, archivada: i.archivada_en !== null, tipo_beneficio: i.tipo_beneficio, version: i.version, fecha_inicio: i.fecha_inicio, fecha_fin: i.fecha_fin,
      estado_semanal: estado, actualizada: a ? a.creado_en.toISOString() : null, dias_sin_actualizar: dias, avance: avancePonderado(h),
      proximo_hito: proximo ? { titulo: proximo.titulo, fecha: (proximo.fechaPrevista ?? proximo.fechaComprometida)! } : null, bloqueos: b.length,
      financiero: semaforoFinanciero(r, reglas), ejecucion: semaforoEjecucion(h, b, hoy), estimacion: i.estimacion_cts, validado,
      valor_etapa: r.planAnual ?? (i.etapa >= 2 ? validado : null) ?? i.estimacion_cts, r: resumir(r),
    });
  }

  const listaR = filas.map((x) => resultados.get(x.id)!); const total = agregar(listaR);
  if (!listaR.length) total.meses.forEach((m) => { m.cerrado = m.mes <= cerrado.mes; });
  const visibles = estructura.filter((e) => e.visible);
  const alcanceTotal = Boolean(estructura[0]?.total ?? (await tx.uno(`SELECT tiene_rol(ARRAY['direccion','transformacion','finanzas','lider_frente','consulta'], NULL, NULL) AS t`))!.t);
  const fueraDeEstructura = [f.pais, f.centro, f.marca, f.canal, f.responsable, f.etapa, f.estado, f.situacion, f.codigo].some((x) => x?.length) || Boolean(f.tipo || f.q || f.mias) || conceptoCentro !== null;
  const conFrente = Boolean(f.frente?.length); const conPrograma = Boolean(f.programa?.length);
  const frentes = visibles.filter((e) => en(f.frente, e.frente_id) && en(f.programa, e.programa_id));
  const programasPosibles = conFrente ? [] : [...new Set(frentes.filter((e) => e.programa_visible).map((e) => e.programa_id as string))];
  const cubreProgramas = frentes.every((e) => e.programa_visible);
  const objetivo = objetivoDelAmbito({
    objetivos, iniciativas: filas.filter((x) => x.r.planAnual !== null || objPorIni.get(x.id) != null).map((x) => x.id), plan: total.planAnual,
    total: alcanceTotal && !conFrente && !conPrograma, programas: cubreProgramas ? programasPosibles : [], frentes: frentes.map((e) => e.frente_id), soloEstructura: !fueraDeEstructura && visibles.length > 0 });

  const grupos = agrupar(filas, (x) => x.frente_id); const porIniciativa = grupos.size === 1; const nombreFrente = new Map(estructura.map((e) => [e.frente_id as string, e.nombre as string]));
  const partes = porIniciativa
    ? filas.map((x) => ({ clave: x.codigo, nombre: x.codigo, plan: x.r.planAnual, prevision: x.r.prevision }))
    : [...grupos].map(([k, l]) => { const t = agregar(l.map((x) => resultados.get(x.id)!)); return { clave: k, nombre: nombreFrente.get(k) ?? 'Frente inactivo', plan: t.planAnual, prevision: t.prevision }; }).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const activas = filas.filter((x) => x.situacion !== 'cancelada' && !x.archivada); const sumaDe = (l: FilaCartera[], g: (x: FilaCartera) => number | null) => l.reduce((s, x) => s + (g(x) ?? 0), 0);
  const matriz: Cartera['matriz'] = { verde: [0, 0, 0, 0, 0, 0], ambar: [0, 0, 0, 0, 0, 0], rojo: [0, 0, 0, 0, 0, 0], sin_actualizar: [0, 0, 0, 0, 0, 0] };
  for (const x of activas) matriz[x.estado_semanal][x.etapa]!++;
  const ids = new Set(filas.map((x) => x.id));
  const decisiones = (await tx.q(`SELECT d.*, i.codigo, i.titulo FROM decisiones d LEFT JOIN iniciativas i ON i.id = d.iniciativa_id WHERE d.estado = 'pendiente'`))
    .filter((d) => (d.iniciativa_id ? ids.has(d.iniciativa_id) : !fueraDeEstructura && (!conFrente || f.frente!.includes(d.frente_id)) && (!conPrograma || f.programa!.includes(d.programa_id))))
    .sort((a, b) => (b.expuesto_cts ?? 0) - (a.expuesto_cts ?? 0) || String(a.fecha_limite).localeCompare(String(b.fecha_limite))) as unknown as Decision[];
  const ultima = actualizaciones.filter((a) => ids.has(a.iniciativa_id)).reduce<Date | null>((m, a) => (!m || a.creado_en > m ? a.creado_en : m), null);

  return {
    ejercicio, hoy, ultimo_cerrado: cerrado.mes, hasta: contexto.hasta!, fecha_cierre: cerrado.fecha, actualizado_en: ultima?.toISOString() ?? null, filas, kpi: resumir(total), objetivo,
    desviacion_anual: objetivo.importe !== null && total.prevision !== null ? total.prevision - objetivo.importe : null, meses: total.meses,
    cascada: cascada(objetivo, total.planAnual, partes), cascada_por: porIniciativa ? 'iniciativa' : 'frente', financiero: semaforoFinanciero(total, reglas),
    escalera: {
      asignado: objetivo.origen === 'plan' || objetivo.origen === 'ninguno' ? null : objetivo.importe, identificada: sumaDe(activas.filter((x) => x.etapa >= 1), (x) => x.valor_etapa), validado: sumaDe(activas.filter((x) => x.etapa >= 2), (x) => x.valor_etapa),
      comprometido: sumaDe(activas.filter((x) => x.etapa >= 3), (x) => x.r.planAnual), implantado: sumaDe(activas.filter((x) => x.etapa >= 4), (x) => x.r.planAnual), confirmado: total.realAcumulado, confirmado_l5: sumaDe(filas.filter((x) => x.etapa === 5), (x) => x.r.realAcumulado),
    },
    por_etapa: [...grupos].map(([k, l]) => ({ frente_id: k, valores: [0, 1, 2, 3, 4, 5].map((e) => sumaDe(l.filter((x) => x.etapa === e && x.situacion !== 'cancelada'), (x) => x.valor_etapa)) })),
    matriz, decisiones, resultados, valores: vals, reglas, contexto, canceladas: new Map(inis.filter((i) => i.situacion === 'cancelada').map((i) => [i.id as string, i.cancelada_en as string])),
  };
}
export function publica(c: CarteraInterna): Cartera { const { resultados: _r, valores: _v, reglas: _g, contexto: _c, canceladas: _d, ...x } = c; return x; }

/** Importes mensuales del alcance consultado, con los mismos filtros que los paneles. Lo usan el libro y las exportaciones. */
export function detalleValores(c: CarteraInterna, f: Filtros, o: { medida?: string; mes?: number } = {}): Array<Valor & Fila & { aporta: number }> {
  const porId = new Map(c.filas.map((x) => [x.id, x])); const tipo = (f.tipo as Contexto['tipo']) ?? null;
  return c.valores.filter((v) => {
    const i = porId.get(v.iniciativaId); if (!i || (o.mes && v.mes !== o.mes)) return false;
    if (f.centro?.length && !f.centro.includes((v.centroId ?? i.centro_id) as string)) return false;
    if (tipo && !admite(v, { ...c.contexto, tipo, centroId: null })) return false;
    // «Previsión» es el total anual: real validado de meses cerrados y previsión de los abiertos.
    if (!o.medida) return true; if (o.medida === 'prevision') return v.mes <= c.ultimo_cerrado ? v.medida === 'real' : v.medida === 'prevision'; if (o.medida === 'real') return v.medida === 'real' && v.mes <= c.ultimo_cerrado; return v.medida === o.medida;
  }).map((v) => ({ ...v, aporta: v.medida === 'prevision' && v.mes >= Math.min(mesDeCorte(c.canceladas.get(v.iniciativaId) ?? null, c.ejercicio), mesDeCorte(v.origenCancelada, c.ejercicio)) ? 0 : aportacion(v) }));
}

/** Beneficio recurrente mensual de una iniciativa, con signo y reparto aplicados. */
export function recurrenteMensual(r: Map<string, Resultado>, id: string, valores: Valor[], c: Contexto): Array<number | null> {
  const ini = r.get(id); if (!ini) return [];
  const x = calcularIniciativa({ id, situacion: 'activa', canceladaEn: null, objetivoCts: null }, valores, { ...c, tipo: 'recurrente' });
  return x.meses.map((m) => m.real);
}
export const signo = (c: Concepto) => CONCEPTOS[c].signo;
