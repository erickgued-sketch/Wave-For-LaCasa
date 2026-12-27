// CSV para Excel en español: UTF-8, punto y coma y coma decimal.
export function leerCsv(texto: string): string[][] {
  const t = texto.replace(/^\uFEFF/, ''); const primera = t.split(/\r?\n/, 1)[0] ?? '';
  const sep = [';', '\t', ','].map((s) => [s, primera.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const filas: string[][] = []; let fila: string[] = []; let celda = ''; let dentro = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (dentro) { if (c === '"') { if (t[i + 1] === '"') { celda += '"'; i++; } else dentro = false; } else celda += c; }
    else if (c === '"' && celda === '') dentro = true;
    else if (c === sep) { fila.push(celda); celda = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; fila.push(celda); filas.push(fila); fila = []; celda = ''; }
    else celda += c;
  }
  if (dentro) throw new Error('Hay unas comillas sin cerrar.');
  if (celda !== '' || fila.length) { fila.push(celda); filas.push(fila); }
  return filas.filter((f) => f.some((c) => c.trim() !== ''));
}
export type Celda = string | number | boolean | null | undefined;
/** Los textos que una hoja de cálculo interpretaría como fórmula se neutralizan con un apóstrofo. */
export function celdaCsv(v: Celda): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v).replace('.', ',');
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  const s = /^[\s]*[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[";\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}
export const escribirCsv = (filas: Celda[][]) => `\uFEFF${filas.map((f) => f.map(celdaCsv).join(';')).join('\r\n')}\r\n`;
/** Céntimos como número decimal con coma, sin pérdida de precisión. */
export const importeCsv = (c: number | null | undefined): number | null => (c === null || c === undefined ? null : c / 100);

export type TipoImportacion = 'iniciativas' | 'hitos' | 'impactos';
export interface ColumnaCsv { clave: string; nombre: string; obligatoria?: boolean; ayuda: string }
export const PLANTILLAS_CSV: Record<TipoImportacion, { nombre: string; columnas: ColumnaCsv[] }> = {
  iniciativas: { nombre: 'Iniciativas', columnas: [
    { clave: 'referencia_externa', nombre: 'Referencia', obligatoria: true, ayuda: 'Identificador propio y único. Evita duplicados al repetir la importación.' },
    { clave: 'titulo', nombre: 'Título', obligatoria: true, ayuda: 'Entre 3 y 200 caracteres.' }, { clave: 'programa', nombre: 'Programa', obligatoria: true, ayuda: 'Código o nombre del programa.' }, { clave: 'frente', nombre: 'Frente', obligatoria: true, ayuda: 'Nombre del frente contable principal.' },
    { clave: 'problema', nombre: 'Problema', ayuda: 'Problema que resuelve.' }, { clave: 'resultado_esperado', nombre: 'Resultado esperado', ayuda: 'Resultado que se busca.' }, { clave: 'propuesta', nombre: 'Propuesta', ayuda: 'Qué se propone hacer.' }, { clave: 'alcance', nombre: 'Alcance', ayuda: 'Qué incluye.' }, { clave: 'exclusiones', nombre: 'Exclusiones', ayuda: 'Qué no incluye.' },
    { clave: 'indicador_inicial', nombre: 'Indicador', ayuda: 'Indicador con el que se medirá.' }, { clave: 'tipo_beneficio', nombre: 'Tipo de beneficio', ayuda: 'Recurrente, Puntual o No financiero.' }, { clave: 'estimacion', nombre: 'Estimación anual (€)', ayuda: 'Importe en euros con coma decimal.' },
    { clave: 'responsable', nombre: 'Correo del responsable', ayuda: 'Debe tener cuenta en la aplicación.' }, { clave: 'patrocinador', nombre: 'Correo del patrocinador', ayuda: 'Debe tener cuenta en la aplicación.' },
    { clave: 'fecha_analisis', nombre: 'Fecha de análisis', ayuda: 'Día/mes/año.' }, { clave: 'fecha_inicio', nombre: 'Fecha de inicio', ayuda: 'Día/mes/año.' }, { clave: 'fecha_fin', nombre: 'Fecha de fin', ayuda: 'Día/mes/año.' },
    { clave: 'pais', nombre: 'País', ayuda: 'Código o nombre del catálogo.' }, { clave: 'centro', nombre: 'Centro', ayuda: 'Código o nombre del catálogo.' }, { clave: 'marca', nombre: 'Marca', ayuda: 'Código o nombre del catálogo.' }, { clave: 'canal', nombre: 'Canal', ayuda: 'Código o nombre del catálogo.' }, { clave: 'etiquetas', nombre: 'Etiquetas', ayuda: 'Separadas por comas.' },
  ] },
  hitos: { nombre: 'Hitos', columnas: [
    { clave: 'iniciativa', nombre: 'Iniciativa', obligatoria: true, ayuda: 'Identificador LAC- o referencia de la iniciativa.' }, { clave: 'referencia_externa', nombre: 'Referencia del hito', obligatoria: true, ayuda: 'Única dentro de la iniciativa. Evita duplicados.' }, { clave: 'titulo', nombre: 'Hito', obligatoria: true, ayuda: 'Nombre del hito.' },
    { clave: 'fecha_inicio', nombre: 'Fecha de inicio', ayuda: 'Día/mes/año.' }, { clave: 'fecha_comprometida', nombre: 'Fecha comprometida', ayuda: 'Día/mes/año.' }, { clave: 'fecha_prevista', nombre: 'Fecha prevista', ayuda: 'Día/mes/año.' }, { clave: 'responsable', nombre: 'Correo del responsable', ayuda: 'Debe tener cuenta en la aplicación.' },
    { clave: 'peso', nombre: 'Peso', ayuda: 'Peso relativo en el avance.' }, { clave: 'critico', nombre: 'Crítico', ayuda: 'Sí o No.' }, { clave: 'imprescindible', nombre: 'Imprescindible', ayuda: 'Sí o No. Si se deja vacío, Sí.' },
  ] },
  impactos: { nombre: 'Impactos mensuales', columnas: [
    { clave: 'iniciativa', nombre: 'Iniciativa', obligatoria: true, ayuda: 'Identificador LAC- o referencia de la iniciativa.' }, { clave: 'concepto', nombre: 'Concepto', obligatoria: true, ayuda: 'Nombre del concepto tal como aparece en la ficha.' }, { clave: 'escenario', nombre: 'Escenario', obligatoria: true, ayuda: 'Plan, Previsión o Real. El plan entra como borrador y el real como declarado.' },
    { clave: 'ejercicio', nombre: 'Ejercicio', obligatoria: true, ayuda: 'Año con cuatro cifras.' }, { clave: 'mes', nombre: 'Mes', obligatoria: true, ayuda: 'Número del 1 al 12 o nombre del mes.' }, { clave: 'importe', nombre: 'Importe (€)', obligatoria: true, ayuda: 'En euros con coma decimal. Los costes y la inversión, en positivo.' },
    { clave: 'clave_atribucion', nombre: 'Clave de atribución', ayuda: 'Identifica el beneficio económico. Impide contarlo dos veces.' }, { clave: 'centro', nombre: 'Centro', ayuda: 'Código o nombre del catálogo.' }, { clave: 'sociedad', nombre: 'Sociedad', ayuda: 'Código o nombre del catálogo.' }, { clave: 'cuenta', nombre: 'Cuenta de resultados', ayuda: 'Código o nombre del catálogo.' }, { clave: 'centro_coste', nombre: 'Centro de coste', ayuda: 'Código o nombre del catálogo.' },
    { clave: 'referencia_origen', nombre: 'Referencia de origen', ayuda: 'Obligatoria para los reales.' }, { clave: 'motivo', nombre: 'Motivo', ayuda: 'Obligatorio al cambiar una previsión o rectificar un mes cerrado.' },
  ] },
};
export interface FilaAnalizada { fila: number; estado: 'nueva' | 'cambio' | 'repetida' | 'error'; resumen: string; errores: string[] }
