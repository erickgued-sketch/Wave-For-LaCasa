import { diasEntre, sumarDias } from './dominio';

export interface HitoFechas { id: string; fechaInicio: string | null; fechaComprometida: string | null; fechaPrevista: string | null; fechaReal: string | null }
export interface Dependencia { hitoId: string; predecesoraId: string }

export function creaCiclo(deps: Dependencia[], hitoId: string, predecesoraId: string): boolean {
  if (hitoId === predecesoraId) return true;
  const pendientes = [predecesoraId]; const vistos = new Set<string>();
  while (pendientes.length) {
    const actual = pendientes.pop()!;
    if (actual === hitoId) return true;
    if (vistos.has(actual)) continue;
    vistos.add(actual);
    for (const d of deps) if (d.hitoId === actual) pendientes.push(d.predecesoraId);
  }
  return false;
}

export interface Efecto { id: string; antes: string; despues: string; dias: number }
const fin = (h: HitoFechas) => h.fechaReal ?? h.fechaPrevista ?? h.fechaComprometida;

/**
 * Efecto de mover la fecha prevista de un hito. Los sucesores se desplazan solo lo
 * necesario para no empezar antes de que termine su predecesora; la holgura absorbe retraso.
 */
export function efectoRetraso(hitos: HitoFechas[], deps: Dependencia[], hitoId: string, nuevaFecha: string): Efecto[] {
  const porId = new Map(hitos.map((h) => [h.id, h]));
  const original = new Map(hitos.map((h) => [h.id, fin(h)]));
  const nuevo = new Map(original);
  nuevo.set(hitoId, nuevaFecha);
  const cola = [hitoId]; let pasos = 0;
  while (cola.length && pasos++ < 10_000) {
    const id = cola.shift()!; const finPredecesora = nuevo.get(id);
    if (!finPredecesora) continue;
    for (const d of deps.filter((x) => x.predecesoraId === id)) {
      const h = porId.get(d.hitoId); const actual = nuevo.get(d.hitoId);
      if (!h || h.fechaReal || !actual) continue;
      const duracion = h.fechaInicio ? Math.max(0, diasEntre(h.fechaInicio, original.get(h.id)!)) : 0;
      const minimo = sumarDias(finPredecesora, duracion);
      if (minimo > actual) { nuevo.set(h.id, minimo); cola.push(h.id); }
    }
  }
  return hitos.flatMap((h) => {
    const antes = original.get(h.id); const despues = nuevo.get(h.id);
    return antes && despues && antes !== despues ? [{ id: h.id, antes, despues, dias: diasEntre(antes, despues) }] : [];
  });
}

/** Selecciones de hitos enlazadas desde los paneles. */
export const CUANDO_HITO = { vencidos: 'Vencidos', criticos: 'Críticos vencidos', proximos: 'Próximos 14 días' } as const;
export function cumpleCuando(h: { fecha_real: string | null; fecha_prevista: string | null; fecha_comprometida: string | null; critico: boolean }, cuando: string | null | undefined, hoy: string): boolean {
  if (!cuando || !(cuando in CUANDO_HITO)) return true; const f = h.fecha_prevista ?? h.fecha_comprometida; if (h.fecha_real || !f) return false;
  return cuando === 'proximos' ? f >= hoy && f <= sumarDias(hoy, 14) : f < hoy && (cuando === 'vencidos' || h.critico);
}
