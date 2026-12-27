import type { ReactNode } from 'react';
import type { Cartera, Decision } from '../../shared/cartera';
import { fecha, MESES, SEMAFOROS } from '../../shared/dominio';
import { porcentaje } from '../../shared/dinero';
import { Importe, useYo } from '../contexto';
import { Cascada, Grafico, SerieMensual, TablaCascada, TablaMeses } from '../graficos';
import { IconoEstado } from '../iconos';
import { conFiltros, enlace, enlaceFicha, navegar } from '../rutas';
import { Tarjeta, Vacio } from '../ui';
import type { Modulo } from './modulos';
import { DialogoDecision } from '../ficha/decisiones';

export const tramoCerrado = (c: Cartera) => (c.hasta === 0 ? 'sin meses cerrados' : c.hasta === 1 ? 'enero' : `enero–${MESES[c.hasta - 1]}`);
export function Cifra({ etiqueta, children, sub, href, titulo, clase }: { etiqueta: string; children: ReactNode; sub: ReactNode; href: string; titulo: string; clase?: string }) { return <a className={`cifra-clave ${clase ?? ''}`} {...enlace(href)} title={titulo}><span className="etiqueta">{etiqueta}</span><span className="valor">{children}</span><span className="sub">{sub}</span></a>; }
export function Cifras({ c }: { c: Cartera }) {
  const k = c.kpi; const cierre = c.hasta < c.ultimo_cerrado || c.hasta ? `${tramoCerrado(c)} ${c.ejercicio}` : 'Sin meses cerrados'; const impactos = (extra: Record<string, string> = {}) => conFiltros('/libro/impactos', extra); const ini = (orden: string) => conFiltros('/libro/iniciativas', { orden });
  return <div className="cifras">
    <Cifra etiqueta="Objetivo anual" href={ini('-objetivo')} titulo="Ver el objetivo por iniciativa" sub={`${c.ejercicio} · ${c.objetivo.descripcion}`}><Importe v={c.objetivo.importe} simbolo /></Cifra>
    <Cifra etiqueta="Plan acumulado" href={impactos({ medida: 'plan' })} titulo="Ver las líneas del plan aprobado" sub={cierre}><Importe v={k.planAcumulado} simbolo /></Cifra>
    <Cifra etiqueta="Real validado" href={impactos({ medida: 'real' })} titulo="Ver los importes validados y su evidencia" sub={k.declaradoPendiente ? <>Además, <Importe v={k.declaradoPendiente} simbolo /> sin validar</> : cierre}><Importe v={k.realAcumulado} simbolo /></Cifra>
    <Cifra etiqueta="Captura" clase={`s-${c.financiero.color}`} href={ini('captura')} titulo={c.financiero.causa} sub={<><IconoEstado e={c.financiero.color} /> {SEMAFOROS[c.financiero.color]} · <Importe v={k.desviacionAcumulada} signo simbolo /></>}><span className="num">{porcentaje(k.captura)}</span></Cifra>
    <Cifra etiqueta="Previsión anual" href={impactos({ medida: 'prevision' })} titulo="Ver real cerrado y previsión de los meses abiertos" sub={k.previsionProvisional ? `Provisional: faltan ${k.faltan} datos` : `Real cerrado + previsión abierta`}><Importe v={k.prevision} simbolo /></Cifra>
    <Cifra etiqueta="Desviación anual" href={ini('diferencia')} titulo="Ver las iniciativas con mayor desviación anual" sub={c.objetivo.origen === 'plan' ? 'Previsión − plan aprobado' : 'Previsión − objetivo'}><Importe v={c.desviacion_anual} signo simbolo /></Cifra>
    <Cifra etiqueta="Valor en riesgo" href={ini('-riesgo')} titulo="Ver las iniciativas con previsión inferior a su plan" sub="Sin compensar excesos"><Importe v={k.valorEnRiesgo} simbolo /></Cifra>
  </div>;
}
export function TablaDecisiones({ l, titulo = 'Decisiones que necesitamos esta semana' }: { l: Decision[]; titulo?: string }) {
  const y = useYo();
  return <Tarjeta titulo={titulo} sub="Ordenadas por importe expuesto y fecha límite">{!l.length ? <Vacio titulo="No hay decisiones pendientes">Las decisiones solicitadas en las iniciativas y en las reuniones aparecerán aquí.</Vacio> : <div className="marco-tabla"><table className="tabla filas"><thead><tr><th>Decisión</th><th>Causa</th><th>Iniciativa</th><th>Decide</th><th>Fecha límite</th><th className="d">Importe expuesto</th></tr></thead><tbody>
    {l.map((d) => <tr key={d.id} className={d.fecha_limite < y.hoy ? 'vencida' : ''}><th scope="row"><button type="button" className="enlace" onClick={() => DialogoDecision(d, y)}>{d.decision}</button></th><td className="largo">{d.causa}</td><td>{d.codigo ? <a {...enlaceFicha(d.codigo, 'riesgos')} title={d.titulo ?? ''}>{d.codigo}</a> : 'General'}</td><td>{y.persona(d.decisor_id)}</td><td>{fecha(d.fecha_limite)}{d.fecha_limite < y.hoy && <span className="etiqueta-vencida">Vencida</span>}</td><td className="d"><Importe v={d.expuesto_cts} /></td></tr>)}</tbody></table></div>}</Tarjeta>;
}
export function modulosComite(c: Cartera, presentar = false): Modulo[] {
  return [
    { id: 'cifras', titulo: 'Indicadores principales', ancho: 12, pintar: () => <Cifras c={c} /> },
    { id: 'cascada', titulo: 'Del objetivo a la previsión', ancho: 6, pintar: () => <Grafico titulo="Del objetivo a la previsión" sub={`Por ${c.cascada_por} · ${c.ejercicio} · EBITDA incremental neto`} tabla={<TablaCascada pasos={c.cascada} />}>{c.cascada.length ? <Cascada alto={presentar ? 320 : 250} pasos={c.cascada} alPulsar={(p) => navegar(conFiltros('/libro/iniciativas', c.cascada_por === 'frente' ? { frente: p.clave } : { codigo: p.clave }))} /> : <Vacio titulo="Sin datos para la cascada">Hace falta un objetivo o un plan aprobado y una previsión.</Vacio>}</Grafico> },
    { id: 'serie', titulo: 'Plan, real y previsión por mes', ancho: 6, pintar: () => <Grafico titulo="Plan, real y previsión por mes" sub={`${c.ejercicio} · EBITDA incremental neto`} leyenda={[{ clase: 'c-plan', texto: 'Plan aprobado', linea: true }, { clase: 'c-real', texto: 'Real validado' }, { clase: 'c-prevision', texto: 'Previsión' }]} tabla={<TablaMeses meses={c.meses} />}><SerieMensual alto={presentar ? 296 : 226} meses={c.meses} alPulsar={(m) => navegar(conFiltros('/libro/impactos', { mes: String(m) }))} /></Grafico> },
    { id: 'decisiones', titulo: 'Decisiones que necesitamos esta semana', ancho: 12, pintar: () => <TablaDecisiones l={c.decisiones} /> },
  ];
}
