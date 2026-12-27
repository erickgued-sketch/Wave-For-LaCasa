import { useMemo, useSyncExternalStore, type MouseEvent } from 'react';

const oyentes = new Set<() => void>(); const emitir = () => oyentes.forEach((f) => f()); addEventListener('popstate', emitir);
const direccion = () => location.pathname + location.search;
export function navegar(a: string, o: { reemplazar?: boolean; estado?: unknown } = {}) {
  if (a === direccion() && !o.estado) return;
  history[o.reemplazar ? 'replaceState' : 'pushState'](o.estado ?? (o.reemplazar ? history.state : null), '', a); emitir();
}
export function useUbicacion(): { ruta: string; q: URLSearchParams; url: string } {
  const url = useSyncExternalStore((f) => { oyentes.add(f); return () => { oyentes.delete(f); }; }, direccion);
  return useMemo(() => { const u = new URL(url, location.origin); return { ruta: u.pathname.replace(/\/+$/, '') || '/', q: u.searchParams, url }; }, [url]);
}
/** Dirección actual con parámetros añadidos, cambiados o retirados (null). */
export function con(cambios: Record<string, string | null | undefined>, ruta = location.pathname): string {
  const q = new URLSearchParams(location.search); for (const [k, v] of Object.entries(cambios)) if (v === undefined) continue; else if (v === null || v === '') q.delete(k); else q.set(k, v);
  const t = q.toString().replaceAll('%2C', ','); return ruta + (t ? `?${t}` : '');
}
export const PARAMETROS_FILTRO = ['ejercicio', 'hasta', 'programa', 'frente', 'pais', 'centro', 'marca', 'canal', 'responsable', 'etapa', 'estado', 'situacion', 'codigo', 'tipo', 'q', 'archivadas', 'mias'] as const;
/** Dirección de otra pantalla que conserva los filtros vigentes. */
export function conFiltros(ruta: string, extra: Record<string, string | null> = {}): string {
  const de = new URLSearchParams(location.search); const q = new URLSearchParams(); for (const k of PARAMETROS_FILTRO) { const v = de.get(k); if (v) q.set(k, v); }
  for (const [k, v] of Object.entries(extra)) if (v === null) q.delete(k); else q.set(k, v); const t = q.toString().replaceAll('%2C', ','); return ruta + (t ? `?${t}` : '');
}
/** Enlace real que admite abrir en otra pestaña y navega sin recargar. */
export const enlace = (href: string, o: { reemplazar?: boolean; estado?: unknown } = {}) => ({ href, onClick: (e: MouseEvent) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; e.preventDefault(); navegar(href, o); } });
export const dirFicha = (codigo: string, seccion?: string, campo?: string) => con({ ficha: codigo, seccion: seccion ?? null, campo: campo ?? null });
export const abrirFicha = (codigo: string, seccion?: string, campo?: string) => navegar(dirFicha(codigo, seccion, campo), { estado: { ficha: true } });
export const enlaceFicha = (codigo: string, seccion?: string, campo?: string) => enlace(dirFicha(codigo, seccion, campo), { estado: { ficha: true } });
