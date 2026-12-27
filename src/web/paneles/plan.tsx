import type { Cartera } from '../../shared/cartera';
import { fecha, sumarDias } from '../../shared/dominio';
import type { Fila } from '../api';
import { useYo } from '../contexto';
import { DialogoAccion, ESTADOS_ACCION } from '../ficha/decisiones';
import { estadoHito, moverHito } from '../ficha/hitos';
import { Gantt } from '../gantt';
import { abrirFicha, conFiltros, enlace, enlaceFicha } from '../rutas';
import { Cargando, Estado, Tarjeta, Vacio } from '../ui';
import { Cifra } from './comite';
import type { Modulo } from './modulos';

function Cronograma({ h }: { h: Fila }) {
  const y = useYo(); const l = h.filas as Fila[]; const edita = y.rol('transformacion', 'lider_frente', 'responsable');
  return <Tarjeta titulo="Cronograma de la cartera" sub={edita ? 'Arrastra el final de una barra para cambiar su fecha prevista y ver el efecto en los hitos dependientes' : undefined} acciones={<a {...enlace(conFiltros('/libro/hitos'))}>Ver en tabla</a>}>{l.length ? <Gantt hitos={l} hoy={h.hoy} alto={520} persona={y.persona} grupo={(x) => ({ clave: x.codigo, nombre: `${x.codigo} · ${x.iniciativa}`, abrir: () => abrirFicha(x.codigo, 'cronograma') })} abrir={(x) => abrirFicha(x.codigo, 'hitos')} mover={edita ? (x, f) => moverHito(x.iniciativa_id, l.filter((z) => z.iniciativa_id === x.iniciativa_id), x, f) : undefined} /> : <Vacio titulo="Todavía no hay hitos">Añádelos desde la ficha de cada iniciativa o impórtalos.</Vacio>}</Tarjeta>;
}
function Resumen({ c, h }: { c: Cartera; h: Fila }) {
  const l = h.filas as Fila[]; const abiertos = l.filter((x) => !x.fecha_real); const f = (x: Fila) => (x.fecha_prevista ?? x.fecha_comprometida) as string | null; const venc = abiertos.filter((x) => f(x) && f(x)! < h.hoy); const crit = venc.filter((x) => x.critico); const prox = abiertos.filter((x) => f(x) && f(x)! >= h.hoy && f(x)! <= sumarDias(h.hoy, 14)); const ir = (e: Record<string, string>) => conFiltros('/libro/hitos', e); const av = c.filas.map((x) => x.avance).filter((x) => x !== null) as number[];
  return <div className="cifras seis"><Cifra etiqueta="Hitos" href={ir({})} titulo="Ver todos los hitos" sub={`${l.length - abiertos.length} concluidos`}><span className="num">{l.length}</span></Cifra><Cifra etiqueta="Vencidos" href={ir({ cuando: 'vencidos' })} titulo="Ver hitos vencidos" sub="Sin concluir"><span className="num">{venc.length}</span></Cifra><Cifra etiqueta="Críticos vencidos" clase={crit.length ? 's-rojo' : ''} href={ir({ cuando: 'criticos' })} titulo="Ver hitos críticos vencidos" sub="Ponen la ejecución en rojo"><span className="num">{crit.length}</span></Cifra><Cifra etiqueta="Próximos 14 días" href={ir({ cuando: 'proximos' })} titulo="Ver hitos próximos" sub="Por concluir"><span className="num">{prox.length}</span></Cifra>
    <Cifra etiqueta="Con plan de hitos" href={conFiltros('/libro/iniciativas')} titulo="Ver iniciativas" sub={`de ${c.filas.length} iniciativas`}><span className="num">{av.length}</span></Cifra><Cifra etiqueta="Bloqueos abiertos" href={conFiltros('/libro/riesgos')} titulo="Ver riesgos y bloqueos" sub="En la selección"><span className="num">{c.filas.reduce((s, x) => s + x.bloqueos, 0)}</span></Cifra></div>;
}
function Ejecucion({ c }: { c: Cartera }) {
  const cuenta = (k: string) => c.filas.filter((f) => f.situacion === 'activa' && f.ejecucion.color === k); const orden = { rojo: 0, ambar: 1, verde: 2, gris: 3 } as const; const l = c.filas.filter((f) => f.situacion === 'activa' && (f.ejecucion.color === 'rojo' || f.ejecucion.color === 'ambar')).sort((a, b) => orden[a.ejecucion.color] - orden[b.ejecucion.color]);
  return <Tarjeta titulo="Iniciativas que necesitan atención" sub={`${cuenta('rojo').length} críticas, ${cuenta('ambar').length} con atención, ${cuenta('verde').length} en plan`}>{!l.length ? <Vacio titulo="Ninguna iniciativa con retrasos ni bloqueos" /> : <div className="marco-tabla alto"><table className="tabla filas"><tbody>{l.map((f) => <tr key={f.id}><th scope="row"><a {...enlaceFicha(f.codigo, 'cronograma')}>{f.codigo}</a></th><td className="largo">{f.titulo}<small>{f.ejecucion.causa}</small></td><td><Estado e={f.ejecucion.color}>{f.ejecucion.color === 'rojo' ? 'Crítica' : 'Con atención'}</Estado></td><td className="d">{f.avance === null ? 'Sin plan' : `${Math.round(f.avance)} %`}</td></tr>)}</tbody></table></div>}</Tarjeta>;
}
function Acciones({ a }: { a: Fila }) {
  const y = useYo(); const l = (a.filas as Fila[]).filter((x) => x.estado === 'pendiente' || x.estado === 'en_curso');
  return <Tarjeta titulo={`Acciones abiertas · ${l.length}`} acciones={<a {...enlace(conFiltros('/libro/acciones'))}>Ver en tabla</a>}>{!l.length ? <Vacio titulo="No hay acciones abiertas" /> : <div className="marco-tabla alto"><table className="tabla filas"><tbody>{l.map((x) => <tr key={x.id} className={x.fecha < a.hoy ? 'vencida' : ''}><th scope="row" className="largo"><button type="button" className="enlace" onClick={() => void DialogoAccion(x)}>{x.titulo}</button><small>{x.codigo ?? 'General'} · {y.persona(x.responsable_id)}</small></th><td>{ESTADOS_ACCION[x.estado]}</td><td className="d">{fecha(x.fecha)}</td></tr>)}</tbody></table></div>}</Tarjeta>;
}
export function modulosPlan(c: Cartera, h: Fila | undefined, a: Fila | undefined): Modulo[] {
  return [{ id: 'resumen', titulo: 'Resumen de ejecución', ancho: 12, pintar: () => (h ? <Resumen c={c} h={h} /> : <Cargando />) }, { id: 'cronograma', titulo: 'Cronograma de la cartera', ancho: 12, pintar: () => (h ? <Cronograma h={h} /> : <Cargando />) }, { id: 'atencion', titulo: 'Iniciativas que necesitan atención', ancho: 6, pintar: () => <Ejecucion c={c} /> }, { id: 'acciones', titulo: 'Acciones abiertas', ancho: 6, pintar: () => (a ? <Acciones a={a} /> : <Cargando />) }];
}
export { estadoHito };
