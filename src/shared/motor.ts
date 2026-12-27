// Motor de beneficios. Es la única definición de las medidas: la usan la ficha,
// el libro, los paneles, las reuniones y las exportaciones.
import { tramo, type Centimos } from './dinero';
import { CONCEPTOS, entraEnEbitda, type Concepto, type Semaforo, type Situacion } from './dominio';

export type Medida = 'plan' | 'plan_original' | 'plan_borrador' | 'prevision' | 'real' | 'declarado';

/** Valor vigente de una línea y un mes. Trae el importe completo y el tramo del reparto. */
export interface Valor {
  iniciativaId: string;
  origenId: string;
  lineaId: string;
  valorId: string;
  concepto: Concepto;
  enEbitda: boolean | null;
  mes: number;
  medida: Medida;
  importeCts: Centimos;
  desdePb: number;
  hastaPb: number;
  centroId: string | null;
  evidenciaId: string | null;
  /** Fecha de cancelación de la iniciativa de origen, si la hay. */
  origenCancelada: string | null;
}

export interface IniciativaMotor {
  id: string;
  situacion: Situacion;
  canceladaEn: string | null;
  objetivoCts: Centimos | null;
}

export interface Contexto {
  ejercicio: number;
  /** Último mes cerrado del ejercicio. 0 si no hay cierres. */
  ultimoCerrado: number;
  /** Mes hasta el que se acumula. Nunca supera el último cerrado. */
  hasta?: number;
  /** Restringe el cálculo a beneficio recurrente, puntual o a un concepto. */
  tipo?: 'recurrente' | 'puntual' | Concepto | null;
  centroId?: string | null;
}

export interface Mes {
  mes: number; cerrado: boolean;
  plan: Centimos | null; planOriginal: Centimos | null; real: Centimos | null; declarado: Centimos | null; prevision: Centimos | null;
}
export interface Faltante { lineaId: string; concepto: Concepto; mes: number; falta: 'real' | 'prevision' }

export interface Resultado {
  meses: Mes[];
  objetivo: Centimos | null;
  planAnual: Centimos | null;
  planOriginalAnual: Centimos | null;
  planAcumulado: Centimos | null;
  realAcumulado: Centimos | null;
  declaradoPendiente: Centimos | null;
  captura: number | null;
  desviacionAcumulada: Centimos | null;
  prevision: Centimos | null;
  previsionProvisional: boolean;
  desviacionPlan: Centimos | null;
  valorEnRiesgo: Centimos;
  recurrenteAnual: Centimos | null;
  puntualAnual: Centimos | null;
  perdidaCancelacion: Centimos;
  faltantes: Faltante[];
}

const sumar = (a: Centimos | null, b: Centimos | null): Centimos | null => (b === null ? a : (a ?? 0) + b);

/** Importe de un valor en EBITDA, con signo y reparto aplicados. */
export function aportacion(v: Valor): Centimos {
  return CONCEPTOS[v.concepto].signo * tramo(v.importeCts, v.desdePb, v.hastaPb);
}

export function admite(v: Pick<Valor, 'concepto' | 'enEbitda' | 'centroId'>, c: Contexto): boolean {
  if (c.centroId && v.centroId !== c.centroId) return false;
  if (!c.tipo || c.tipo === 'recurrente' || c.tipo === 'puntual') {
    if (!entraEnEbitda(v.concepto, v.enEbitda)) return false;
    return !c.tipo || CONCEPTOS[v.concepto].recurrente === (c.tipo === 'recurrente');
  }
  return v.concepto === c.tipo;
}

/** Primer mes del ejercicio sin beneficio futuro a causa de una cancelación (13 si no aplica). */
export function mesDeCorte(cancelada: string | null, ejercicio: number): number {
  if (!cancelada) return 13;
  const [a, m] = cancelada.split('-').map(Number) as [number, number];
  return a < ejercicio ? 1 : a > ejercicio ? 13 : m + 1;
}

export function captura(real: Centimos | null, plan: Centimos | null): number | null {
  if (real === null || plan === null || plan <= 0) return null;
  return (100 * real) / plan;
}

export function calcularIniciativa(ini: IniciativaMotor, valores: Valor[], c: Contexto): Resultado {
  const hasta = Math.min(c.hasta ?? c.ultimoCerrado, c.ultimoCerrado);
  const meses: Mes[] = Array.from({ length: 12 }, (_, i) => ({
    mes: i + 1, cerrado: i + 1 <= c.ultimoCerrado, plan: null, planOriginal: null, real: null, declarado: null, prevision: null,
  }));
  const conPlan = new Map<string, Valor>();
  const conReal = new Set<string>(); const conPrevision = new Set<string>();
  let recurrente: Centimos | null = null; let puntual: Centimos | null = null; let perdida = 0;
  const cortePropio = mesDeCorte(ini.situacion === 'cancelada' ? ini.canceladaEn : null, c.ejercicio);
  const corteDe = (v: Valor) => Math.min(cortePropio, mesDeCorte(v.origenCancelada, c.ejercicio));

  for (const v of valores) {
    if (v.iniciativaId !== ini.id || !admite(v, c)) continue;
    const m = meses[v.mes - 1]!; const k = `${v.lineaId}|${v.mes}`; const x = aportacion(v);
    if (v.medida === 'plan') { m.plan = sumar(m.plan, x); conPlan.set(k, v); }
    else if (v.medida === 'plan_original') m.planOriginal = sumar(m.planOriginal, x);
    else if (v.medida === 'real') {
      if (!m.cerrado) continue; // un real validado cuenta cuando su mes está cerrado
      m.real = sumar(m.real, x); conReal.add(k);
      if (CONCEPTOS[v.concepto].recurrente) recurrente = sumar(recurrente, x); else puntual = sumar(puntual, x);
    } else if (v.medida === 'declarado') m.declarado = sumar(m.declarado, x);
    else if (v.medida === 'prevision' && !m.cerrado) {
      conPrevision.add(k);
      const aplica = v.mes < corteDe(v) ? x : 0;
      m.prevision = sumar(m.prevision, aplica);
      if (CONCEPTOS[v.concepto].recurrente) recurrente = sumar(recurrente, aplica); else puntual = sumar(puntual, aplica);
    }
  }

  const faltantes: Faltante[] = [];
  for (const [k, v] of conPlan) {
    const cancelado = v.mes >= corteDe(v);
    if (v.mes <= c.ultimoCerrado) { if (!conReal.has(k) && !cancelado) faltantes.push({ lineaId: v.lineaId, concepto: v.concepto, mes: v.mes, falta: 'real' }); }
    else if (cancelado) {
      // La pérdida frente al plan se explica como cancelación, con previsión cero explícita.
      perdida += aportacion(v);
      const m = meses[v.mes - 1]!; if (m.prevision === null) m.prevision = 0;
    } else if (!conPrevision.has(k)) faltantes.push({ lineaId: v.lineaId, concepto: v.concepto, mes: v.mes, falta: 'prevision' });
  }
  faltantes.sort((a, b) => a.mes - b.mes);

  let planAnual: Centimos | null = null; let planOriginalAnual: Centimos | null = null; let planAcumulado: Centimos | null = null;
  let realAcumulado: Centimos | null = null; let declarado: Centimos | null = null; let prevision: Centimos | null = null;
  for (const m of meses) {
    planAnual = sumar(planAnual, m.plan); planOriginalAnual = sumar(planOriginalAnual, m.planOriginal);
    declarado = sumar(declarado, m.declarado);
    if (m.mes <= hasta) { planAcumulado = sumar(planAcumulado, m.plan); realAcumulado = sumar(realAcumulado, m.real); }
    prevision = sumar(prevision, m.cerrado ? m.real : m.prevision);
  }
  return {
    meses, objetivo: ini.objetivoCts, planAnual, planOriginalAnual, planAcumulado, realAcumulado, declaradoPendiente: declarado,
    captura: captura(realAcumulado, planAcumulado),
    desviacionAcumulada: realAcumulado === null || planAcumulado === null ? null : realAcumulado - planAcumulado,
    prevision, previsionProvisional: faltantes.length > 0 || (planAnual !== null && prevision === null),
    desviacionPlan: prevision === null || planAnual === null ? null : prevision - planAnual,
    valorEnRiesgo: planAnual === null ? 0 : Math.max(0, planAnual - (prevision ?? 0)),
    recurrenteAnual: recurrente, puntualAnual: puntual, perdidaCancelacion: perdida, faltantes,
  };
}

/** Suma de resultados. El valor en riesgo no compensa excesos entre iniciativas. */
export function agregar(resultados: Resultado[]): Resultado {
  const total: Resultado = {
    meses: Array.from({ length: 12 }, (_, i) => ({ mes: i + 1, cerrado: resultados[0]?.meses[i]?.cerrado ?? false, plan: null, planOriginal: null, real: null, declarado: null, prevision: null })),
    objetivo: null, planAnual: null, planOriginalAnual: null, planAcumulado: null, realAcumulado: null, declaradoPendiente: null, captura: null, desviacionAcumulada: null,
    prevision: null, previsionProvisional: false, desviacionPlan: null, valorEnRiesgo: 0, recurrenteAnual: null, puntualAnual: null, perdidaCancelacion: 0, faltantes: [],
  };
  for (const r of resultados) {
    r.meses.forEach((m, i) => {
      const t = total.meses[i]!;
      t.plan = sumar(t.plan, m.plan); t.planOriginal = sumar(t.planOriginal, m.planOriginal); t.real = sumar(t.real, m.real);
      t.declarado = sumar(t.declarado, m.declarado); t.prevision = sumar(t.prevision, m.prevision);
    });
    for (const k of ['planAnual', 'planOriginalAnual', 'planAcumulado', 'realAcumulado', 'declaradoPendiente', 'prevision', 'recurrenteAnual', 'puntualAnual'] as const) total[k] = sumar(total[k], r[k]);
    total.valorEnRiesgo += r.valorEnRiesgo; total.perdidaCancelacion += r.perdidaCancelacion;
    total.previsionProvisional ||= r.previsionProvisional;
    total.faltantes.push(...r.faltantes);
  }
  total.captura = captura(total.realAcumulado, total.planAcumulado);
  if (total.realAcumulado !== null && total.planAcumulado !== null) total.desviacionAcumulada = total.realAcumulado - total.planAcumulado;
  if (total.prevision !== null && total.planAnual !== null) total.desviacionPlan = total.prevision - total.planAnual;
  return total;
}

// ---------------------------------------------------------------- Objetivos
export interface Objetivo { ambito: 'grupo' | 'programa' | 'frente' | 'iniciativa'; programaId: string | null; frenteId: string | null; iniciativaId: string | null; importeCts: Centimos | null }
export interface ObjetivoAmbito { importe: Centimos | null; origen: 'grupo' | 'programa' | 'frente' | 'iniciativa' | 'plan' | 'ninguno'; descripcion: string }

/**
 * Objetivo comparable con el ámbito filtrado. Nunca suma un padre con sus hijos:
 * usa un único nivel y, si no está completo, baja al siguiente.
 */
export function objetivoDelAmbito(o: {
  objetivos: Objetivo[]; iniciativas: string[]; plan: Centimos | null;
  /** Ámbitos elegidos o, sin filtro, los visibles. `total` indica alcance de Grupo sin filtros. */
  total: boolean; programas: string[]; frentes: string[]; soloEstructura: boolean;
}): ObjetivoAmbito {
  const valor = (f: (x: Objetivo) => boolean) => o.objetivos.find(f)?.importeCts ?? null;
  const nivel = (ids: string[], f: (x: Objetivo, id: string) => boolean): Centimos | null => {
    if (!ids.length) return null;
    let s = 0;
    for (const id of ids) { const v = valor((x) => f(x, id)); if (v === null) return null; s += v; }
    return s;
  };
  if (o.soloEstructura) {
    if (o.total) { const g = valor((x) => x.ambito === 'grupo'); if (g !== null) return { importe: g, origen: 'grupo', descripcion: 'Objetivo anual del Grupo' }; }
    const p = nivel(o.programas, (x, id) => x.ambito === 'programa' && x.programaId === id);
    if (p !== null) return { importe: p, origen: 'programa', descripcion: 'Suma de objetivos de los programas del ámbito' };
    const f = nivel(o.frentes, (x, id) => x.ambito === 'frente' && x.frenteId === id);
    if (f !== null) return { importe: f, origen: 'frente', descripcion: 'Suma de objetivos de los frentes del ámbito' };
  }
  const i = nivel(o.iniciativas, (x, id) => x.ambito === 'iniciativa' && x.iniciativaId === id);
  if (i !== null) return { importe: i, origen: 'iniciativa', descripcion: 'Suma de objetivos de las iniciativas filtradas' };
  if (o.plan !== null) return { importe: o.plan, origen: 'plan', descripcion: 'Sin objetivo para este filtro: se usa el plan aprobado como referencia' };
  return { importe: null, origen: 'ninguno', descripcion: 'Sin objetivo ni plan aprobado para este filtro' };
}

// ------------------------------------------------------------------ Cascada
export interface Paso { clave: string; nombre: string; tipo: 'total' | 'ajuste'; importe: Centimos; desde: Centimos; hasta: Centimos }

/** Del objetivo a la previsión. El primer ajuste es la diferencia entre objetivo y plan asignado. */
export function cascada(objetivo: ObjetivoAmbito, plan: Centimos | null, grupos: Array<{ clave: string; nombre: string; plan: Centimos | null; prevision: Centimos | null }>): Paso[] {
  const inicio = objetivo.importe ?? plan;
  if (inicio === null) return [];
  const pasos: Paso[] = [{ clave: 'objetivo', nombre: objetivo.origen === 'plan' || objetivo.importe === null ? 'Plan aprobado' : 'Objetivo', tipo: 'total', importe: inicio, desde: 0, hasta: inicio }];
  let acumulado = inicio;
  const ajuste = (clave: string, nombre: string, importe: Centimos) => {
    if (importe === 0) return;
    pasos.push({ clave, nombre, tipo: 'ajuste', importe, desde: acumulado, hasta: acumulado + importe });
    acumulado += importe;
  };
  ajuste('asignacion', 'Plan sin asignar', (plan ?? 0) - inicio);
  for (const g of grupos) ajuste(g.clave, g.nombre, (g.prevision ?? 0) - (g.plan ?? 0));
  pasos.push({ clave: 'prevision', nombre: 'Previsión', tipo: 'total', importe: acumulado, desde: 0, hasta: acumulado });
  return pasos;
}

// ---------------------------------------------------------- Ritmo anualizado
export interface Ritmo { importe: Centimos | null; metodo: string }
export function ritmoAnualizado(meses: Mes[], recurrenteMensual: Array<Centimos | null>, estacional: boolean): Ritmo {
  const cerrados = meses.filter((m) => m.cerrado && recurrenteMensual[m.mes - 1] !== null && recurrenteMensual[m.mes - 1] !== undefined);
  if (estacional) {
    if (cerrados.length < 12) return { importe: null, metodo: `Beneficio estacional: hace falta un ciclo completo de 12 meses comparables y hay ${cerrados.length}.` };
    return { importe: cerrados.reduce((s, m) => s + recurrenteMensual[m.mes - 1]!, 0), metodo: 'Suma del ciclo completo de 12 meses cerrados, por ser un beneficio estacional.' };
  }
  if (cerrados.length < 3) return { importe: null, metodo: `Hacen falta tres meses cerrados validados y hay ${cerrados.length}.` };
  const ultimos = cerrados.slice(-3).map((m) => recurrenteMensual[m.mes - 1]!);
  return { importe: Math.round((ultimos.reduce((a, b) => a + b, 0) / 3) * 12), metodo: 'Media recurrente de los tres últimos meses cerrados × 12.' };
}

// ---------------------------------------------------------------- Semáforos
export interface Reglas {
  capturaVerde: number; capturaAmbar: number; diasSinActualizar: number; cierresL5: number;
  exige_archivo_real: boolean; exige_conciliacion: boolean;
  firmas: Record<'1' | '2' | '3' | '4' | '5' | 'plan' | 'situacion' | '2nf' | '3nf' | '5nf', string[]>;
}
/** Supuestos iniciales. Rigen hasta que Finanzas confirme una versión propia. */
export const REGLAS_INICIALES: Reglas = {
  capturaVerde: 95, capturaAmbar: 85, diasSinActualizar: 7, cierresL5: 3, exige_archivo_real: true, exige_conciliacion: true,
  firmas: {
    1: ['lider_frente'], 2: ['finanzas', 'lider_frente'], 3: ['transformacion', 'finanzas'], 4: ['lider_frente', 'transformacion'], 5: ['finanzas', 'transformacion'],
    plan: ['finanzas', 'transformacion'], situacion: ['transformacion'], '2nf': ['transformacion', 'lider_frente'], '3nf': ['transformacion', 'lider_frente'], '5nf': ['lider_frente', 'transformacion'],
  },
};
export interface EstadoSemaforo { color: Semaforo; causa: string }

export function semaforoFinanciero(r: Pick<Resultado, 'captura' | 'planAcumulado' | 'realAcumulado' | 'desviacionAcumulada' | 'faltantes'>, reglas: Reglas): EstadoSemaforo {
  const sinReal = r.faltantes.filter((f) => f.falta === 'real').length;
  if (r.planAcumulado === null) return { color: 'gris', causa: 'No hay plan aprobado en meses cerrados.' };
  if (sinReal) return { color: 'gris', causa: `Faltan datos comparables: ${sinReal} ${sinReal === 1 ? 'importe real' : 'importes reales'} sin validar en meses cerrados.` };
  if (r.realAcumulado === null) return { color: 'gris', causa: 'No hay resultados validados en meses cerrados.' };
  if (r.captura === null) return { color: 'gris', causa: 'La captura no aplica porque el plan acumulado es cero o negativo. Consulta la desviación en euros.' };
  const c = r.captura.toLocaleString('es-ES', { maximumFractionDigits: 1 });
  if (r.captura >= reglas.capturaVerde) return { color: 'verde', causa: `Captura del ${c} %, igual o superior al ${reglas.capturaVerde} %.` };
  if (r.captura >= reglas.capturaAmbar) return { color: 'ambar', causa: `Captura del ${c} %, entre el ${reglas.capturaAmbar} % y el ${reglas.capturaVerde} %.` };
  return { color: 'rojo', causa: `Captura del ${c} %, por debajo del ${reglas.capturaAmbar} %.` };
}

export interface HitoMotor { id: string; titulo: string; critico: boolean; imprescindible: boolean; avance: number; peso: number | null; fechaInicio: string | null; fechaComprometida: string | null; fechaPrevista: string | null; fechaReal: string | null }

export function semaforoEjecucion(hitos: HitoMotor[], bloqueos: string[], hoy: string): EstadoSemaforo {
  const pendientes = hitos.filter((h) => !h.fechaReal);
  const vencido = (h: HitoMotor) => h.fechaComprometida !== null && h.fechaComprometida < hoy;
  const criticos = pendientes.filter((h) => h.critico && vencido(h));
  if (criticos.length) return { color: 'rojo', causa: `Hito crítico vencido: ${criticos.map((h) => h.titulo).join(', ')}.` };
  if (bloqueos.length) return { color: 'ambar', causa: `Bloqueo abierto: ${bloqueos.join('; ')}.` };
  const retraso = pendientes.filter((h) => vencido(h) || (h.fechaPrevista && h.fechaComprometida && h.fechaPrevista > h.fechaComprometida));
  if (retraso.length) return { color: 'ambar', causa: `Retraso en: ${retraso.map((h) => h.titulo).join(', ')}.` };
  if (!hitos.length) return { color: 'gris', causa: 'Sin plan: no hay hitos registrados.' };
  return { color: 'verde', causa: pendientes.length ? 'Los hitos avanzan conforme al plan.' : 'Todos los hitos están concluidos.' };
}

/** Avance ponderado por peso. Devuelve null («Sin plan») si faltan pesos válidos. */
export function avancePonderado(hitos: Array<Pick<HitoMotor, 'avance' | 'peso'>>): number | null {
  if (!hitos.length || hitos.some((h) => h.peso === null)) return null;
  const pesos = hitos.reduce((s, h) => s + h.peso!, 0);
  if (pesos <= 0) return null;
  return hitos.reduce((s, h) => s + h.peso! * h.avance, 0) / pesos;
}

export interface TendenciaIndicador { estado: 'mejora' | 'empeora' | 'estable' | 'sin_datos'; avance: number | null; texto: string }
/** Interpreta un indicador según su sentido de mejora. */
export function leerIndicador(i: { sentido: 'subir' | 'bajar'; base: number | null; objetivo: number | null }, valores: number[]): TendenciaIndicador {
  const actual = valores.at(-1); const previo = valores.at(-2) ?? i.base;
  if (actual === undefined) return { estado: 'sin_datos', avance: null, texto: 'Sin datos' };
  const avance = i.base !== null && i.objetivo !== null && i.base !== i.objetivo ? (100 * (actual - i.base)) / (i.objetivo - i.base) : null;
  if (previo === null || previo === undefined || previo === actual) return { estado: 'estable', avance, texto: 'Estable' };
  const mejora = (actual > previo) === (i.sentido === 'subir');
  const verbo = actual > previo ? 'Sube' : 'Baja';
  return { estado: mejora ? 'mejora' : 'empeora', avance, texto: `${verbo}: ${mejora ? 'mejora' : 'empeora'}` };
}
