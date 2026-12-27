import { useState } from 'react';
import { fecha } from '../../shared/dominio';
import { creaCiclo, efectoRetraso, type Efecto } from '../../shared/hitos';
import { enviar, refrescar, type Fila } from '../api';
import { abrirFormulario, guardarVersion, intentar, type CampoDef } from '../formulario';
import { abrirDialogo, Boton, Dialogo, notificar, pedirMotivo } from '../ui';
import { cambiosDe, etiquetas } from './decisiones';

export const CAMPOS_HITO: CampoDef[] = [
  { clave: 'titulo', etiqueta: 'Hito', obligatorio: true }, { clave: 'responsable_id', etiqueta: 'Responsable', tipo: 'persona', ancho: 1 }, { clave: 'avance', etiqueta: 'Avance (%)', tipo: 'numero', ancho: 1 },
  { clave: 'fecha_inicio', etiqueta: 'Fecha inicial', tipo: 'fecha', ancho: 1 }, { clave: 'fecha_comprometida', etiqueta: 'Fecha comprometida', tipo: 'fecha', ancho: 1 }, { clave: 'fecha_prevista', etiqueta: 'Fecha prevista', tipo: 'fecha', ancho: 1, ayuda: 'Cámbiala si se retrasa o adelanta. La comprometida se conserva.' }, { clave: 'fecha_real', etiqueta: 'Fecha real', tipo: 'fecha', ancho: 1, ayuda: 'Al indicarla, el hito queda concluido.' },
  { clave: 'peso', etiqueta: 'Peso', tipo: 'numero', ancho: 1, ayuda: 'Pondera el avance de la iniciativa.' }, { clave: 'critico', etiqueta: 'Crítico', tipo: 'si_no', ancho: 1 }, { clave: 'imprescindible', etiqueta: 'Imprescindible para L4', tipo: 'si_no', ancho: 1 },
];
const aFechas = (h: Fila) => ({ id: h.id, fechaInicio: h.fecha_inicio, fechaComprometida: h.fecha_comprometida, fechaPrevista: h.fecha_prevista, fechaReal: h.fecha_real });
const depsDe = (l: Fila[]) => l.flatMap((h) => (h.predecesoras as string[]).map((p) => ({ hitoId: h.id as string, predecesoraId: p })));
export const estadoHito = (h: Fila, hoy: string): { e: 'verde' | 'ambar' | 'rojo' | 'gris'; t: string } => { const f = h.fecha_prevista ?? h.fecha_comprometida; if (h.fecha_real) return { e: 'verde', t: 'Concluido' }; if (!f) return { e: 'gris', t: 'Sin fecha' }; if (f < hoy) return { e: h.critico ? 'rojo' : 'ambar', t: 'Vencido' }; if (h.fecha_comprometida && f > h.fecha_comprometida) return { e: 'ambar', t: 'Retraso previsto' }; return { e: 'verde', t: h.avance > 0 ? 'En curso' : 'Pendiente' }; };

const Efectos = ({ l, hitos, id, cerrar }: { l: Efecto[]; hitos: Fila[]; id: string; cerrar: (v?: 'uno' | 'todos') => void }) => <Dialogo titulo="Efecto del cambio de fecha" ancho={620} cerrar={() => cerrar()} pie={<><Boton onClick={() => cerrar()}>Cancelar</Boton><Boton onClick={() => cerrar('uno')}>Mover solo este hito</Boton><Boton tipo="primario" onClick={() => cerrar('todos')}>Reprogramar los {l.length} hitos</Boton></>}>
  <p className="texto">Hay hitos que dependen de este. Para mantener el orden tendrían que moverse así:</p><table className="tabla"><thead><tr><th>Hito</th><th>Fecha actual</th><th>Fecha nueva</th><th className="d">Días</th></tr></thead><tbody>{l.map((e) => <tr key={e.id}><th scope="row">{hitos.find((h) => h.id === e.id)?.titulo}{e.id === id ? ' (este hito)' : ''}</th><td>{fecha(e.antes)}</td><td>{fecha(e.despues)}</td><td className="d">{e.dias > 0 ? '+' : ''}{e.dias}</td></tr>)}</tbody></table></Dialogo>;
/** Mueve la fecha prevista y, si afecta a otros hitos, enseña antes el efecto. */
export async function moverHito(iniciativa: string, hitos: Fila[], h: Fila, nueva: string): Promise<boolean> {
  const l = efectoRetraso(hitos.map(aFechas), depsDe(hitos), h.id, nueva); let todos = false;
  if (l.some((e) => e.id !== h.id)) { const r = await abrirDialogo<'uno' | 'todos'>((c) => <Efectos l={l} hitos={hitos} id={h.id} cerrar={c} />); if (!r) return false; todos = r === 'todos'; }
  const motivo = await pedirMotivo({ titulo: 'Cambiar fecha prevista', texto: <>«{h.titulo}» pasa del {fecha(h.fecha_prevista ?? h.fecha_comprometida)} al <strong>{fecha(nueva)}</strong>.</>, boton: 'Guardar fecha' }); if (!motivo) return false;
  const lista = (todos ? l : [{ id: h.id, despues: nueva }]).map((e) => ({ id: e.id, version: hitos.find((x) => x.id === e.id)!.version, fecha_prevista: e.despues })); return intentar(async () => { await enviar('POST', `/iniciativas/${iniciativa}/reprogramar`, { motivo, hitos: lista }, { descripcion: 'Fechas de hitos' }); refrescar(); }, lista.length > 1 ? `${lista.length} hitos reprogramados` : 'Fecha actualizada');
}
export async function DialogoHito(iniciativa: string, hitos: Fila[], h: Fila | null, puede: boolean) {
  let pred: string[] = h?.predecesoras ?? []; const deps = depsDe(hitos).filter((d) => d.hitoId !== h?.id);
  const r = await abrirFormulario(h ? 'Hito' : 'Nuevo hito', CAMPOS_HITO, async (v) => {
    const d = { ...v, avance: Math.round(v.avance ?? 0) }; if (!h) return enviar('POST', `/iniciativas/${iniciativa}/hitos`, { ...d, predecesoras: pred }, { descripcion: 'Hito' });
    const cambios = cambiosDe(d, h); const nueva = cambios.fecha_prevista as string | undefined; if (nueva) delete cambios.fecha_prevista; const cambianPred = [...pred].sort().join() !== [...h.predecesoras].sort().join();
    let actual = h; if (Object.keys(cambios).length || cambianPred) actual = await guardarVersion(`/hitos/${h.id}`, h.version, cambios, etiquetas(CAMPOS_HITO), { descripcion: 'Hito', extra: cambianPred ? { predecesoras: pred } : {} });
    if (nueva) await moverHito(iniciativa, hitos.map((x) => (x.id === h.id ? { ...x, ...actual, predecesoras: pred } : x)), { ...h, ...actual }, nueva); return { id: h.id };
  }, { inicial: h ?? { critico: false, imprescindible: true, avance: 0, peso: 1 }, boton: puede ? (h ? 'Guardar hito' : 'Crear hito') : undefined, ancho: 680, extra: () => <SelectorPredecesoras hitos={hitos.filter((x) => x.id !== h?.id)} propio={h?.id ?? 'nuevo'} deps={deps} inicial={pred} cambiar={(l) => { pred = l; }} /> });
  if (r) { notificar(h ? 'Hito actualizado' : 'Hito creado'); refrescar(); }
}
function SelectorPredecesoras({ hitos, propio, deps, inicial, cambiar }: { hitos: Fila[]; propio: string; deps: Array<{ hitoId: string; predecesoraId: string }>; inicial: string[]; cambiar: (l: string[]) => void }) {
  const [l, setL] = useState(inicial); if (!hitos.length) return null;
  return <fieldset className="predecesoras"><legend>Depende de</legend>{hitos.map((h) => { const ciclo = !l.includes(h.id) && creaCiclo(deps, propio, h.id); return <label key={h.id} className="opcion" title={ciclo ? 'Crearía una dependencia circular' : undefined}><input type="checkbox" disabled={ciclo} checked={l.includes(h.id)} onChange={() => { const n = l.includes(h.id) ? l.filter((x) => x !== h.id) : [...l, h.id]; setL(n); cambiar(n); }} />{h.titulo}{ciclo && <small> · depende ya de este hito</small>}</label>; })}</fieldset>;
}
export async function retirarHito(h: Fila) { const m = await pedirMotivo({ titulo: 'Retirar hito', texto: `«${h.titulo}» dejará de contar en el avance. Seguirá en el historial.`, boton: 'Retirar', peligro: true }); if (m) { await intentar(() => enviar('POST', `/hitos/${h.id}/retirar`, { version: h.version, motivo: m }), 'Hito retirado'); refrescar(); } }
