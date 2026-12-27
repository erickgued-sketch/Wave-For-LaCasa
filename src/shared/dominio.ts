// Vocabulario común de la aplicación. Una sola definición para servidor e interfaz.
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'] as const;
export const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const;

export type Rol = 'administrador' | 'direccion' | 'transformacion' | 'finanzas' | 'lider_frente' | 'responsable' | 'consulta';
export const ROLES: Record<Rol, { nombre: string; descripcion: string }> = {
  administrador: { nombre: 'Administración', descripcion: 'Usuarios, catálogos y configuración. No incluye acceso a la cartera ni facultades financieras.' },
  direccion: { nombre: 'Dirección', descripcion: 'Consulta de resultados, decisiones y reuniones de su ámbito.' },
  transformacion: { nombre: 'Transformación', descripcion: 'Gestión de la cartera, objetivos, reuniones y aprobaciones de Transformación.' },
  finanzas: { nombre: 'Finanzas', descripcion: 'Revisión de casos, validación de reales, repartos y cierres.' },
  lider_frente: { nombre: 'Líder de frente', descripcion: 'Gestión y aprobación de las iniciativas de su frente.' },
  responsable: { nombre: 'Responsable de iniciativa', descripcion: 'Alta de ideas y gestión de las iniciativas que tiene asignadas.' },
  consulta: { nombre: 'Consulta', descripcion: 'Lectura del ámbito asignado.' },
};
/** Roles que obligan a usar segundo factor. */
export const ROLES_CON_SEGUNDO_FACTOR: Rol[] = ['administrador', 'finanzas'];

export const ETAPAS = ['Idea', 'Identificada', 'Validada', 'Planificada', 'Implantada', 'Beneficio confirmado'] as const;
export type Etapa = 0 | 1 | 2 | 3 | 4 | 5;
export type Situacion = 'activa' | 'pausada' | 'cancelada';
export const SITUACIONES: Record<Situacion, string> = { activa: 'Activa', pausada: 'Pausada', cancelada: 'Cancelada' };
export type TipoBeneficio = 'recurrente' | 'puntual' | 'no_financiero';
export const TIPOS_BENEFICIO: Record<TipoBeneficio, string> = { recurrente: 'Recurrente', puntual: 'Puntual', no_financiero: 'No financiero' };

export type Concepto = 'ventas_netas' | 'margen_incremental' | 'ahorro_operativo' | 'coste_operativo' | 'efecto_puntual' | 'coste_implantacion' | 'inversion' | 'capital_circulante' | 'caja';
export interface DefConcepto {
  nombre: string;
  /** Signo con el que un importe positivo entra en el EBITDA o en la caja. */
  signo: 1 | -1;
  destino: 'ebitda' | 'ebitda_si_clasifica' | 'caja' | 'informativo';
  recurrente: boolean;
  ayuda: string;
}
export const CONCEPTOS: Record<Concepto, DefConcepto> = {
  margen_incremental: { nombre: 'Margen incremental', signo: 1, destino: 'ebitda', recurrente: true, ayuda: 'Suma al EBITDA.' },
  ahorro_operativo: { nombre: 'Ahorro operativo', signo: 1, destino: 'ebitda', recurrente: true, ayuda: 'Suma al EBITDA.' },
  coste_operativo: { nombre: 'Coste operativo adicional', signo: -1, destino: 'ebitda', recurrente: true, ayuda: 'Se escribe en positivo y resta del EBITDA.' },
  efecto_puntual: { nombre: 'Efecto puntual', signo: 1, destino: 'ebitda_si_clasifica', recurrente: false, ayuda: 'Entra en el EBITDA solo si Finanzas lo clasifica.' },
  coste_implantacion: { nombre: 'Coste de implantación', signo: -1, destino: 'ebitda_si_clasifica', recurrente: false, ayuda: 'Se escribe en positivo. Resta del EBITDA solo si Finanzas lo clasifica.' },
  ventas_netas: { nombre: 'Ventas netas', signo: 1, destino: 'informativo', recurrente: true, ayuda: 'Informativo. No se suma al margen ni al EBITDA.' },
  inversion: { nombre: 'Inversión', signo: -1, destino: 'caja', recurrente: false, ayuda: 'Se escribe en positivo. Solo afecta a caja.' },
  capital_circulante: { nombre: 'Capital circulante', signo: 1, destino: 'caja', recurrente: false, ayuda: 'Liberación de caja, por ejemplo por inventario. No suma al EBITDA.' },
  caja: { nombre: 'Otros efectos en caja', signo: 1, destino: 'caja', recurrente: false, ayuda: 'Solo afecta a caja.' },
};
export const entraEnEbitda = (c: Concepto, enEbitda: boolean | null) =>
  CONCEPTOS[c].destino === 'ebitda' || (CONCEPTOS[c].destino === 'ebitda_si_clasifica' && enEbitda === true);

export type Escenario = 'plan' | 'prevision' | 'real';
export type Semaforo = 'verde' | 'ambar' | 'rojo' | 'gris';
export const SEMAFOROS: Record<Semaforo, string> = { verde: 'En plan', ambar: 'Con atención', rojo: 'Crítico', gris: 'Sin datos' };

export const TIPOS_CATALOGO = {
  sociedad: 'Sociedades', cuenta: 'Cuentas de resultados', centro: 'Centros', centro_coste: 'Centros de coste', marca: 'Marcas', canal: 'Canales', pais: 'Países',
} as const;
export type TipoCatalogo = keyof typeof TIPOS_CATALOGO;

export const TIPOS_INDICADOR = {
  distribucion_numerica: { nombre: 'Distribución numérica', unidad: '%', sentido: 'subir' },
  margen_kilo: { nombre: 'Margen por kilo', unidad: '€/kg', sentido: 'subir' },
  merma: { nombre: 'Merma', unidad: '%', sentido: 'bajar' },
  oee: { nombre: 'Eficacia global de equipos (OEE)', unidad: '%', sentido: 'subir' },
  otif: { nombre: 'Entregas completas a tiempo (OTIF)', unidad: '%', sentido: 'subir' },
  dias_inventario: { nombre: 'Días de inventario', unidad: 'días', sentido: 'bajar' },
  otro: { nombre: 'Otro indicador', unidad: '', sentido: 'subir' },
} as const;
export type TipoIndicador = keyof typeof TIPOS_INDICADOR;

export const TIPOS_EVIDENCIA = {
  caso: 'Caso de negocio', hito: 'Hito', real: 'Resultado real', continuidad: 'Continuidad del beneficio', comprobante: 'Comprobante único', indicador: 'Indicador', otro: 'Otro',
} as const;
export type TipoEvidencia = keyof typeof TIPOS_EVIDENCIA;

/** Propuestas de estructura. No se cargan: el administrador elige y confirma. */
export const FRENTES_PROPUESTOS = ['Crecimiento comercial', 'Internacional', 'Rentabilidad', 'Operaciones', 'Cadena de suministro', 'Estrategia de marca'] as const;

export const SECCIONES = {
  resumen: 'Resumen', requisitos: 'Requisitos de etapa', semanal: 'Estado semanal', cronograma: 'Cronograma', impactos: 'Impactos', caso: 'Caso de negocio',
  hitos: 'Hitos', indicadores: 'Indicadores', riesgos: 'Riesgos y decisiones', evidencias: 'Evidencias', historial: 'Historial',
} as const;
export type Seccion = keyof typeof SECCIONES;

// ------------------------------------------------------------------ Fechas
/** Fecha local de Madrid en formato AAAA-MM-DD. */
export function fechaMadrid(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
const utc = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`);
export function sumarDias(iso: string, dias: number): string {
  const d = utc(iso); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10);
}
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((utc(hasta).getTime() - utc(desde).getTime()) / 86_400_000);
}
/** Lunes de la semana de una fecha. */
export function lunesDe(iso: string): string {
  return sumarDias(iso, -((utc(iso).getUTCDay() + 6) % 7));
}
export function fecha(iso: string | null | undefined): string {
  if (!iso) return 'Sin fecha';
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}
export function fechaHora(iso: string | Date | null | undefined): string {
  if (!iso) return 'Sin fecha';
  return new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)).replace(',', '');
}

export const NOMBRE_OPERACION: Record<string, string> = {
  corte_semanal: 'Corte semanal', recordatorios: 'Recordatorios diarios', limpieza: 'Limpieza de sesiones y archivos', vigilancia_copias: 'Vigilancia de las copias', errores: 'Errores del servicio',
  copia_base: 'Copia de la base de datos', copia_evidencias: 'Copia de las evidencias', restauracion: 'Ensayo de restauración', despliegue: 'Despliegue', reversion: 'Reversión de versión',
};
