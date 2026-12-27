import { useState, type ReactNode } from 'react';
import { refrescar } from '../api';
import { guardarPreferencia, useYo } from '../contexto';
import { intentar } from '../formulario';
import { abrirDialogo, Boton, Dialogo } from '../ui';

export interface Modulo { id: string; titulo: string; ancho: 4 | 6 | 8 | 12; pintar: () => ReactNode }
export interface Distribucion { orden: string[]; ocultos: string[]; anchos: Record<string, number> }
/** Orden, visibilidad y ancho de los módulos, guardados por persona. */
export function useDistribucion(panel: string): Distribucion { const d = useYo().preferencias[`panel.${panel}`]; return { orden: d?.orden ?? [], ocultos: d?.ocultos ?? [], anchos: d?.anchos ?? {} }; }
export function ordenar(m: Modulo[], d: Distribucion): Modulo[] { const pos = (id: string) => { const i = d.orden.indexOf(id); return i < 0 ? 100 + m.findIndex((x) => x.id === id) : i; }; return [...m].sort((a, b) => pos(a.id) - pos(b.id)); }
export function Modulos({ modulos, distribucion: d }: { modulos: Modulo[]; distribucion: Distribucion }) {
  const l = ordenar(modulos, d).filter((m) => !d.ocultos.includes(m.id));
  return <div className="modulos">{l.map((m) => <div key={m.id} className={`modulo a${d.anchos[m.id] ?? m.ancho}`} data-modulo={m.id}>{m.pintar()}</div>)}{!l.length && <div className="vacio"><strong>Has ocultado todos los módulos</strong><p>Usa «Personalizar» para volver a mostrarlos.</p></div>}</div>;
}
function Personalizar({ panel, modulos, distribucion, cerrar }: { panel: string; modulos: Modulo[]; distribucion: Distribucion; cerrar: () => void }) {
  const [l, setL] = useState(() => ordenar(modulos, distribucion)); const [ocultos, setOcultos] = useState(distribucion.ocultos); const [anchos, setAnchos] = useState(distribucion.anchos); const { preferencias } = useYo(); const [inicio, setInicio] = useState(preferencias['panel.inicial'] === panel);
  const mover = (i: number, d: number) => setL((x) => { const y = [...x]; const [m] = y.splice(i, 1); y.splice(i + d, 0, m!); return y; });
  const guardar = async (valor: Distribucion | null) => { if (await intentar(async () => { await guardarPreferencia(`panel.${panel}`, valor); if (inicio !== (preferencias['panel.inicial'] === panel)) await guardarPreferencia('panel.inicial', inicio ? panel : null); }, 'Panel actualizado')) { refrescar(); cerrar(); } };
  return <Dialogo titulo="Personalizar el panel" cerrar={cerrar} ancho={520} pie={<><Boton tipo="plano" onClick={() => void guardar(null)}>Restaurar distribución</Boton><span className="hueco" /><Boton onClick={cerrar}>Cancelar</Boton><Boton tipo="primario" onClick={() => void guardar({ orden: l.map((m) => m.id), ocultos, anchos })}>Guardar</Boton></>}>
    <p className="texto">Estos cambios solo afectan a tu usuario.</p><ul className="lista-orden">{l.map((m, i) => <li key={m.id}><label><input type="checkbox" checked={!ocultos.includes(m.id)} onChange={() => setOcultos((o) => (o.includes(m.id) ? o.filter((x) => x !== m.id) : [...o, m.id]))} />{m.titulo}</label>
      <select aria-label={`Ancho de ${m.titulo}`} value={anchos[m.id] ?? m.ancho} onChange={(e) => setAnchos((a) => ({ ...a, [m.id]: Number(e.target.value) }))}><option value={4}>Un tercio</option><option value={6}>Mitad</option><option value={8}>Dos tercios</option><option value={12}>Completo</option></select>
      <Boton tipo="plano" icono="arriba" solo disabled={i === 0} onClick={() => mover(i, -1)}>{`Subir ${m.titulo}`}</Boton><Boton tipo="plano" icono="abajo" solo disabled={i === l.length - 1} onClick={() => mover(i, 1)}>{`Bajar ${m.titulo}`}</Boton></li>)}</ul>
    <label className="opcion"><input type="checkbox" checked={inicio} onChange={(e) => setInicio(e.target.checked)} />Abrir este panel al iniciar sesión</label></Dialogo>;
}
export const personalizarPanel = (panel: string, modulos: Modulo[], distribucion: Distribucion) => void abrirDialogo((cerrar) => <Personalizar panel={panel} modulos={modulos} distribucion={distribucion} cerrar={() => cerrar()} />);
