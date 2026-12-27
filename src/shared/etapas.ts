// Requisitos L0–L5. La interfaz los muestra y el servidor los exige con esta misma función.
import { entraEnEbitda, MESES, type Concepto, type Etapa, type Seccion, type TipoBeneficio, type TipoEvidencia } from './dominio';
import { euros } from './dinero';
import type { EstadoSemaforo, HitoMotor, Reglas } from './motor';

export interface DatosEtapa {
  titulo: string; problema: string | null; resultadoEsperado: string | null; alcance: string | null; indicadorInicial: string | null; dependencias: string | null;
  frenteId: string; responsableId: string | null; sostenimientoId: string | null; fechaAnalisis: string | null; estimacionCts: number | null; tipoBeneficio: TipoBeneficio;
  caso: null | { lineaBase: string | null; fuente: string | null; hipotesis: string | null; plantilla: string | null; impactoNetoCts: number | null; costesAdicionalesCts: number | null; costeImplantacionCts: number | null; solapamientosRevisados: boolean };
  /** Líneas propias activas y las que llegan por reparto. `planes`: meses con plan por ejercicio. */
  lineas: Array<{ id: string; concepto: Concepto; enEbitda: boolean | null; clave: string | null; propia: boolean; planes: Record<number, number[]> }>;
  hitos: Array<HitoMotor & { responsableId: string | null }>;
  riesgos: number;
  indicadores: Array<{ nombre: string; base: number | null; objetivo: number | null; origen: string | null; valores: number }>;
  evidencias: Array<{ tipo: TipoEvidencia; estado: 'pendiente' | 'aceptada' | 'rechazada'; hitoId: string | null }>;
  /** Meses cerrados, del más reciente al más antiguo, con el beneficio validado de la iniciativa. */
  cierres: Array<{ ejercicio: number; mes: number; recurrenteCts: number | null; puntualCts: number | null }>;
}

export interface Requisito {
  clave: string; titulo: string; estado: 'cumplido' | 'pendiente' | 'devuelto' | 'en_firma'; detalle: string; seccion: Seccion; campo: string;
  /** Los requisitos fijos no se pueden desactivar en la configuración. */
  fijo: boolean;
}
type Base = Omit<Requisito, 'estado'> & { cumple: boolean };

const lleno = (t: string | null | undefined) => Boolean(t && t.trim().length > 2);
const r = (clave: string, titulo: string, cumple: boolean, seccion: Seccion, campo: string, falta: string, hecho = 'Completado', fijo = false): Base =>
  ({ clave, titulo, cumple, detalle: cumple ? hecho : falta, seccion, campo, fijo });

export function requisitosDe(d: DatosEtapa, destino: Etapa, reglas: Reglas): Base[] {
  const financiera = d.tipoBeneficio !== 'no_financiero';
  switch (destino) {
    case 0: return [];
    case 1: return [
      r('problema', 'Problema u oportunidad', lleno(d.problema), 'resumen', 'problema', 'Describe el problema.'),
      r('resultado', 'Resultado esperado', lleno(d.resultadoEsperado), 'resumen', 'resultado_esperado', 'Indica qué se espera conseguir.'),
      r('responsable', 'Responsable titular', Boolean(d.responsableId), 'resumen', 'responsable_id', 'Asigna una persona responsable.', undefined, true),
      r('alcance', 'Alcance', lleno(d.alcance), 'resumen', 'alcance', 'Define qué incluye la iniciativa.'),
      financiera
        ? r('estimacion', 'Estimación inicial', d.estimacionCts !== null, 'resumen', 'estimacion_cts', 'Registra una estimación anual en euros.', d.estimacionCts === null ? '' : `Estimación anual de ${euros(d.estimacionCts)}`)
        : r('estimacion', 'Resultado no financiero estimado', lleno(d.indicadorInicial), 'resumen', 'indicador_inicial', 'Cuantifica el resultado esperado del indicador.'),
      r('indicador', 'Indicador de éxito', lleno(d.indicadorInicial) || d.indicadores.length > 0, 'resumen', 'indicador_inicial', 'Indica con qué se medirá el resultado.'),
      r('fecha_analisis', 'Fecha de análisis', Boolean(d.fechaAnalisis), 'resumen', 'fecha_analisis', 'Fija cuándo estará listo el análisis.'),
    ];
    case 2: {
      const evidencia = d.evidencias.some((e) => e.tipo === 'caso' && e.estado !== 'rechazada');
      const comunes = [
        r('linea_base', 'Línea base', lleno(d.caso?.lineaBase), 'caso', 'linea_base', 'Describe la situación de partida y su medida.'),
        r('fuente', 'Fuente de los datos', lleno(d.caso?.fuente), 'caso', 'fuente', 'Identifica el origen de la línea base.'),
        r('hipotesis', 'Hipótesis', lleno(d.caso?.hipotesis), 'caso', 'hipotesis', 'Explica las hipótesis del cálculo.'),
      ];
      if (!financiera) return [...comunes,
        r('indicador_base', 'Indicador con base, origen y meta', d.indicadores.some((i) => i.base !== null && i.objetivo !== null && lleno(i.origen)), 'indicadores', 'nuevo', 'Registra un indicador con su base, su origen y su meta.', undefined, true),
        r('evidencia_caso', 'Evidencia de la línea base', evidencia, 'evidencias', 'caso', 'Adjunta un archivo de tipo «Caso de negocio».', undefined, true)];
      const ebitda = d.lineas.filter((l) => entraEnEbitda(l.concepto, l.enEbitda) || l.concepto === 'efecto_puntual' || l.concepto === 'coste_implantacion');
      const sinClave = ebitda.filter((l) => l.propia && !lleno(l.clave));
      return [...comunes,
        r('formula', 'Fórmula de cálculo', Boolean(d.caso?.plantilla), 'caso', 'plantilla', 'Elige una plantilla y completa sus datos.'),
        r('impacto', 'Impacto neto calculado', d.caso?.impactoNetoCts !== null && d.caso?.impactoNetoCts !== undefined, 'caso', 'parametros', 'El cálculo todavía no da un impacto neto.', d.caso?.impactoNetoCts != null ? `Impacto neto anual de ${euros(d.caso.impactoNetoCts)}` : '', true),
        r('costes', 'Costes operativos y de implantación', d.caso?.costesAdicionalesCts != null && d.caso?.costeImplantacionCts != null, 'caso', 'costes_adicionales_cts', 'Registra los costes. Escribe 0 si no los hay.'),
        r('lineas', 'Línea de beneficio con clave de atribución', ebitda.length > 0 && sinClave.length === 0, 'impactos', 'lineas', ebitda.length ? 'Hay líneas sin clave de atribución económica.' : 'Crea al menos una línea de impacto con su clave de atribución.', undefined, true),
        r('solapamientos', 'Revisión de solapamientos', Boolean(d.caso?.solapamientosRevisados), 'caso', 'solapamientos_revisados', 'Comprueba que otra iniciativa no recoge el mismo beneficio.', undefined, true),
        r('evidencia_caso', 'Evidencia del caso', evidencia, 'evidencias', 'caso', 'Adjunta un archivo de tipo «Caso de negocio».', undefined, true)];
    }
    case 3: {
      const sinFechas = d.hitos.filter((h) => !h.fechaComprometida || !h.fechaInicio || !h.responsableId);
      const base = [
        r('hitos', 'Hitos con fechas y responsables', d.hitos.length > 0 && sinFechas.length === 0, 'hitos', sinFechas[0]?.id ?? 'nuevo', d.hitos.length ? `Faltan fechas o responsable en: ${sinFechas.map((h) => h.titulo).join(', ')}.` : 'Registra los hitos del plan.', undefined, true),
        r('dependencias', 'Dependencias identificadas', lleno(d.dependencias), 'resumen', 'dependencias', 'Indica las dependencias o escribe «Sin dependencias».'),
        r('riesgos', 'Riesgos valorados', d.riesgos > 0, 'riesgos', 'nuevo', 'Registra al menos un riesgo con su mitigación.'),
        r('indicador_meta', 'Indicador con meta', d.indicadores.some((i) => i.objetivo !== null && i.base !== null), 'indicadores', 'nuevo', 'Registra un indicador con base y meta.'),
      ];
      if (!financiera) return base;
      let falta = '';
      if (!d.lineas.length) falta = 'No hay líneas de impacto.';
      for (const l of d.lineas) {
        const anios = Object.entries(l.planes);
        if (!anios.length) { falta ||= 'Hay líneas sin plan mensual.'; continue; }
        for (const [anio, meses] of anios) {
          const ausentes = MESES.filter((_, i) => !meses.includes(i + 1));
          if (ausentes.length) falta ||= `Plan ${anio} sin importe en: ${ausentes.join(', ')}. Escribe 0 en los meses sin actividad.`;
        }
      }
      return [r('plan_mensual', 'Plan por mes completo', !falta, 'impactos', 'plan', falta, 'Todos los meses tienen importe', true), ...base];
    }
    case 4: {
      const obligatorios = d.hitos.filter((h) => h.imprescindible || h.critico);
      const pendientes = obligatorios.filter((h) => !h.fechaReal || h.avance < 100);
      const sinEvidencia = obligatorios.filter((h) => !d.evidencias.some((e) => e.tipo === 'hito' && e.hitoId === h.id && e.estado === 'aceptada'));
      return [
        r('hitos_completos', 'Hitos imprescindibles completados', obligatorios.length > 0 && !pendientes.length, 'hitos', pendientes[0]?.id ?? 'nuevo', obligatorios.length ? `Pendientes: ${pendientes.map((h) => h.titulo).join(', ')}.` : 'No hay hitos imprescindibles definidos.', undefined, true),
        r('evidencia_operativa', 'Evidencias operativas aceptadas', obligatorios.length > 0 && !sinEvidencia.length, 'evidencias', 'hito', `Falta evidencia aceptada en: ${sinEvidencia.map((h) => h.titulo).join(', ') || 'los hitos imprescindibles'}.`, undefined, true),
      ];
    }
    case 5: {
      const sostenimiento = r('sostenimiento', 'Responsable de mantener el beneficio', Boolean(d.sostenimientoId), 'resumen', 'sostenimiento_id', 'Designa a quien mantendrá el resultado.');
      const aceptada = (t: TipoEvidencia) => d.evidencias.filter((e) => e.tipo === t && e.estado === 'aceptada').length;
      if (d.tipoBeneficio === 'no_financiero') return [
        r('indicador_resultado', 'Resultado del indicador', d.indicadores.some((i) => i.valores > 0 && i.objetivo !== null), 'indicadores', 'nuevo', 'Registra el valor alcanzado por el indicador.', undefined, true),
        r('evidencia_indicador', 'Evidencia del indicador aceptada', aceptada('indicador') > 0, 'evidencias', 'indicador', 'Falta una evidencia de tipo «Indicador» aceptada.', undefined, true),
        sostenimiento];
      if (d.tipoBeneficio === 'puntual') {
        const comprobantes = d.evidencias.filter((e) => e.tipo === 'comprobante' && e.estado !== 'rechazada').length;
        return [
          r('comprobante', 'Comprobante único aceptado', comprobantes === 1 && aceptada('comprobante') === 1, 'evidencias', 'comprobante', comprobantes > 1 ? 'Hay más de un comprobante. Debe quedar uno solo.' : 'Falta un comprobante aceptado por Finanzas.', undefined, true),
          r('real_puntual', 'Resultado validado y conciliado en un mes cerrado', d.cierres.some((c) => (c.puntualCts ?? c.recurrenteCts ?? 0) !== 0), 'impactos', 'real', 'Ningún mes cerrado recoge el resultado puntual validado.', undefined, true),
          sostenimiento];
      }
      let seguidos = 0;
      for (const c of d.cierres) { if ((c.recurrenteCts ?? 0) > 0) seguidos++; else break; }
      return [
        r('cierres', `${reglas.cierresL5} cierres consecutivos validados`, seguidos >= reglas.cierresL5, 'impactos', 'real', `Hay ${seguidos} de ${reglas.cierresL5} cierres consecutivos con beneficio recurrente validado y conciliado.`, `${seguidos} cierres consecutivos validados`, true),
        r('continuidad', 'Evidencia de continuidad aceptada', aceptada('continuidad') > 0, 'evidencias', 'continuidad', 'Falta confirmar con evidencia que el beneficio se mantendrá.', undefined, true),
        sostenimiento];
    }
  }
}

export interface Devolucion { claves: string[]; motivo: string }
export function evaluarEtapa(d: DatosEtapa, destino: Etapa, reglas: Reglas & { requisitosOpcionales?: string[] }, devolucion: Devolucion | null): Requisito[] {
  const lista: Requisito[] = requisitosDe(d, destino, reglas)
    .filter((q) => q.fijo || !(reglas.requisitosOpcionales ?? []).includes(q.clave))
    .map(({ cumple, ...q }) => {
      const devuelto = devolucion && (devolucion.claves.includes(q.clave));
      return { ...q, estado: devuelto ? 'devuelto' as const : cumple ? 'cumplido' as const : 'pendiente' as const, detalle: devuelto ? `Devuelto: ${devolucion.motivo}` : q.detalle };
    });
  if (destino === 5) lista.push({ clave: 'confirmacion', titulo: d.tipoBeneficio === 'no_financiero' ? 'Validación del área competente' : 'Confirmación explícita de Finanzas', estado: 'en_firma', detalle: d.tipoBeneficio === 'recurrente' ? 'Pendiente de confirmar que el beneficio se mantendrá. Se registra al firmar.' : 'Se registra al firmar la solicitud.', seccion: 'requisitos', campo: 'firma', fijo: true });
  return lista;
}
export const listaParaSolicitar = (l: Requisito[]) => l.every((q) => q.estado === 'cumplido' || q.estado === 'en_firma');

export function firmasPara(tipo: 'etapa' | 'plan' | 'situacion', destino: number | null, beneficio: TipoBeneficio, reglas: Reglas, etapa: number, accion?: string | null): string[] {
  if (tipo === 'plan') return etapa < 3 ? ['finanzas'] : reglas.firmas.plan;
  if (tipo === 'situacion') return accion === 'cancelar' && etapa >= 3 ? [...new Set([...reglas.firmas.situacion, 'finanzas'])] : reglas.firmas.situacion;
  const nf = beneficio === 'no_financiero' && (destino === 2 || destino === 3 || destino === 5);
  return reglas.firmas[(nf ? `${destino}nf` : String(destino)) as keyof Reglas['firmas']];
}

// ------------------------------------------------------------ Recomendaciones
export interface Recomendacion { texto: string; regla: string; seccion: Seccion }
export function recomendar(o: { requisitos: Requisito[]; financiero: EstadoSemaforo; ejecucion: EstadoSemaforo; diasSinActualizar: number | null; sinPrevision: number; etapa: number; reglas: Reglas; bloqueos: number }): Recomendacion[] {
  const l: Recomendacion[] = [];
  if (o.ejecucion.color === 'rojo') l.push({ texto: 'Replantea la fecha del hito crítico vencido y pide una decisión con fecha límite.', regla: 'Hay un hito crítico vencido sin concluir.', seccion: 'hitos' });
  if (o.financiero.color === 'rojo' || o.financiero.color === 'ambar') l.push({ texto: 'Explica la causa de la desviación y revisa la previsión de los meses abiertos.', regla: o.financiero.causa, seccion: 'impactos' });
  if (o.sinPrevision > 0) l.push({ texto: `Completa la previsión: faltan ${o.sinPrevision} importes mensuales.`, regla: 'Un mes abierto con plan aprobado no tiene previsión.', seccion: 'impactos' });
  if (o.bloqueos > 0) l.push({ texto: 'Asigna responsable y fecha límite al bloqueo abierto.', regla: 'Hay al menos un bloqueo sin cerrar.', seccion: 'riesgos' });
  if (o.etapa >= 1 && (o.diasSinActualizar === null || o.diasSinActualizar > o.reglas.diasSinActualizar)) l.push({ texto: 'Registra el estado de esta semana.', regla: `Han pasado más de ${o.reglas.diasSinActualizar} días sin actualización semanal.`, seccion: 'semanal' });
  const primero = o.requisitos.find((q) => q.estado === 'devuelto') ?? o.requisitos.find((q) => q.estado === 'pendiente');
  if (primero) l.push({ texto: `Para avanzar, empieza por «${primero.titulo}».`, regla: 'Primer requisito sin cumplir de la etapa siguiente.', seccion: primero.seccion });
  return l;
}

/** Requisitos que la configuración puede desactivar, por etapa. Se obtienen de las propias reglas. */
export function requisitosConfigurables(reglas: Reglas): Array<{ etapa: Etapa; clave: string; titulo: string }> {
  const vacia: DatosEtapa = { titulo: '', problema: null, resultadoEsperado: null, alcance: null, indicadorInicial: null, dependencias: null, frenteId: '', responsableId: null, sostenimientoId: null, fechaAnalisis: null, estimacionCts: null, tipoBeneficio: 'recurrente', caso: null, lineas: [], hitos: [], riesgos: 0, indicadores: [], evidencias: [], cierres: [] };
  const m = new Map<string, { etapa: Etapa; clave: string; titulo: string }>();
  for (const etapa of [1, 2, 3, 4, 5] as Etapa[]) for (const tipoBeneficio of ['recurrente', 'puntual', 'no_financiero'] as TipoBeneficio[]) for (const q of requisitosDe({ ...vacia, tipoBeneficio }, etapa, reglas)) if (!q.fijo) m.set(q.clave, { etapa, clave: q.clave, titulo: q.titulo });
  return [...m.values()];
}
