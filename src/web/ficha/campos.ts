import { TIPOS_BENEFICIO } from '../../shared/dominio';
import { useYo } from '../contexto';
import type { Etiquetas } from '../formulario';

/** Definición única de los datos editables de una iniciativa, para la ficha y el libro. */
export function useCampos(): Etiquetas {
  const y = useYo(); const cat = (t: string): Array<[string, string]> => y.catalogos.filter((c) => c.tipo === t && c.activo).map((c) => [c.id, c.nombre]);
  const l = { titulo: { etiqueta: 'Título', obligatorio: true }, problema: { etiqueta: 'Problema u oportunidad', tipo: 'area' }, propuesta: { etiqueta: 'Propuesta', tipo: 'area' }, resultado_esperado: { etiqueta: 'Resultado esperado', tipo: 'area' }, alcance: { etiqueta: 'Alcance', tipo: 'area' }, exclusiones: { etiqueta: 'Exclusiones', tipo: 'area' }, indicador_inicial: { etiqueta: 'Indicador de éxito', tipo: 'area' }, apoyo_requerido: { etiqueta: 'Apoyo requerido', tipo: 'area' }, dependencias: { etiqueta: 'Dependencias', tipo: 'area', ayuda: 'Si no hay, escribe «Sin dependencias».' },
    patrocinador_id: { etiqueta: 'Patrocinador', tipo: 'persona' }, responsable_id: { etiqueta: 'Responsable titular', tipo: 'persona' }, suplente_id: { etiqueta: 'Responsable suplente', tipo: 'persona' }, sostenimiento_id: { etiqueta: 'Responsable de mantener el beneficio', tipo: 'persona' },
    frente_id: { etiqueta: 'Frente contable principal', tipo: 'opcion', obligatorio: true, opciones: y.frentes.filter((f) => f.activo).map((f) => [f.id, y.programas.length > 1 ? `${f.nombre} · ${y.programa(f.programa_id)}` : f.nombre]) }, tipo_beneficio: { etiqueta: 'Tipo de beneficio', tipo: 'opcion', obligatorio: true, opciones: Object.entries(TIPOS_BENEFICIO) }, pais_id: { etiqueta: 'País', tipo: 'opcion', opciones: cat('pais') }, centro_id: { etiqueta: 'Centro', tipo: 'opcion', opciones: cat('centro') }, marca_id: { etiqueta: 'Marca', tipo: 'opcion', opciones: cat('marca') }, canal_id: { etiqueta: 'Canal', tipo: 'opcion', opciones: cat('canal') }, etiquetas: { etiqueta: 'Etiquetas', tipo: 'etiquetas', ayuda: 'Separadas por comas. Sirven para buscar y no duplican valor.' },
    fecha_analisis: { etiqueta: 'Fecha de análisis', tipo: 'fecha' }, fecha_inicio: { etiqueta: 'Fecha de inicio', tipo: 'fecha' }, fecha_fin: { etiqueta: 'Fecha de fin', tipo: 'fecha' }, estimacion_cts: { etiqueta: 'Estimación inicial anual (€)', tipo: 'importe' } } as unknown as Etiquetas;
  for (const [k, c] of Object.entries(l)) c.clave = k; return l;
}
