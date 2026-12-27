const TRAZOS = {
  buscar: 'M11 11l3.5 3.5M12.5 7a5.5 5.5 0 11-11 0 5.5 5.5 0 0111 0z', mas: 'M8 3v10M3 8h10', cerrar: 'M4 4l8 8M12 4l-8 8', abajo: 'M4 6l4 4 4-4', arriba: 'M4 10l4-4 4 4', derecha: 'M6 4l4 4-4 4', izquierda: 'M10 4L6 8l4 4', aviso: 'M8 2a4 4 0 00-4 4v3l-1.5 2.5h11L12 9V6a4 4 0 00-4-4zM6.5 13.5a1.5 1.5 0 003 0',
  perfil: 'M8 8a3 3 0 100-6 3 3 0 000 6zM2.5 14a5.5 5.5 0 0111 0', editar: 'M10.5 2.5l3 3L6 13l-3.5.5L3 10z', filtro: 'M2 3h12L9.5 8.5V13l-3 1V8.5z', ajustes: 'M2 4h7M12 4h2M2 8h2M7 8h7M2 12h6M11 12h3M10.5 2.5v3M5.5 6.5v3M9.5 10.5v3', guardar: 'M4 2h8v12l-4-3-4 3z', descargar: 'M8 2v8M4.5 7L8 10.5 11.5 7M2.5 13.5h11', subir: 'M8 10.5V2.5M4.5 6L8 2.5 11.5 6M2.5 13.5h11',
  imprimir: 'M4 6V2h8v4M4 11H2.5V6h11v5H12M4 9h8v5H4z', copiar: 'M5 5h8v9H5zM3 11V2h8', archivar: 'M2 3h12v3H2zM3 6v7h10V6M6.5 9h3', restaurar: 'M3 8a5 5 0 105-5H4M6 1L4 3l2 2', ok: 'M3 8.5L6.5 12 13 4.5', enlace: 'M7 9a2.5 2.5 0 003.5 0l2-2A2.5 2.5 0 009 3.5l-1 1M9 7a2.5 2.5 0 00-3.5 0l-2 2A2.5 2.5 0 007 12.5l1-1', reloj: 'M8 14A6 6 0 108 2a6 6 0 000 12zM8 5v3.5l2 1.5', tabla: 'M2 3h12v10H2zM2 6.5h12M6.5 6.5V13', grafico: 'M3 13V7M7 13V3M11 13V9M2 13.5h12',
  candado: 'M4 7h8v7H4zM5.5 7V5a2.5 2.5 0 015 0v2', ayuda: 'M8 14A6 6 0 108 2a6 6 0 000 12zM6.2 6.3A1.8 1.8 0 118 8.2V9M8 11.2v.1', inicio: 'M2.5 7.5L8 3l5.5 4.5V13.5h-11z', panel: 'M2 2.5h5v5H2zM9 2.5h5v3H9zM9 7.5h5v6H9zM2 9.5h5v4H2z', libro: 'M3 2.5h10v11H3zM5.5 5.5h5M5.5 8h5M5.5 10.5h3', reunion: 'M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3', mover: 'M8 2v12M5 5l3-3 3 3M5 11l3 3 3-3', pantalla: 'M2 3h12v8H2zM6 14h4M8 11v3', puntos: 'M3.5 8h.01M8 8h.01M12.5 8h.01', fijar: 'M6 2h4l-.5 4L12 8.5H4L6.5 6zM8 8.5V14', candadoAbierto: 'M4 7h8v7H4zM5.5 7V5a2.5 2.5 0 014.8-1',
} as const;
export type NombreIcono = keyof typeof TRAZOS;
export const Icono = ({ n, t = 16 }: { n: NombreIcono; t?: number }) => <svg className="icono" width={t} height={t} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={n === 'puntos' ? 2.4 : 1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={TRAZOS[n]} /></svg>;
/** Cada estado tiene forma propia para no depender del color. */
export function IconoEstado({ e }: { e: 'verde' | 'ambar' | 'rojo' | 'gris' | 'sin_actualizar' }) {
  const c = `icono estado-${e}`;
  if (e === 'verde') return <svg className={c} width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="6.5" /><path d="M4 7.2l2.1 2.1L10 5.2" /></svg>;
  if (e === 'ambar') return <svg className={c} width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path className="f" d="M7 .8L13.6 13H.4z" /><path d="M7 5v4M7 10.9v.1" /></svg>;
  if (e === 'rojo') return <svg className={c} width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path className="f" d="M4.2.5h5.6l3.7 3.7v5.6l-3.7 3.7H4.2L.5 9.800V4.200z" /><path d="M4.800 4.800l4.400 4.400M9.200 4.800L4.800 9.200" /></svg>;
  return <svg className={c} width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="6" /><path d="M4.500 7h5" /></svg>;
}
