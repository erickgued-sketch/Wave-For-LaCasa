import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { aCentimos, euros, eurosEditables } from '../shared/dinero';
import { fecha } from '../shared/dominio';
import { enviar, ErrorApi, mensajeDe, type Fila } from './api';
import { useYo } from './contexto';
import { abrirDialogo, Boton, Dialogo, notificar } from './ui';

export interface CampoDef { clave: string; etiqueta: string; tipo?: 'texto' | 'titulo' | 'area' | 'numero' | 'importe' | 'fecha' | 'opcion' | 'persona' | 'si_no' | 'etiquetas' | 'correo' | 'clave'; auto?: string; opciones?: Array<[string, string]>; obligatorio?: boolean; ayuda?: ReactNode; ancho?: 1 | 2; mostrar?: (v: Fila) => boolean; vacio?: string; min?: string; roles?: string[] }
type Def = Pick<CampoDef, 'auto' | 'tipo' | 'opciones' | 'vacio' | 'min' | 'roles'>;

/** Del dato guardado al texto editable y al revés. */
export const aTexto = (d: Def, v: unknown): string => (v === null || v === undefined ? '' : d.tipo === 'importe' ? eurosEditables(v as number) : d.tipo === 'numero' ? String(v).replace('.', ',') : d.tipo === 'etiquetas' ? (v as string[]).join(', ') : d.tipo === 'si_no' ? (v ? 'si' : 'no') : String(v));
export function deTexto(d: Def, t: string): unknown {
  if (d.tipo === 'clave') return t || null; const x = t.trim(); if (d.tipo === 'etiquetas') return x ? [...new Set(x.split(',').map((e) => e.trim()).filter(Boolean))] : []; if (d.tipo === 'si_no') return x === 'si'; if (!x) return null;
  if (d.tipo === 'importe') return aCentimos(x); if (d.tipo === 'numero') { const n = Number(x.includes(',') ? x.replace(/\./g, '').replace(',', '.') : x); if (!Number.isFinite(n)) throw new Error(`«${x}» no es un número válido.`); return n; } return x;
}
export function Control({ d, valor, poner, id, desactivado, autoFocus, invalido, descrito, onBlur, onKeyDown, etiqueta }: { d: Def; valor: string; poner: (t: string) => void; id?: string; desactivado?: boolean; autoFocus?: boolean; invalido?: boolean; descrito?: string; onBlur?: () => void; onKeyDown?: (e: React.KeyboardEvent) => void; etiqueta?: string }) {
  const { personas } = useYo(); const p = { id, value: valor, disabled: desactivado, autoFocus, 'aria-invalid': invalido || undefined, 'aria-describedby': descrito, 'aria-label': etiqueta, onBlur, onKeyDown };
  if (d.tipo === 'titulo') return <textarea {...p} rows={1} onChange={(e) => poner(e.target.value.replace(/\s*\n\s*/g, ' '))} />;
  if (d.tipo === 'area') return <textarea {...p} rows={3} onChange={(e) => poner(e.target.value)} />;
  if (d.tipo === 'opcion' || d.tipo === 'persona' || d.tipo === 'si_no') {
    const l: Array<[string, string]> = d.tipo === 'persona' ? personas.filter((x) => x.id === valor || (x.estado !== 'desactivado' && (!d.roles || x.roles.some((r) => d.roles!.includes(r))))).map((x) => [x.id, x.estado === 'desactivado' ? `${x.nombre} (baja)` : x.nombre]) : d.tipo === 'si_no' ? [['si', 'Sí'], ['no', 'No']] : d.opciones ?? [];
    return <select {...p} onChange={(e) => poner(e.target.value)}>{d.tipo !== 'si_no' && <option value="">{d.vacio ?? 'Sin seleccionar'}</option>}{l.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>;
  }
  return <input {...p} type={d.tipo === 'fecha' ? 'date' : d.tipo === 'correo' ? 'email' : d.tipo === 'clave' ? 'password' : 'text'} min={d.min} inputMode={d.tipo === 'numero' || d.tipo === 'importe' ? 'decimal' : undefined} autoComplete={d.auto ?? 'off'} className={d.tipo === 'importe' || d.tipo === 'numero' ? 'cifra' : undefined} onChange={(e) => poner(e.target.value)} />;
}
export const mostrarValor = (d: Def, v: unknown, persona: (id: string) => string): string => { if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return ''; switch (d.tipo) { case 'importe': return euros(v as number, 'eur', { exacto: true }); case 'fecha': return fecha(v as string); case 'persona': return persona(v as string); case 'opcion': return d.opciones?.find(([k]) => k === v)?.[1] ?? String(v); case 'si_no': return v ? 'Sí' : 'No'; case 'etiquetas': return (v as string[]).join(', '); case 'numero': return String(v).replace('.', ','); default: return String(v); } };

// ------------------------------------------------------------- Formularios
export function Formulario({ campos, inicial = {}, enviarValores, boton = 'Guardar', cancelar, extra, pie = true, enfocar: alAbrir = false }: { campos: CampoDef[]; inicial?: Fila; enviarValores: (v: Fila) => Promise<unknown>; boton?: string; cancelar?: () => void; extra?: (v: Fila) => ReactNode; pie?: boolean; enfocar?: boolean }) {
  const base = useId(); const [t, setT] = useState<Record<string, string>>(() => Object.fromEntries(campos.map((c) => [c.clave, aTexto(c, inicial[c.clave] ?? (c.tipo === 'si_no' ? false : null))]))); const [errores, setErrores] = useState<Record<string, string>>({}); const [general, setGeneral] = useState(''); const [trabajando, setTrabajando] = useState(false); const forma = useRef<HTMLFormElement>(null);
  const visibles = campos.filter((c) => !c.mostrar || c.mostrar(t)); const enfocar = (e: Record<string, string>) => { const k = visibles.find((c) => e[c.clave]); if (k) requestAnimationFrame(() => forma.current?.querySelector<HTMLElement>(`[id="${base}${k.clave}"]`)?.focus()); };
  const guardar = async () => {
    const v: Fila = {}; const e: Record<string, string> = {};
    for (const c of visibles) { try { v[c.clave] = deTexto(c, t[c.clave] ?? ''); if (c.obligatorio && (v[c.clave] === null || v[c.clave] === '')) e[c.clave] = 'Este dato es obligatorio.'; } catch (x) { e[c.clave] = (x as Error).message; } }
    setErrores(e); setGeneral(''); if (Object.keys(e).length) { enfocar(e); return; }
    setTrabajando(true); try { await enviarValores(v); } catch (x) { const c = x instanceof ErrorApi ? x.campos : {}; setErrores(c); enfocar(c); if (!visibles.some((y) => c[y.clave])) setGeneral(mensajeDe(x)); } finally { setTrabajando(false); }
  };
  return <form ref={forma} noValidate onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
    <div className="campos">{visibles.map((c, i) => <div key={c.clave} className={`campo ${c.ancho === 1 || (c.ancho === undefined && c.tipo && c.tipo !== 'area' && c.tipo !== 'texto') ? '' : 'doble'}`}><label htmlFor={base + c.clave}>{c.etiqueta}{c.obligatorio && <span className="obligatorio" title="Obligatorio"> *</span>}</label>
      <Control d={c} id={base + c.clave} valor={t[c.clave] ?? ''} poner={(x) => { setT((y) => ({ ...y, [c.clave]: x })); if (errores[c.clave]) setErrores(({ [c.clave]: _, ...r }) => r); }} autoFocus={alAbrir && i === 0} invalido={Boolean(errores[c.clave])} descrito={errores[c.clave] || c.ayuda ? `${base}${c.clave}a` : undefined} />
      {(errores[c.clave] || c.ayuda) && <p id={`${base}${c.clave}a`} className={errores[c.clave] ? 'error-campo' : 'ayuda-campo'}>{errores[c.clave] ?? c.ayuda}</p>}</div>)}</div>
    {extra?.(t)}{general && <p className="error-general" role="alert">{general}</p>}
    {pie && <div className="pie-formulario">{cancelar && <Boton onClick={cancelar}>Cancelar</Boton>}<Boton tipo="primario" type="submit" trabajando={trabajando}>{trabajando ? 'Guardando…' : boton}</Boton></div>}</form>;
}
export const abrirFormulario = <T,>(titulo: string, campos: CampoDef[], guardar: (v: Fila) => Promise<T>, o: { inicial?: Fila; boton?: string; ancho?: number; intro?: ReactNode; extra?: (v: Fila) => ReactNode } = {}) =>
  abrirDialogo<T>((cerrar) => <Dialogo titulo={titulo} cerrar={() => cerrar()} ancho={o.ancho ?? 620}>{o.intro && <div className="texto">{o.intro}</div>}<Formulario enfocar campos={campos} inicial={o.inicial} boton={o.boton} extra={o.extra} cancelar={() => cerrar()} enviarValores={async (v) => cerrar(await guardar(v))} /></Dialogo>);

// ------------------------------------------- Guardado con control de versión
export type Etiquetas = Record<string, CampoDef>;
function Conflicto({ mios, actual, campos, cerrar }: { mios: Fila; actual: Fila; campos: Etiquetas; cerrar: (v?: 'mio' | 'suyo') => void }) {
  const { persona } = useYo(); const v = (k: string, x: unknown) => mostrarValor(campos[k] ?? {}, x, persona) || 'Vacío';
  return <Dialogo titulo="Otra persona ha guardado cambios" cerrar={() => cerrar()} ancho={680} pie={<><Boton onClick={() => cerrar('suyo')}>Conservar lo guardado</Boton><Boton tipo="primario" onClick={() => cerrar('mio')}>Guardar mi versión</Boton></>}>
    <p className="texto">Mientras editabas, este registro ha cambiado. Compara los dos valores y elige cuál debe quedar. Ambos permanecen en el historial.</p>
    <table className="tabla"><thead><tr><th>Dato</th><th>Guardado ahora</th><th>Tu cambio</th></tr></thead><tbody>{Object.keys(mios).map((k) => <tr key={k}><th scope="row">{campos[k]?.etiqueta ?? k}</th><td>{v(k, actual[k])}</td><td><strong>{v(k, mios[k])}</strong></td></tr>)}</tbody></table></Dialogo>;
}
export const resolverConflicto = (mios: Fila, actual: Fila, campos: Etiquetas) => abrirDialogo<'mio' | 'suyo'>((cerrar) => <Conflicto mios={mios} actual={actual} campos={campos} cerrar={cerrar} />);
export class Descartado extends Error {}
/** Guarda cambios y, si otra persona se adelantó, ofrece revisar la diferencia. */
export async function guardarVersion(url: string, version: number, cambios: Fila, campos: Etiquetas, o: { descripcion: string; motivo?: string; extra?: Fila }): Promise<any> {
  for (let v = version; ;) {
    try { return await enviar('PATCH', url, { version: v, cambios, ...(o.motivo ? { motivo: o.motivo } : {}), ...o.extra }, { descripcion: o.descripcion }); }
    catch (e) { if (!(e instanceof ErrorApi) || e.codigo !== 'conflicto' || !e.datos?.actual) throw e; if ((await resolverConflicto(cambios, e.datos.actual, campos)) !== 'mio') throw new Descartado(); v = e.datos.actual.version; }
  }
}

/** Campo que se guarda al salir. Muestra «Guardado» solo con la confirmación del servidor. */
export function EditorCampo({ d, valor, guardar, soloLectura, compacto }: { d: CampoDef; valor: unknown; guardar: (cambios: Fila, base: unknown) => Promise<unknown>; soloLectura?: boolean; compacto?: boolean }) {
  const id = useId(); const { persona } = useYo(); const servidor = aTexto(d, valor); const [borrador, setBorrador] = useState<string | null>(null); const [estado, setEstado] = useState<'' | 'guardando' | 'guardado' | 'error'>(''); const [error, setError] = useState(''); const base = useRef<unknown>(valor); const area = useRef<HTMLDivElement>(null);
  const ajustar = () => { const t = area.current?.querySelector('textarea'); if (t) { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; } }; useEffect(ajustar, [servidor, borrador]);
  useEffect(() => { if (estado !== 'guardado') return; const t = setTimeout(() => setEstado(''), 2500); return () => clearTimeout(t); }, [estado]);
  const enviarCambio = async (t: string) => {
    if (t === aTexto(d, base.current) || estado === 'guardando') { if (t === servidor) setBorrador(null); return; }
    let v: unknown; try { v = deTexto(d, t); if (d.obligatorio && (v === null || v === '')) throw new Error('Este dato es obligatorio.'); } catch (e) { setError((e as Error).message); setEstado('error'); return; }
    setEstado('guardando'); setError('');
    try { await guardar({ [d.clave]: v }, base.current); base.current = v; setEstado('guardado'); setBorrador(null); }
    catch (e) { if (e instanceof Descartado) { setBorrador(null); setEstado(''); return; } setError(e instanceof ErrorApi ? e.campos[d.clave] ?? e.message : mensajeDe(e)); setEstado('error'); }
  };
  const directo = d.tipo === 'opcion' || d.tipo === 'persona' || d.tipo === 'si_no';
  if (soloLectura) return <div className={`campo lectura ${compacto ? 'compacto' : ''}`} data-campo={d.clave} tabIndex={-1}><span className="etiqueta">{d.etiqueta}</span><div className="valor">{mostrarValor(d, valor, persona) || <span className="sin-dato">Sin dato</span>}</div></div>;
  return <div ref={area} className={`campo ${compacto ? 'compacto' : ''}`} data-campo={d.clave} onFocus={() => { if (borrador === null) base.current = valor; }}><label htmlFor={id}>{d.etiqueta}{estado && <span className={`estado-guardado ${estado}`} role="status">{estado === 'guardando' ? 'Guardando…' : estado === 'guardado' ? 'Guardado' : 'Sin guardar'}</span>}</label>
    <Control d={d} id={id} valor={borrador ?? servidor} poner={(t) => { setBorrador(t); if (directo) void enviarCambio(t); }} invalido={estado === 'error'} descrito={error || d.ayuda ? `${id}a` : undefined} onBlur={() => { if (borrador !== null && !directo) void enviarCambio(borrador); }} onKeyDown={(e) => { if (e.key === 'Enter' && d.tipo !== 'area') { e.preventDefault(); (e.target as HTMLElement).blur(); } if (e.key === 'Escape' && borrador !== null) { e.stopPropagation(); setBorrador(null); setEstado(''); setError(''); } }} />
    {(error || d.ayuda) && <p id={`${id}a`} className={error ? 'error-campo' : 'ayuda-campo'}>{error || d.ayuda}</p>}</div>;
}
export async function intentar(f: () => Promise<unknown>, ok?: string): Promise<boolean> { try { await f(); if (ok) notificar(ok); return true; } catch (e) { if (!(e instanceof Descartado)) notificar(mensajeDe(e), 'error'); return false; } }
