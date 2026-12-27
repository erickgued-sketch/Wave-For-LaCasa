import { useState, type ReactNode } from 'react';
import type { Mes, Paso } from '../shared/motor';
import { ETAPAS, fecha, MESES, MESES_CORTOS } from '../shared/dominio';
import { euros, UNIDADES, numero, type Unidad } from '../shared/dinero';
import { unidad } from './contexto';
import { Pestanas, Tarjeta, useAncho } from './ui';

// Los colores de datos se definen en estilos.css y se leen por clase.
interface Globo { x: number; y: number; contenido: ReactNode }
/** Tarjeta de gráfico con leyenda y alternativa en tabla. */
export function Grafico({ titulo, sub, leyenda, tabla, children, acciones, id }: { titulo: string; sub?: ReactNode; leyenda?: Array<{ clase: string; texto: string; linea?: boolean }>; tabla: ReactNode; children: ReactNode; acciones?: ReactNode; id?: string }) {
  const [modo, setModo] = useState<'grafico' | 'tabla'>('grafico');
  return <Tarjeta id={id} titulo={titulo} sub={sub} acciones={<>{acciones}<Pestanas etiqueta={`Presentación de ${titulo}`} valor={modo} cambiar={setModo} opciones={[['grafico', 'Gráfico'], ['tabla', 'Tabla']]} /></>}>
    {modo === 'grafico' ? <>{leyenda && leyenda.length > 1 && <ul className="leyenda">{leyenda.map((l) => <li key={l.texto}><span className={`${l.linea ? 'clave-linea' : 'clave'} ${l.clase}`} />{l.texto}</li>)}</ul>}{children}</> : <div className="marco-tabla">{tabla}</div>}</Tarjeta>;
}
function Emergente({ g, ancho }: { g: Globo | null; ancho: number }) { if (!g) return null; return <div className="globo" role="status" style={{ left: Math.max(4, Math.min(g.x, ancho - 214)), top: g.y }}>{g.contenido}</div>; }
export const FilaGlobo = ({ t, v, c }: { t: string; v: string; c?: string }) => <div className="fila-globo">{c && <span className={`clave ${c}`} />}<span>{t}</span><strong>{v}</strong></div>;

function escala(valores: number[], alto: number, arriba: number, abajo: number) {
  let max = Math.max(0, ...valores); let min = Math.min(0, ...valores); if (max === min) max = min + 1; const bruto = (max - min) / 4; const p = 10 ** Math.floor(Math.log10(bruto)); const paso = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= bruto)!;
  max = Math.ceil(max / paso - 1e-9) * paso; min = Math.floor(min / paso + 1e-9) * paso; const marcas: number[] = []; for (let v = min; v <= max + paso / 2; v += paso) marcas.push(Math.round(v));
  return { y: (v: number) => arriba + ((max - v) / (max - min)) * (alto - arriba - abajo), marcas };
}
const eje = (v: number, u: Unidad) => { const n = v / UNIDADES[u].divisor; return numero(n, Math.abs(n) < 10 && n % 1 !== 0 ? (Math.abs(n * 10) % 1 > 1e-6 ? 2 : 1) : 0); };
/** Columna con el extremo del dato redondeado y la base recta. */
function barra(x: number, y0: number, y1: number, w: number): string { const h = Math.abs(y1 - y0); const r = Math.min(4, h, w / 2); const s = y1 < y0 ? 1 : -1; return `M${x} ${y0}V${y1 + s * r}Q${x} ${y1} ${x + r} ${y1}H${x + w - r}Q${x + w} ${y1} ${x + w} ${y1 + s * r}V${y0}Z`; }
const cortar = (t: string, n: number) => (t.length > n ? `${t.slice(0, Math.max(1, n - 1)).trimEnd()}…` : t);
/** Reparte un nombre en dos líneas como máximo sin partir palabras cuando es posible. */
function lineas(t: string, n: number): string[] { if (t.length <= n) return [t]; const p = t.split(' '); let a = ''; while (p.length && `${a} ${p[0]}`.trim().length <= n) a = `${a} ${p.shift()}`.trim(); return a ? [a, cortar(p.join(' '), n)] : [cortar(t, n)]; }

export function Cascada({ pasos, alPulsar, alto = 250 }: { pasos: Paso[]; alPulsar?: (p: Paso) => void; alto?: number }) {
  const u = unidad.usar(); const [ref, ancho] = useAncho<HTMLDivElement>(); const [g, setG] = useState<Globo | null>(null); const izq = 48; const e = escala(pasos.flatMap((p) => [p.desde, p.hasta]), alto, 22, 40); const banda = pasos.length ? (ancho - izq - 8) / pasos.length : 0; const w = Math.min(24, Math.max(10, banda * 0.5)); const letras = Math.max(3, Math.floor(banda / 6.4));
  const clase = (p: Paso) => (p.tipo === 'total' ? (p.clave === 'prevision' ? 'c-prevision' : 'c-plan') : p.importe < 0 ? 'c-baja' : 'c-sube');
  return <div ref={ref} className="lienzo">{ancho > 0 && <svg width={ancho} height={alto} role="group" aria-label={`Cascada: ${pasos.map((p) => `${p.nombre} ${euros(p.importe, u, { signo: p.tipo === 'ajuste' })}`).join('; ')}`} onMouseLeave={() => setG(null)}>
    {e.marcas.map((m) => <g key={m}><line x1={izq} x2={ancho} y1={e.y(m)} y2={e.y(m)} className={m === 0 ? 'eje' : 'reja'} /><text x={izq - 6} y={e.y(m) + 4} textAnchor="end">{eje(m, u)}</text></g>)}
    {pasos.map((p, i) => { const x = izq + banda * i + (banda - w) / 2; const y1 = e.y(p.hasta); const y0 = e.y(p.desde); const alturaTexto = Math.min(y0, y1) - 6; const mostrar = () => setG({ x: x + w + 8, y: Math.min(y0, y1), contenido: <><strong>{p.nombre}</strong><FilaGlobo t={p.tipo === 'total' ? 'Importe' : p.clave === 'asignacion' ? 'Plan − objetivo' : 'Previsión − plan'} v={euros(p.importe, 'eur', { signo: p.tipo === 'ajuste', exacto: true })} />{p.tipo === 'ajuste' && <FilaGlobo t="Acumulado" v={euros(p.hasta, 'eur', { exacto: true })} />}</> });
      const pulsable = alPulsar && p.tipo === 'ajuste' && p.clave !== 'asignacion'; const siguiente = pasos[i + 1];
      return <g key={p.clave}><g className={`marca ${pulsable ? 'pulsable' : ''}`} tabIndex={0} role={pulsable ? 'button' : 'img'} aria-label={`${p.nombre}: ${euros(p.importe, 'eur', { signo: p.tipo === 'ajuste' })}${pulsable ? '. Ver iniciativas' : ''}`} onMouseEnter={mostrar} onFocus={mostrar} onBlur={() => setG(null)} onClick={pulsable ? () => alPulsar(p) : undefined} onKeyDown={(k) => { if (pulsable && (k.key === 'Enter' || k.key === ' ')) { k.preventDefault(); alPulsar(p); } }}>
        <rect x={izq + banda * i} y={0} width={banda} height={alto} className="zona" />{siguiente && <line x1={x + w} x2={x + banda} y1={e.y(p.hasta)} y2={e.y(p.hasta)} className="conector" />}<path d={barra(x, y0, y1, w)} className={clase(p)} />
        </g><g aria-hidden="true" pointerEvents="none"><text x={x + w / 2} y={alturaTexto} textAnchor="middle" className="valor">{euros(p.importe, u, { signo: p.tipo === 'ajuste', simbolo: false })}</text>{lineas(p.nombre, letras).map((t, k) => <text key={k} x={x + w / 2} y={alto - 24 + k * 13} textAnchor="middle">{t}</text>)}</g></g>; })}
  </svg>}<Emergente g={g} ancho={ancho} /></div>;
}
export const TablaCascada = ({ pasos }: { pasos: Paso[] }) => <table className="tabla"><thead><tr><th>Concepto</th><th className="d">Importe</th><th className="d">Acumulado</th></tr></thead><tbody>{pasos.map((p) => <tr key={p.clave}><th scope="row">{p.nombre}</th><td className="d">{euros(p.importe, 'eur', { signo: p.tipo === 'ajuste', exacto: true })}</td><td className="d">{euros(p.hasta, 'eur', { exacto: true })}</td></tr>)}</tbody></table>;

/** Un mes aparece una sola vez: real si está cerrado y previsión si sigue abierto. */
export function SerieMensual({ meses, alto = 250, alPulsar }: { meses: Mes[]; alto?: number; alPulsar?: (mes: number) => void }) {
  const u = unidad.usar(); const [ref, ancho] = useAncho<HTMLDivElement>(); const [g, setG] = useState<Globo & { mes: number } | null>(null); const izq = 48; const e = escala(meses.flatMap((m) => [m.plan ?? 0, m.real ?? 0, m.prevision ?? 0]), alto, 14, 26); const banda = (ancho - izq - 8) / 12; const w = Math.min(24, banda * 0.56);
  const puntos = meses.map((m, i) => (m.plan === null ? null : [izq + banda * (i + 0.5), e.y(m.plan)] as const)); const camino = puntos.reduce((s, p, i) => (p ? `${s}${puntos[i - 1] ? 'L' : 'M'}${p[0]} ${p[1]}` : s), '');
  return <div ref={ref} className="lienzo">{ancho > 0 && <svg width={ancho} height={alto} role="group" aria-label="Serie mensual de plan, real validado y previsión. La vista Tabla contiene todos los importes." onMouseLeave={() => setG(null)}>
    {e.marcas.map((m) => <g key={m}><line x1={izq} x2={ancho} y1={e.y(m)} y2={e.y(m)} className={m === 0 ? 'eje' : 'reja'} /><text x={izq - 6} y={e.y(m) + 4} textAnchor="end">{eje(m, u)}</text></g>)}
    {meses.map((m, i) => { const v = m.cerrado ? m.real : m.prevision; const x = izq + banda * i; const cx = x + banda / 2; const mostrar = () => setG({ mes: m.mes, x: cx + w / 2 + 8, y: 12, contenido: <><strong>{MESES[i]} · {m.cerrado ? 'cerrado' : 'abierto'}</strong><FilaGlobo t="Plan" c="c-plan" v={euros(m.plan, 'eur')} />{m.cerrado ? <FilaGlobo t="Real validado" c="c-real" v={euros(m.real, 'eur')} /> : <FilaGlobo t="Previsión" c="c-prevision" v={euros(m.prevision, 'eur')} />}{m.declarado !== null && <FilaGlobo t="Declarado sin validar" v={euros(m.declarado, 'eur')} />}</> });
      return <g key={m.mes}><g className={`marca ${alPulsar ? 'pulsable' : ''}`} tabIndex={0} role={alPulsar ? 'button' : 'img'} aria-label={`${MESES[i]}: plan ${euros(m.plan, 'eur')}, ${m.cerrado ? `real ${euros(m.real, 'eur')}` : `previsión ${euros(m.prevision, 'eur')}`}`} onMouseEnter={mostrar} onFocus={mostrar} onBlur={() => setG(null)} onClick={alPulsar ? () => alPulsar(m.mes) : undefined} onKeyDown={(k) => { if (alPulsar && (k.key === 'Enter' || k.key === ' ')) { k.preventDefault(); alPulsar(m.mes); } }}>
        <rect x={x} y={0} width={banda} height={alto} className={`zona ${g?.mes === m.mes ? 'activa' : ''}`} />{v !== null && v !== 0 && <path d={barra(cx - w / 2, e.y(0), e.y(v), w)} className={m.cerrado ? 'c-real' : 'c-prevision'} />}</g><g aria-hidden="true" pointerEvents="none">{v === null && m.plan !== null && <text x={cx} y={e.y(0) - 6} textAnchor="middle" className="falta">s/d</text>}<text x={cx} y={alto - 8} textAnchor="middle">{MESES_CORTOS[i]}</text></g></g>; })}
    <path d={camino} className="linea-plan" />{puntos.map((p, i) => p && <circle key={i} cx={p[0]} cy={p[1]} r={g?.mes === i + 1 ? 4.5 : 3} className="punto-plan" />)}
  </svg>}<Emergente g={g} ancho={ancho} /></div>;
}
export const TablaMeses = ({ meses }: { meses: Mes[] }) => { const f = (v: number | null) => euros(v, 'eur', { exacto: true }); return <table className="tabla"><thead><tr><th>Mes</th><th>Estado</th><th className="d">Plan aprobado</th><th className="d">Real validado</th><th className="d">Declarado</th><th className="d">Previsión</th></tr></thead><tbody>{meses.map((m) => <tr key={m.mes}><th scope="row">{MESES[m.mes - 1]}</th><td>{m.cerrado ? 'Cerrado' : 'Abierto'}</td><td className="d">{f(m.plan)}</td><td className="d">{m.cerrado ? f(m.real) : '—'}</td><td className="d">{m.declarado === null ? '—' : f(m.declarado)}</td><td className="d">{m.cerrado ? '—' : f(m.prevision)}</td></tr>)}</tbody></table>; };

/** Barras apiladas por etapa exclusiva. */
export function BarrasEtapa({ filas, alPulsar }: { filas: Array<{ id: string; nombre: string; valores: number[] }>; alPulsar?: (id: string, etapa: number) => void }) {
  const u = unidad.usar(); const max = Math.max(1, ...filas.map((f) => f.valores.reduce((a, b) => a + Math.max(0, b), 0)));
  return <div className="barras-etapa">{filas.map((f) => { const total = f.valores.reduce((a, b) => a + b, 0); return <div key={f.id} className="barra-etapa"><span className="nombre" title={f.nombre}>{f.nombre}</span><div className="pista">{f.valores.map((v, i) => v > 0 && <button key={i} type="button" className={`e${i}`} style={{ width: `calc(${(100 * v) / max}% - 2px)` }} title={`L${i} · ${ETAPAS[i]}: ${euros(v, 'eur')}`} aria-label={`${f.nombre}, L${i} ${ETAPAS[i]}: ${euros(v, u)}`} onClick={() => alPulsar?.(f.id, i)} />)}<span className="total num">{euros(total, u, { simbolo: false })}</span></div></div>; })}</div>;
}
export const leyendaEtapas = ETAPAS.map((t, i) => ({ clase: `e${i}`, texto: `L${i} · ${t}` }));

export function Evolucion({ cortes, objetivo, alto = 230 }: { cortes: Array<{ fecha: string; valores: number[] }>; objetivo: number | null; alto?: number }) {
  const u = unidad.usar(); const [ref, ancho] = useAncho<HTMLDivElement>(); const [g, setG] = useState<Globo | null>(null); const izq = 48; const e = escala([...cortes.map((c) => c.valores.reduce((a, b) => a + Math.max(0, b), 0)), objetivo ?? 0], alto, 18, 26); const banda = cortes.length ? Math.min(64, (ancho - izq - 8) / cortes.length) : 0; const w = Math.min(24, banda * 0.6); const cada = Math.max(1, Math.ceil(44 / (banda || 1)));
  return <div ref={ref} className="lienzo">{ancho > 0 && <svg width={ancho} height={alto} role="group" aria-label="Evolución semanal del valor por etapa frente al objetivo" onMouseLeave={() => setG(null)}>
    {e.marcas.map((m) => <g key={m}><line x1={izq} x2={ancho} y1={e.y(m)} y2={e.y(m)} className={m === 0 ? 'eje' : 'reja'} /><text x={izq - 6} y={e.y(m) + 4} textAnchor="end">{eje(m, u)}</text></g>)}
    {cortes.map((c, i) => { let suma = 0; const x = izq + banda * i + (banda - w) / 2; const mostrar = () => setG({ x: x + w + 8, y: 10, contenido: <><strong>Semana del {fecha(c.fecha)}</strong>{c.valores.map((v, k) => v !== 0 && <FilaGlobo key={k} c={`e${k}`} t={`L${k}`} v={euros(v, 'eur')} />)}</> }); const ultimo = c.valores.reduce((a, v, k) => (v > 0 ? k : a), -1);
      return <g key={c.fecha} className="marca" tabIndex={0} role="img" aria-label={`Semana del ${fecha(c.fecha)}: ${c.valores.map((v, k) => `L${k} ${euros(v, u)}`).join(', ')}`} onMouseEnter={mostrar} onFocus={mostrar} onBlur={() => setG(null)}><rect x={izq + banda * i} y={0} width={banda} height={alto} className="zona" />{c.valores.map((v, k) => { if (v <= 0) return null; const a = e.y(suma); suma += v; const b = e.y(suma); return k === ultimo ? <path key={k} d={barra(x, a, b, w)} className={`e${k}`} /> : <rect key={k} x={x} y={b + 2} width={w} height={Math.max(0, a - b - 2)} className={`e${k}`} />; })}{i % cada === 0 && <text x={x + w / 2} y={alto - 8} textAnchor="middle">{fecha(c.fecha).slice(0, 5)}</text>}</g>; })}
    {objetivo !== null && <g><line x1={izq} x2={ancho} y1={e.y(objetivo)} y2={e.y(objetivo)} className="linea-plan" /><text x={ancho - 2} y={e.y(objetivo) - 5} textAnchor="end" className="valor">Objetivo {euros(objetivo, u)}</text></g>}
  </svg>}<Emergente g={g} ancho={ancho} /></div>;
}
/** Tendencia de un indicador con su objetivo como línea de referencia. */
export function Tendencia({ valores, objetivo, ancho = 200, alto = 44, nombre }: { valores: Array<{ fecha: string; valor: number }>; objetivo: number | null; ancho?: number; alto?: number; nombre: string }) {
  if (!valores.length) return null; const l = [...valores.map((v) => v.valor), ...(objetivo === null ? [] : [objetivo])]; const max = Math.max(...l); const min = Math.min(...l); const y = (v: number) => (max === min ? alto / 2 : 6 + ((max - v) / (max - min)) * (alto - 12)); const x = (i: number) => (valores.length === 1 ? ancho / 2 : 6 + (i / (valores.length - 1)) * (ancho - 12));
  return <svg width={ancho} height={alto} className="tendencia" role="img" aria-label={`${nombre}: ${valores.map((v) => `${fecha(v.fecha)} ${numero(v.valor, 2)}`).join('; ')}`}>{objetivo !== null && <line x1="0" x2={ancho} y1={y(objetivo)} y2={y(objetivo)} className="linea-plan" />}<path d={valores.map((v, i) => `${i ? 'L' : 'M'}${x(i)} ${y(v.valor)}`).join('')} className="linea-real" />{valores.map((v, i) => <circle key={v.fecha} cx={x(i)} cy={y(v.valor)} r={i === valores.length - 1 ? 4 : 2.5} className="punto-real"><title>{fecha(v.fecha)}: {numero(v.valor, 2)}</title></circle>)}</svg>;
}
