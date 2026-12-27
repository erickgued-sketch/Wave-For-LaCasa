// Forma de los datos de la cartera, común al servidor y a la interfaz.
import type { Semaforo, Situacion, TipoBeneficio } from './dominio';
import type { EstadoSemaforo, Mes, ObjetivoAmbito, Paso, Resultado } from './motor';

export type EstadoSemanal = Exclude<Semaforo, 'gris'> | 'sin_actualizar';
export const ESTADOS_SEMANALES: Record<EstadoSemanal, string> = { verde: 'En plan', ambar: 'Con atención', rojo: 'Crítica', sin_actualizar: 'Sin actualizar' };

export interface FilaCartera {
  id: string; codigo: string; titulo: string; programa_id: string; frente_id: string; responsable_id: string | null; suplente_id: string | null;
  pais_id: string | null; centro_id: string | null; marca_id: string | null; canal_id: string | null; etiquetas: string[];
  etapa: number; situacion: Situacion; archivada: boolean; tipo_beneficio: TipoBeneficio; version: number; fecha_inicio: string | null; fecha_fin: string | null;
  estado_semanal: EstadoSemanal; actualizada: string | null; dias_sin_actualizar: number | null;
  avance: number | null; proximo_hito: { titulo: string; fecha: string } | null; bloqueos: number;
  financiero: EstadoSemaforo; ejecucion: EstadoSemaforo; valor_etapa: number | null; estimacion: number | null; validado: number | null;
  r: Omit<Resultado, 'meses' | 'faltantes'> & { faltan: number };
}
export interface Decision {
  id: string; iniciativa_id: string | null; codigo: string | null; titulo: string | null; causa: string; decision: string; decisor_id: string; fecha_limite: string; expuesto_cts: number | null; estado: string; version: number; resolucion: string | null;
}
export interface Cartera {
  ejercicio: number; hoy: string; ultimo_cerrado: number; hasta: number; fecha_cierre: string | null; actualizado_en: string | null;
  filas: FilaCartera[];
  kpi: Omit<Resultado, 'meses' | 'faltantes'> & { faltan: number };
  objetivo: ObjetivoAmbito; desviacion_anual: number | null;
  meses: Mes[]; cascada: Paso[]; cascada_por: 'frente' | 'iniciativa';
  financiero: EstadoSemaforo;
  escalera: { asignado: number | null; identificada: number; validado: number; comprometido: number; implantado: number; confirmado: number | null; confirmado_l5: number };
  por_etapa: Array<{ frente_id: string; valores: number[] }>;
  matriz: Record<EstadoSemanal, number[]>;
  decisiones: Decision[];
}

export interface Filtros {
  ejercicio?: number; hasta?: number; programa?: string[]; frente?: string[]; pais?: string[]; centro?: string[]; marca?: string[]; canal?: string[];
  responsable?: string[]; etapa?: string[]; estado?: string[]; situacion?: string[]; tipo?: string; q?: string; codigo?: string[]; archivadas?: boolean; mias?: boolean;
}
export const FILTROS_LISTA = ['programa', 'frente', 'pais', 'centro', 'marca', 'canal', 'responsable', 'etapa', 'estado', 'situacion', 'codigo'] as const;

export function leerFiltros(p: Record<string, unknown> | URLSearchParams): Filtros {
  const de = (k: string) => (p instanceof URLSearchParams ? p.get(k) : typeof p[k] === 'string' ? (p[k] as string) : null) || undefined;
  const f: Filtros = {};
  const n = (k: string) => { const v = Number(de(k)); return Number.isInteger(v) && v > 0 ? v : undefined; };
  f.ejercicio = n('ejercicio'); f.hasta = n('hasta');
  for (const k of FILTROS_LISTA) { const v = de(k); if (v) f[k] = v.split(',').filter(Boolean).slice(0, 200); }
  f.tipo = de('tipo'); f.q = de('q')?.slice(0, 100); f.archivadas = de('archivadas') === '1' || undefined; f.mias = de('mias') === '1' || undefined;
  return f;
}
export function escribirFiltros(f: Filtros): URLSearchParams {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== false && v !== '' && !(Array.isArray(v) && !v.length)) p.set(k, Array.isArray(v) ? v.join(',') : v === true ? '1' : String(v));
  return p;
}
/** Texto comparable sin tildes ni mayúsculas. */
export const normalizar = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
