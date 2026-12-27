import { ESTADOS_SEMANALES, type Cartera, type EstadoSemanal } from '../../shared/cartera';
import { ETAPAS, fecha, SITUACIONES } from '../../shared/dominio';
import { nombreRol } from '../altas';
import type { Fila } from '../api';
import { Importe, useYo } from '../contexto';
import { BarrasEtapa, Evolucion, Grafico, leyendaEtapas } from '../graficos';
import { conFiltros, enlace, enlaceFicha, navegar } from '../rutas';
import { Cargando, Estado, Tarjeta, Vacio } from '../ui';
import { Cifra, tramoCerrado } from './comite';
import type { Modulo } from './modulos';

function Escalera({ c }: { c: Cartera }) {
  const e = c.escalera; const r = (extra: Record<string, string>) => conFiltros('/libro/iniciativas', extra);
  return <Tarjeta titulo="Del objetivo asignado al beneficio confirmado" sub="Identificada, validado, comprometido e implantado son acumulativos por etapa: cada cifra incluye las siguientes. No se suman entre sí."><div className="cifras seis">
    <Cifra etiqueta="Objetivo asignado" href="/administracion/objetivos" titulo="Ver y asignar objetivos" sub={e.asignado === null ? 'Sin objetivo para este ámbito' : c.objetivo.descripcion}><Importe v={e.asignado} simbolo /></Cifra>
    <Cifra etiqueta="Oportunidad identificada" href={r({ etapa: '1,2,3,4,5' })} titulo="Ver iniciativas en L1 o superior" sub="L1+ · acumulativa"><Importe v={e.identificada} simbolo /></Cifra>
    <Cifra etiqueta="Valor validado" href={r({ etapa: '2,3,4,5' })} titulo="Ver iniciativas en L2 o superior" sub="L2+ · acumulativo"><Importe v={e.validado} simbolo /></Cifra>
    <Cifra etiqueta="Plan comprometido" href={r({ etapa: '3,4,5' })} titulo="Ver iniciativas en L3 o superior" sub="L3+ · acumulativo"><Importe v={e.comprometido} simbolo /></Cifra>
    <Cifra etiqueta="Valor implantado" href={r({ etapa: '4,5' })} titulo="Ver iniciativas en L4 o superior" sub="L4+ · acumulativo"><Importe v={e.implantado} simbolo /></Cifra>
    <Cifra etiqueta="Real confirmado" href={conFiltros('/libro/impactos', { medida: 'real' })} titulo="Ver importes validados" sub={<>{tramoCerrado(c)} · en L5: <Importe v={e.confirmado_l5} simbolo /></>}><Importe v={e.confirmado} simbolo /></Cifra></div></Tarjeta>;
}
function Matriz({ c }: { c: Cartera }) {
  const filas: EstadoSemanal[] = ['verde', 'ambar', 'rojo', 'sin_actualizar']; const max = Math.max(1, ...filas.flatMap((f) => c.matriz[f]));
  return <Tarjeta titulo="Iniciativas por etapa y estado semanal" sub="Número de iniciativas activas. Pulsa una celda para verlas."><div className="marco-tabla"><table className="tabla matriz"><thead><tr><th>Estado</th>{ETAPAS.map((e, i) => <th key={e} title={e} className="c">L{i}</th>)}<th className="c">Total</th></tr></thead><tbody>
    {filas.map((f) => <tr key={f}><th scope="row"><Estado e={f}>{ESTADOS_SEMANALES[f]}</Estado></th>{c.matriz[f].map((n, i) => <td key={i} className="c">{n ? <a {...enlace(conFiltros('/libro/iniciativas', { etapa: String(i), estado: f }))} aria-label={`${n} iniciativas en L${i}, ${ESTADOS_SEMANALES[f]}`} style={{ ['--peso' as string]: 0.06 + (0.24 * n) / max }}>{n}</a> : <span className="nulo">0</span>}</td>)}<td className="c"><strong>{c.matriz[f].reduce((a, b) => a + b, 0)}</strong></td></tr>)}</tbody>
    <tfoot><tr><th scope="row">Total</th>{ETAPAS.map((e, i) => <td key={e} className="c">{filas.reduce((s, f) => s + c.matriz[f][i]!, 0)}</td>)}<td className="c">{filas.flatMap((f) => c.matriz[f]).reduce((a, b) => a + b, 0)}</td></tr></tfoot></table></div></Tarjeta>;
}
const valorDe = (v: string | number | null, tipo: string) => (tipo === 'Previsión' ? <Importe v={v as number | null} /> : tipo === 'Situación' ? SITUACIONES[v as keyof typeof SITUACIONES] ?? '—' : v ?? '—');
function Cola({ o }: { o: Fila }) {
  const y = useYo(); const vacio = !o.bloqueos.length && !o.solicitudes.length && !o.sin_actualizar.length;
  return <Tarjeta titulo="Cola de seguimiento" sub="Bloqueos, solicitudes en revisión e iniciativas sin actualizar">{vacio ? <Vacio titulo="Nada pendiente">No hay bloqueos, solicitudes ni iniciativas sin actualizar.</Vacio> : <div className="marco-tabla alto"><table className="tabla filas"><tbody>
    {o.bloqueos.length > 0 && <tr className="grupo"><th colSpan={4}>Bloqueos · {o.bloqueos.length}</th></tr>}{o.bloqueos.map((b: Fila) => <tr key={b.id}><th scope="row"><a {...enlaceFicha(b.codigo, 'riesgos')}>{b.codigo}</a></th><td className="largo">{b.titulo}</td><td>{y.persona(b.responsable_id)}</td><td className="d">{b.expuesto_cts === null ? fecha(b.fecha_limite) : <Importe v={b.expuesto_cts} />}</td></tr>)}
    {o.solicitudes.length > 0 && <tr className="grupo"><th colSpan={4}>Solicitudes en revisión · {o.solicitudes.length}</th></tr>}{o.solicitudes.map((s: Fila) => <tr key={s.id}><th scope="row"><a {...enlaceFicha(s.codigo, 'requisitos')}>{s.codigo}</a></th><td className="largo">{nombreSolicitud(s)} · {s.titulo}</td><td>Falta {s.firmas_requeridas.filter((r: string) => !s.firmadas.includes(r)).map(nombreRol).join(' y ')}</td><td className="d">{fecha(s.creado_en)}</td></tr>)}
    {o.sin_actualizar.length > 0 && <tr className="grupo"><th colSpan={4}>Sin actualizar · {o.sin_actualizar.length}</th></tr>}{o.sin_actualizar.map((s: Fila) => <tr key={s.codigo}><th scope="row"><a {...enlaceFicha(s.codigo, 'semanal')}>{s.codigo}</a></th><td className="largo">{s.titulo}</td><td>{y.persona(s.responsable_id)}</td><td className="d">{s.dias === null ? 'Nunca' : `${s.dias} días`}</td></tr>)}</tbody></table></div>}</Tarjeta>;
}
export const nombreSolicitud = (s: Fila) => (s.tipo === 'etapa' ? `Avance a L${s.etapa_destino}` : s.tipo === 'plan' ? 'Cambio de plan' : ({ pausar: 'Pausa', cancelar: 'Cancelación', reabrir: 'Reapertura', retroceder: `Retroceso a L${s.etapa_destino}` } as Record<string, string>)[s.accion] ?? 'Solicitud');
function FrenteEtapa({ c }: { c: Cartera }) {
  const y = useYo(); const filas = c.por_etapa.map((f) => ({ id: f.frente_id, nombre: y.frente(f.frente_id), valores: f.valores })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return <Grafico titulo="Valor por frente y etapa" sub="Cada importe pertenece a una sola etapa, por lo que las barras sí se pueden sumar" leyenda={leyendaEtapas} tabla={<table className="tabla"><thead><tr><th>Frente</th>{ETAPAS.map((_, i) => <th key={i} className="d">L{i}</th>)}<th className="d">Total</th></tr></thead><tbody>{filas.map((f) => <tr key={f.id}><th scope="row">{f.nombre}</th>{f.valores.map((v, i) => <td key={i} className="d"><Importe v={v} /></td>)}<td className="d"><strong><Importe v={f.valores.reduce((a, b) => a + b, 0)} /></strong></td></tr>)}</tbody></table>}>
    <BarrasEtapa filas={filas} alPulsar={(id, e) => navegar(conFiltros('/libro/iniciativas', { frente: id, etapa: String(e) }))} /></Grafico>;
}
function Historico({ c, o }: { c: Cartera; o: Fila }) {
  const m = new Map<string, number[]>(); for (const x of o.evolucion) { const v = m.get(x.fecha) ?? [0, 0, 0, 0, 0, 0]; v[x.etapa] = x.valor ?? 0; m.set(x.fecha, v); } const cortes = [...m].map(([f, valores]) => ({ fecha: f, valores }));
  return <Grafico titulo="Evolución semanal por etapa" sub="Valor de cada etapa al cierre de cada semana frente al objetivo" leyenda={leyendaEtapas} tabla={<table className="tabla"><thead><tr><th>Semana</th>{ETAPAS.map((_, i) => <th key={i} className="d">L{i}</th>)}</tr></thead><tbody>{cortes.map((x) => <tr key={x.fecha}><th scope="row">{fecha(x.fecha)}</th>{x.valores.map((v, i) => <td key={i} className="d"><Importe v={v} /></td>)}</tr>)}</tbody></table>}>
    {cortes.length ? <Evolucion cortes={cortes} objetivo={c.objetivo.origen === 'plan' || c.objetivo.origen === 'ninguno' ? null : c.objetivo.importe} /> : <Vacio titulo="Todavía no hay cortes semanales">El primero se guarda automáticamente el próximo lunes. No se reconstruyen semanas anteriores.</Vacio>}</Grafico>;
}
export function modulosOficina(c: Cartera, o: Fila | undefined): Modulo[] {
  const con = (f: (o: Fila) => React.ReactNode) => () => (o ? f(o) : <Cargando />);
  return [
    { id: 'escalera', titulo: 'Del objetivo asignado al beneficio confirmado', ancho: 12, pintar: () => <Escalera c={c} /> },
    { id: 'matriz', titulo: 'Iniciativas por etapa y estado semanal', ancho: 6, pintar: () => <Matriz c={c} /> }, { id: 'frentes', titulo: 'Valor por frente y etapa', ancho: 6, pintar: () => <FrenteEtapa c={c} /> },
    { id: 'evolucion', titulo: 'Evolución semanal por etapa', ancho: 6, pintar: con((x) => <Historico c={c} o={x} />) },
    { id: 'cola', titulo: 'Cola de seguimiento', ancho: 6, pintar: con((x) => <Cola o={x} />) },
    { id: 'cambios', titulo: 'Cambios desde la reunión anterior', ancho: 12, pintar: con((x) => <Tarjeta titulo={x.corte?.tipo === 'reunion' || !x.corte ? 'Cambios desde la reunión anterior' : 'Cambios desde el último corte'} sub={x.corte ? `Comparación con el corte del ${fecha(x.corte.fecha)}` : undefined} acciones={x.corte && <a {...enlace('/reuniones/cortes')}>Comparar otros cortes</a>}>{!x.corte ? <Vacio titulo="Sin corte de referencia">Se comparará con la cartera guardada al cerrar la primera reunión.</Vacio> : !x.cambios.length ? <Vacio titulo="Sin cambios">Ninguna iniciativa ha cambiado de etapa, situación o previsión.</Vacio> : <div className="marco-tabla alto"><table className="tabla filas"><thead><tr><th>Iniciativa</th><th>Título</th><th>Cambio</th><th className="d">Antes</th><th className="d">Ahora</th><th className="d">Diferencia</th></tr></thead><tbody>{x.cambios.map((k: Fila, i: number) => <tr key={i}><th scope="row"><a {...enlaceFicha(k.codigo)}>{k.codigo}</a></th><td className="largo">{k.titulo}</td><td>{k.cambio}</td><td className="d">{valorDe(k.antes, k.cambio)}</td><td className="d">{valorDe(k.despues, k.cambio)}</td><td className="d"><Importe v={k.importe} signo vacio="—" /></td></tr>)}</tbody></table></div>}</Tarjeta>) },
  ];
}
