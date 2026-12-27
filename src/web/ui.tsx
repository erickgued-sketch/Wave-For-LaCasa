import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { EstadoSemaforo } from '../shared/motor';
import { SEMAFOROS } from '../shared/dominio';
import { crearAlmacen, mensajeDe, type ErrorApi } from './api';
import { Icono, IconoEstado, type NombreIcono } from './iconos';

// ---------------------------------------------------------------- Botones
export function Boton({ icono, tipo = 'normal', solo, trabajando, children, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { icono?: NombreIcono; tipo?: 'normal' | 'primario' | 'plano' | 'peligro'; solo?: boolean; trabajando?: boolean }) {
  return <button type="button" {...p} disabled={p.disabled || trabajando} aria-busy={trabajando || undefined} className={`boton ${tipo} ${solo ? 'solo-icono' : ''} ${className ?? ''}`} aria-label={solo ? p['aria-label'] ?? String(children) : p['aria-label']} title={solo ? p.title ?? String(children) : p.title}>{icono && <Icono n={icono} />}{!solo && children}</button>;
}
/** Botón que muestra su propio progreso y el error si la acción falla. */
export function BotonAccion({ accion, ...p }: Parameters<typeof Boton>[0] & { accion: () => Promise<unknown> }) {
  const [t, setT] = useState(false); return <Boton {...p} trabajando={t} onClick={async () => { setT(true); try { await accion(); } catch (e) { notificar(mensajeDe(e), 'error'); } finally { setT(false); } }} />;
}

// ---------------------------------------------------------- Notificaciones
interface Nota { id: number; texto: string; tipo: 'ok' | 'error' } let n = 0; const notas = crearAlmacen<Nota[]>([]);
export function notificar(texto: string, tipo: Nota['tipo'] = 'ok') { const id = ++n; notas.poner((l) => [...l.slice(-3), { id, texto, tipo }]); setTimeout(() => notas.poner((l) => l.filter((x) => x.id !== id)), tipo === 'ok' ? 4000 : 9000); }
export const Notas = () => { const l = notas.usar(); return <div className="notas" role="status" aria-live="polite">{l.map((x) => <div key={x.id} className={`nota ${x.tipo}`}><Icono n={x.tipo === 'ok' ? 'ok' : 'cerrar'} /><span>{x.texto}</span><button type="button" aria-label="Cerrar aviso" onClick={() => notas.poner((y) => y.filter((z) => z.id !== x.id))}><Icono n="cerrar" t={12} /></button></div>)}</div>; };

// ---------------------------------------------------------------- Diálogos
export function Dialogo({ titulo, children, pie, cerrar, ancho = 560 }: { titulo: string; children: ReactNode; pie?: ReactNode; cerrar: () => void; ancho?: number }) {
  const ref = useRef<HTMLDialogElement>(null); const id = useId();
  useEffect(() => { const d = ref.current!; const antes = document.activeElement as HTMLElement | null; if (!d.open) d.showModal(); return () => { d.close(); antes?.isConnected && antes.focus({ preventScroll: true }); }; }, []);
  return <dialog ref={ref} className="dialogo" style={{ width: ancho }} aria-labelledby={id} onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); cerrar(); }} onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation(); }}>
    <header><h2 id={id}>{titulo}</h2><Boton tipo="plano" icono="cerrar" solo onClick={cerrar}>Cerrar</Boton></header><div className="cuerpo">{children}</div>{pie && <footer>{pie}</footer>}</dialog>;
}
interface Abierto { id: number; pintar: (cerrar: (v?: any) => void) => ReactNode; resolver: (v: any) => void } const abiertos = crearAlmacen<Abierto[]>([]);
export const abrirDialogo = <T,>(pintar: (cerrar: (v?: T) => void) => ReactNode) => new Promise<T | undefined>((resolver) => abiertos.poner((l) => [...l, { id: ++n, pintar, resolver }]));
export const Dialogos = () => { const l = abiertos.usar(); return <>{l.map((d) => <div key={d.id} className="contenido-dialogo">{d.pintar((v) => { abiertos.poner((x) => x.filter((y) => y.id !== d.id)); d.resolver(v); })}</div>)}</>; };

function Motivo({ titulo, texto, boton, cerrar, obligatorio = true, peligro }: { titulo: string; texto?: ReactNode; boton: string; cerrar: (v?: string) => void; obligatorio?: boolean; peligro?: boolean }) {
  const [m, setM] = useState(''); const [falta, setFalta] = useState(false); const id = useId(); const ok = () => { if (obligatorio && m.trim().length < 5) setFalta(true); else cerrar(m.trim()); };
  return <Dialogo titulo={titulo} cerrar={() => cerrar()} ancho={480} pie={<><Boton onClick={() => cerrar()}>Cancelar</Boton><Boton tipo={peligro ? 'peligro' : 'primario'} onClick={ok}>{boton}</Boton></>}>
    {texto && <div className="texto">{texto}</div>}<div className="campo"><label htmlFor={id}>Motivo{obligatorio ? '' : ' (opcional)'}</label><textarea id={id} rows={3} autoFocus value={m} aria-invalid={falta} aria-describedby={falta ? `${id}e` : undefined} onChange={(e) => { setM(e.target.value); setFalta(false); }} />{falta && <p className="error-campo" id={`${id}e`}>Explica el motivo con al menos cinco caracteres.</p>}</div></Dialogo>;
}
export const pedirMotivo = (o: { titulo: string; texto?: ReactNode; boton: string; obligatorio?: boolean; peligro?: boolean }) => abrirDialogo<string>((cerrar) => <Motivo {...o} cerrar={cerrar} />);
export const confirmar = (o: { titulo: string; texto: ReactNode; boton: string; peligro?: boolean }) => abrirDialogo<boolean>((cerrar) => <Dialogo titulo={o.titulo} ancho={460} cerrar={() => cerrar(false)} pie={<><Boton onClick={() => cerrar(false)}>Cancelar</Boton><Boton tipo={o.peligro ? 'peligro' : 'primario'} autoFocus onClick={() => cerrar(true)}>{o.boton}</Boton></>}><div className="texto">{o.texto}</div></Dialogo>);

// ---------------------------------------------------------------- Flotantes
export function Flotante({ boton, children, clase, ancho = 260, alinear = 'inicio', etiqueta }: { boton: (p: { onClick: () => void; 'aria-expanded': boolean; ref: (e: HTMLElement | null) => void }) => ReactNode; children: ReactNode | ((cerrar: () => void) => ReactNode); clase?: string; ancho?: number; alinear?: 'inicio' | 'fin'; etiqueta?: string }) {
  const [abierto, setAbierto] = useState(false); const ancla = useRef<HTMLElement | null>(null); const caja = useRef<HTMLDivElement>(null); const [pos, setPos] = useState<{ top: number; left: number; alto: number } | null>(null);
  const cerrar = useCallback(() => { setAbierto(false); ancla.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    if (!abierto || !ancla.current) return; const colocar = () => { const r = ancla.current!.getBoundingClientRect(); const w = Math.min(ancho, innerWidth - 16); const alto = caja.current?.scrollHeight ?? 200; const debajo = innerHeight - r.bottom - 12; const arriba = debajo < Math.min(alto, 220) && r.top > debajo; const maximo = Math.max(120, (arriba ? r.top : debajo + 4) - 12);
      setPos({ left: Math.max(8, Math.min(alinear === 'fin' ? r.right - w : r.left, innerWidth - w - 8)), top: arriba ? Math.max(8, r.top - Math.min(alto, maximo) - 4) : r.bottom + 4, alto: maximo }); };
    colocar(); const fuera = (e: Event) => { if (!caja.current?.contains(e.target as Node) && !ancla.current?.contains(e.target as Node)) setAbierto(false); }; addEventListener('pointerdown', fuera, true); addEventListener('resize', colocar);
    const o = new ResizeObserver(colocar); if (caja.current) o.observe(caja.current); return () => { removeEventListener('pointerdown', fuera, true); removeEventListener('resize', colocar); o.disconnect(); };
  }, [abierto, alinear, ancho]);
  useEffect(() => { if (abierto) (caja.current?.querySelector('[autofocus],input,button,a,select') as HTMLElement | null)?.focus({ preventScroll: true }); }, [abierto]);
  return <>{boton({ onClick: () => setAbierto((a) => !a), 'aria-expanded': abierto, ref: (e) => { ancla.current = e; } })}
    {abierto && <div ref={caja} role="dialog" aria-label={etiqueta} className={`flotante ${clase ?? ''}`} style={{ width: Math.min(ancho, innerWidth - 16), top: pos?.top ?? 0, left: pos?.left ?? 0, maxHeight: pos?.alto, visibility: pos ? 'visible' : 'hidden' }} onKeyDown={(e) => {
      if (e.key === 'Escape') { e.stopPropagation(); cerrar(); }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !(e.target instanceof HTMLSelectElement)) { const l = [...caja.current!.querySelectorAll<HTMLElement>('button:not(:disabled),a,input')]; const i = l.indexOf(document.activeElement as HTMLElement); e.preventDefault(); l[(i + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length]?.focus(); }
    }}>{typeof children === 'function' ? children(cerrar) : children}</div>}</>;
}
export interface OpcionMenu { texto: string; icono?: NombreIcono; accion: () => void; peligro?: boolean; desactivada?: string | null }
export function Menu({ etiqueta, opciones, icono = 'puntos', texto, tipo = 'plano', alinear = 'fin' }: { etiqueta: string; opciones: Array<OpcionMenu | null | false>; icono?: NombreIcono; texto?: string; tipo?: 'plano' | 'normal' | 'primario'; alinear?: 'inicio' | 'fin' }) {
  const l = opciones.filter(Boolean) as OpcionMenu[]; if (!l.length) return null;
  return <Flotante alinear={alinear} etiqueta={etiqueta} ancho={250} clase="menu" boton={(p) => <button type="button" {...p} className={`boton ${tipo} ${texto ? '' : 'solo-icono'}`} aria-label={texto ? undefined : etiqueta} title={etiqueta}><Icono n={icono} />{texto}{texto && <Icono n="abajo" t={12} />}</button>}>
    {(cerrar) => l.map((o) => <button key={o.texto} type="button" className={o.peligro ? 'peligro' : ''} disabled={Boolean(o.desactivada)} title={o.desactivada ?? undefined} onClick={() => { cerrar(); o.accion(); }}>{o.icono && <Icono n={o.icono} />}<span>{o.texto}{o.desactivada && <small>{o.desactivada}</small>}</span></button>)}</Flotante>;
}

// ------------------------------------------------------- Estados y mensajes
export function Semaforo({ s, nombre, texto = true }: { s: EstadoSemaforo; nombre: string; texto?: boolean }) {
  return <Flotante etiqueta={`Causa: ${nombre}`} ancho={280} boton={(p) => <button type="button" {...p} className={`semaforo s-${s.color}`} onClick={(e) => { e.stopPropagation(); p.onClick(); }} aria-label={`${nombre}: ${SEMAFOROS[s.color]}. Ver causa`} title={s.causa}><IconoEstado e={s.color} />{texto && <span>{SEMAFOROS[s.color]}</span>}</button>}><div className="causa"><strong>{nombre}</strong><p>{s.causa}</p></div></Flotante>;
}
export const Estado = ({ e, children }: { e: 'verde' | 'ambar' | 'rojo' | 'gris' | 'sin_actualizar'; children: ReactNode }) => <span className={`semaforo s-${e}`}><IconoEstado e={e} /><span>{children}</span></span>;
export const Vacio = ({ titulo, children, acciones }: { titulo: string; children?: ReactNode; acciones?: ReactNode }) => <div className="vacio"><strong>{titulo}</strong>{children && <p>{children}</p>}{acciones && <div className="acciones">{acciones}</div>}</div>;
export const Cargando = ({ texto = 'Cargando datos…' }: { texto?: string }) => <div className="cargando" role="status"><span className="giro" aria-hidden="true" />{texto}</div>;
export const Fallo = ({ e }: { e: ErrorApi }) => <div className="vacio fallo" role="alert"><strong>No se han podido cargar los datos</strong><p>{e.message}</p></div>;
/** Muestra carga, error o contenido con un único criterio. */
export function Carga<T>({ de, children }: { de: { datos: T | undefined; error: ErrorApi | undefined }; children: (d: T) => ReactNode }) { return de.datos !== undefined ? <>{children(de.datos)}</> : de.error ? <Fallo e={de.error} /> : <Cargando />; }
export function Tarjeta({ titulo, sub, acciones, children, clase, id }: { titulo: ReactNode; sub?: ReactNode; acciones?: ReactNode; children: ReactNode; clase?: string; id?: string }) { return <section className={`tarjeta ${clase ?? ''}`} id={id}><header><div><h2>{titulo}</h2>{sub && <p>{sub}</p>}</div>{acciones && <div className="acciones">{acciones}</div>}</header><div className="contenido">{children}</div></section>; }
export function Pestanas<T extends string>({ valor, opciones, cambiar, etiqueta }: { valor: T; opciones: Array<[T, string]>; cambiar: (v: T) => void; etiqueta: string }) {
  return <div className="segmentos" role="group" aria-label={etiqueta}>{opciones.map(([v, t]) => <button key={v} type="button" aria-pressed={v === valor} onClick={() => cambiar(v)}>{t}</button>)}</div>;
}
export function useAncho<T extends HTMLElement>(): [(e: T | null) => void, number] {
  const [a, setA] = useState(0); const o = useRef<ResizeObserver | null>(null);
  const ref = useCallback((e: T | null) => { o.current?.disconnect(); if (!e) return; setA(e.clientWidth); o.current = new ResizeObserver(() => setA(e.clientWidth)); o.current.observe(e); }, []); return [ref, a];
}
export function useMovil(limite = 720): boolean { const q = `(max-width: ${limite}px)`; const [m, setM] = useState(() => matchMedia(q).matches); useEffect(() => { const x = matchMedia(q); const f = () => setM(x.matches); x.addEventListener('change', f); return () => x.removeEventListener('change', f); }, [q]); return m; }
