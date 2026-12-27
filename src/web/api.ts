// Comunicación con el servidor. Un guardado solo se da por bueno cuando el servidor lo confirma.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

export type Fila = Record<string, any>;
export function crearAlmacen<T>(inicial: T) {
  let valor = inicial; const oyentes = new Set<() => void>(); const suscribir = (f: () => void) => { oyentes.add(f); return () => { oyentes.delete(f); }; };
  return { leer: () => valor, poner(v: T | ((x: T) => T)) { valor = typeof v === 'function' ? (v as (x: T) => T)(valor) : v; oyentes.forEach((f) => f()); }, usar: () => useSyncExternalStore(suscribir, () => valor) };
}
export class ErrorApi extends Error {
  constructor(public estado: number, mensaje: string, public codigo?: string, public datos?: any) { super(mensaje); }
  get campos(): Record<string, string> { return Object.fromEntries(((this.datos?.campos ?? []) as Array<{ campo: string; mensaje: string }>).map((c) => [c.campo.replace(/^cambios\./, ''), c.mensaje])); }
}
export const mensajeDe = (e: unknown) => (e instanceof ErrorApi ? e.message : 'Se ha producido un error inesperado. Recarga la página y vuelve a intentarlo.');

export const sesionPerdida = crearAlmacen(0);
export interface Pendiente { id: string; descripcion: string }
export const pendientes = crearAlmacen<Pendiente[]>([]);
export const reintentos = crearAlmacen(0);

/** Sin actividad de la persona, las consultas automáticas no cuentan como uso de la sesión. */
let actividad = Date.now(); for (const e of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(e, () => { actividad = Date.now(); }, { passive: true, capture: true });
const cabeceras = (): Record<string, string> => ({ accept: 'application/json', ...(Date.now() - actividad > 300_000 ? { 'x-lacasa-automatica': '1' } : {}) });
async function interpretar(r: Response): Promise<any> {
  const tipo = r.headers.get('content-type') ?? ''; const datos = tipo.includes('json') ? await r.json() : await r.text();
  if (r.ok) return datos;
  if (r.status === 401 && datos?.codigo === 'sesion' || datos?.codigo === 'segundo_factor') sesionPerdida.poner((n) => n + 1);
  throw new ErrorApi(r.status, datos?.error ?? 'No se ha podido completar la operación.', datos?.codigo, datos?.datos);
}
const sinServicio = (r: Response) => r.status >= 502 && r.status <= 504;
/** Espera a recuperar la conexión, al siguiente intento programado o a que la persona pida reintentar. */
const esperar = (intento: number) => new Promise<void>((resolver) => {
  const antes = reintentos.leer(); let reloj = 0; const fin = () => { clearInterval(sondeo); clearTimeout(reloj); removeEventListener('online', fin); resolver(); };
  const sondeo = setInterval(() => { if (reintentos.leer() !== antes) fin(); }, 250); reloj = window.setTimeout(fin, Math.min(15_000, 1500 * 2 ** intento)); addEventListener('online', fin);
});

export async function enviar<T = any>(metodo: 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, cuerpo?: unknown, o: { descripcion?: string; sinReintento?: boolean } = {}): Promise<T> {
  // La misma clave acompaña a todos los reintentos: el servidor nunca aplica dos veces el mismo cambio.
  const clave = crypto.randomUUID(); const quitar = () => { if (pendientes.leer().some((p) => p.id === clave)) pendientes.poner((l) => l.filter((p) => p.id !== clave)); };
  for (let intento = 0; ; intento++) {
    let r: Response;
    try {
      r = await fetch(`/api${url}`, { method: metodo, credentials: 'same-origin', headers: { 'x-lacasa': '1', 'idempotency-key': clave, ...(cuerpo === undefined ? {} : { 'content-type': 'application/json' }) }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
      if (sinServicio(r)) throw new TypeError('sin servicio');
    } catch {
      if (o.sinReintento) throw new ErrorApi(0, 'No hay conexión con el servidor. Comprueba tu red y vuelve a intentarlo.', 'conexion');
      if (!pendientes.leer().some((p) => p.id === clave)) pendientes.poner((l) => [...l, { id: clave, descripcion: o.descripcion ?? 'Un cambio' }]);
      await esperar(intento); continue;
    }
    quitar(); return interpretar(r);
  }
}
export async function leer<T = any>(url: string): Promise<T> {
  let r: Response;
  try { r = await fetch(`/api${url}`, { credentials: 'same-origin', headers: cabeceras() }); } catch { throw new ErrorApi(0, 'No hay conexión con el servidor.', 'conexion'); }
  if (sinServicio(r)) throw new ErrorApi(0, 'El servicio no responde en este momento.', 'conexion');
  return interpretar(r);
}
export async function subirArchivo(url: string, archivo: File, campos: Record<string, string>): Promise<any> {
  const f = new FormData(); for (const [k, v] of Object.entries(campos)) if (v) f.append(k, v); f.append('archivo', archivo, archivo.name);
  let r: Response; try { r = await fetch(`/api${url}`, { method: 'POST', credentials: 'same-origin', headers: { 'x-lacasa': '1' }, body: f }); } catch { throw new ErrorApi(0, 'Se ha perdido la conexión. El archivo no se ha guardado.', 'conexion'); }
  return interpretar(r);
}

// ------------------------------------------------------- Lectura con caché
interface Entrada { marca: number; datos?: unknown; error?: ErrorApi; promesa?: Promise<void> }
const cache = new Map<string, Entrada>(); const marca = crearAlmacen(1); const enUso = new Map<string, number>();
/** Vuelve a pedir lo que hay en pantalla y olvida el resto. */
export function refrescar() { for (const k of cache.keys()) if (!enUso.get(k)) cache.delete(k); marca.poner((n) => n + 1); }
function pedir(url: string, m: number): Promise<void> {
  const e = cache.get(url) ?? { marca: 0 }; cache.set(url, e); if (e.marca === m && e.promesa) return e.promesa;
  e.marca = m; e.promesa = leer(url).then((d) => { if (e.marca === m) { e.datos = d; e.error = undefined; } }, (x) => { if (e.marca === m) e.error = x instanceof ErrorApi ? x : new ErrorApi(0, mensajeDe(x)); }); return e.promesa;
}
export function useDatos<T = any>(url: string | null, o: { mantener?: boolean } = {}): { datos: T | undefined; error: ErrorApi | undefined; cargando: boolean } {
  const m = marca.usar(); const [, repintar] = useState(0); const anterior = useRef<T | undefined>(undefined);
  useEffect(() => { if (!url) return; enUso.set(url, (enUso.get(url) ?? 0) + 1); return () => { enUso.set(url, (enUso.get(url) ?? 1) - 1); }; }, [url]);
  useEffect(() => { if (!url) return; let vivo = true; void pedir(url, m).then(() => { if (vivo) repintar((n) => n + 1); }); return () => { vivo = false; }; }, [url, m]);
  const e = url ? cache.get(url) : undefined; if (e?.datos !== undefined) anterior.current = e.datos as T;
  return { datos: (e?.datos ?? (o.mantener ? anterior.current : undefined)) as T | undefined, error: e?.datos === undefined || e.error?.estado !== 0 ? e?.error : undefined, cargando: Boolean(url) && e?.datos === undefined && !e?.error };
}
/** Los cambios de otras personas aparecen al volver a la ventana y cada minuto. */
export function vigilarCambios() {
  // Cada pocos segundos se pregunta si algo ha cambiado; solo entonces se vuelve a pedir lo que hay en pantalla.
  let conocida: string | null = null; let ultima = Date.now(); let ocupada = false; const todo = () => { ultima = Date.now(); refrescar(); };
  const mirar = async () => {
    if (ocupada || document.visibilityState !== 'visible') return; ocupada = true;
    try { const { marca: m } = await leer<{ marca: string }>('/cambios'); if (conocida !== null && m !== conocida || Date.now() - ultima > 60_000) todo(); conocida = m; } catch { /* La propia pantalla ya muestra los fallos de conexión. */ } finally { ocupada = false; }
  };
  const quiza = () => void mirar(); addEventListener('focus', quiza); document.addEventListener('visibilitychange', quiza); const t = setInterval(quiza, 5000); void mirar();
  const salir = (e: BeforeUnloadEvent) => { if (pendientes.leer().length) e.preventDefault(); }; addEventListener('beforeunload', salir);
  return () => { removeEventListener('focus', quiza); document.removeEventListener('visibilitychange', quiza); clearInterval(t); removeEventListener('beforeunload', salir); };
}
