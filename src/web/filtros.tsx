import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ESTADOS_SEMANALES, type Cartera } from '../shared/cartera';
import { CONCEPTOS, ETAPAS, fecha, fechaHora, MESES, SITUACIONES } from '../shared/dominio';
import type { Unidad } from '../shared/dinero';
import { enviar, refrescar, useDatos, type Fila } from './api';
import { cambiarUnidad, unidad, useYo, type Vista } from './contexto';
import { abrirFormulario, intentar } from './formulario';
import { Icono } from './iconos';
import { con, conFiltros, navegar, PARAMETROS_FILTRO, useUbicacion } from './rutas';
import { Boton, confirmar, Flotante, Menu, Pestanas } from './ui';

export const consultaFiltros = (q: URLSearchParams, extra: Record<string, string> = {}) => { const p = new URLSearchParams(); for (const k of PARAMETROS_FILTRO) { const v = q.get(k); if (v) p.set(k, v); } for (const [k, v] of Object.entries(extra)) p.set(k, v); return p.toString(); };
export function useCartera(extra: Record<string, string> = {}) { const { q } = useUbicacion(); return useDatos<Cartera>(`/cartera?${consultaFiltros(q, extra)}`, { mantener: true }); }
const NOMBRES: Record<string, string> = { ejercicio: 'Ejercicio', hasta: 'Periodo', programa: 'Programa', frente: 'Frente', responsable: 'Responsable', etapa: 'Etapa', estado: 'Estado', pais: 'País', centro: 'Centro', marca: 'Marca', canal: 'Canal', tipo: 'Tipo de impacto', situacion: 'Situación', codigo: 'Selección', q: 'Texto', archivadas: 'Archivadas', mias: 'Solo mías' };

/** Opciones de cada filtro, tomadas de los catálogos reales. */
function useOpciones(): Record<string, Array<[string, string]>> {
  const y = useYo(); return useMemo(() => {
    const cat = (t: string): Array<[string, string]> => y.catalogos.filter((c) => c.tipo === t).map((c) => [c.id, c.activo ? c.nombre : `${c.nombre} (inactivo)`]);
    return { programa: y.programas.map((p) => [p.id, p.nombre]), frente: y.frentes.map((f) => [f.id, y.programas.length > 1 ? `${f.nombre} · ${y.programa(f.programa_id)}` : f.nombre]), responsable: y.personas.filter((p) => p.roles.some((r) => r === 'responsable' || r === 'lider_frente' || r === 'transformacion')).map((p) => [p.id, p.nombre]),
      etapa: ETAPAS.map((e, i) => [String(i), `L${i} · ${e}`]), estado: Object.entries(ESTADOS_SEMANALES), pais: cat('pais'), centro: cat('centro'), marca: cat('marca'), canal: cat('canal'), situacion: Object.entries(SITUACIONES),
      tipo: [['recurrente', 'Recurrente'], ['puntual', 'Puntual'], ...Object.entries(CONCEPTOS).map(([k, c]) => [k, c.nombre] as [string, string])] };
  }, [y.catalogos, y.programas, y.frentes, y.personas]);
}
const poner = (k: string, v: string | null) => navegar(con({ [k]: v }), { reemplazar: true });
function Seleccion({ clave, opciones, unico }: { clave: string; opciones: Array<[string, string]>; unico?: boolean }) {
  const { q } = useUbicacion(); const elegidos = q.get(clave)?.split(',').filter(Boolean) ?? []; const [texto, setTexto] = useState(''); const visibles = opciones.filter(([, t]) => t.toLowerCase().includes(texto.toLowerCase()));
  const resumen = elegidos.length === 0 ? '' : elegidos.length === 1 ? opciones.find(([k]) => k === elegidos[0])?.[1] ?? 'No disponible' : `${elegidos.length} elegidos`;
  return <span className={`filtro ${elegidos.length ? 'activo' : ''}`}><Flotante etiqueta={`Filtro ${NOMBRES[clave]}`} clase="lista" boton={(p) => <button type="button" {...p} className="abrir">{NOMBRES[clave]}{resumen && <b>: {resumen}</b>}<Icono n="abajo" t={12} /></button>}>{(cerrar) => <>
    {opciones.length > 8 && <input className="buscar" placeholder="Buscar" aria-label={`Buscar en ${NOMBRES[clave]}`} value={texto} onChange={(e) => setTexto(e.target.value)} />}{!visibles.length && <p className="nada">{opciones.length ? 'Sin coincidencias.' : 'Todavía no hay valores en este catálogo.'}</p>}
    {visibles.map(([k, t]) => { const si = elegidos.includes(k); return <label key={k} className="opcion"><input type={unico ? 'radio' : 'checkbox'} checked={si} onChange={() => { poner(clave, unico ? k : (si ? elegidos.filter((x) => x !== k) : [...elegidos, k]).join(',') || null); if (unico) cerrar(); }} />{t}</label>; })}
    {elegidos.length > 0 && <Boton tipo="plano" onClick={() => { poner(clave, null); cerrar(); }}>Quitar selección</Boton>}</>}</Flotante>{elegidos.length > 0 && <button type="button" className="quitar" aria-label={`Quitar filtro ${NOMBRES[clave]}`} onClick={() => poner(clave, null)}><Icono n="cerrar" t={12} /></button>}</span>;
}
const PRINCIPALES = ['programa', 'frente', 'responsable', 'etapa', 'estado']; const RESTO = ['pais', 'centro', 'marca', 'canal', 'tipo', 'situacion'];

export function BarraFiltros({ cartera, conteo, personalizar, vista, acciones }: { cartera: Cartera | undefined; conteo?: string; personalizar?: () => void; vista?: { ambito: string; configuracion: () => Fila }; acciones?: ReactNode }) {
  const { q } = useUbicacion(); const y = useYo(); const o = useOpciones(); const u = unidad.usar(); const activos = PARAMETROS_FILTRO.filter((k) => q.get(k)); const [mas, setMas] = useState(false); const resto = RESTO.filter((k) => mas || q.get(k)); const [abiertaMovil, setAbiertaMovil] = useState(false);
  const cerrado = cartera?.ultimo_cerrado ?? 0; const anio = cartera?.ejercicio ?? y.organizacion?.ejercicio ?? Number(y.hoy.slice(0, 4)); const ejercicios = [...new Set([...y.ejercicios, anio])].sort((a, b) => a - b);
  return <div className="barra-filtros">
    <button type="button" className="boton solo-movil" aria-expanded={abiertaMovil} onClick={() => setAbiertaMovil((a) => !a)}><Icono n="filtro" />Filtros{activos.length ? ` (${activos.length})` : ''}</button>
    <div className={`filtros ${abiertaMovil ? 'abiertos' : ''}`}>
      <span className={`filtro ${q.get('ejercicio') ? 'activo' : ''}`}><select aria-label="Ejercicio" value={anio} onChange={(e) => navegar(con({ ejercicio: Number(e.target.value) === y.organizacion?.ejercicio ? null : e.target.value, hasta: null }), { reemplazar: true })}>{ejercicios.map((e) => <option key={e} value={e}>Ejercicio {e}</option>)}</select></span>
      <span className={`filtro ${q.get('hasta') ? 'activo' : ''}`}><select aria-label="Periodo acumulado" value={q.get('hasta') ?? ''} disabled={!cerrado} onChange={(e) => poner('hasta', e.target.value || null)}><option value="">{cerrado ? `Enero–${MESES[cerrado - 1]}` : 'Sin meses cerrados'}</option>{MESES.slice(0, Math.max(0, cerrado - 1)).map((m, i) => <option key={m} value={i + 1}>{i ? `Enero–${m}` : 'Enero'}</option>)}</select></span>
      {[...PRINCIPALES, ...resto].map((k) => <Seleccion key={k} clave={k} opciones={o[k]!} unico={k === 'tipo'} />)}
      {resto.length < RESTO.length && <button type="button" className="enlace" onClick={() => setMas(true)}>Más filtros</button>}
      {(['q', 'codigo', 'mias', 'archivadas'] as const).map((k) => q.get(k) && <span key={k} className="filtro activo"><span className="abrir">{NOMBRES[k]}<b>{k === 'q' ? `: ${q.get(k)}` : k === 'codigo' ? `: ${q.get(k)!.split(',').length} iniciativas` : ''}</b></span><button type="button" className="quitar" aria-label={`Quitar filtro ${NOMBRES[k]}`} onClick={() => poner(k, null)}><Icono n="cerrar" t={12} /></button></span>)}
      {activos.length > 0 && <button type="button" className="enlace fuerte" onClick={() => navegar(con(Object.fromEntries(PARAMETROS_FILTRO.map((k) => [k, null]))), { reemplazar: true })}>Quitar filtros</button>}
    </div>
    <div className="estado-datos">{conteo && <strong aria-live="polite">{conteo}</strong>}{cartera && <span title={cartera.fecha_cierre ? `Último mes cerrado, el ${fechaHora(cartera.fecha_cierre)}` : 'Todavía no se ha cerrado ningún mes'}>Cierre: {cerrado ? `${MESES[cerrado - 1]} ${anio}` : 'ninguno'}</span>}{cartera && <span title="Última actualización semanal registrada">Semana: {cartera.actualizado_en ? fechaHora(cartera.actualizado_en) : 'sin actualizar'}</span>}</div>
    <div className="acciones">{acciones}<Pestanas etiqueta="Unidad de los importes" valor={u} cambiar={(v: Unidad) => cambiarUnidad(v)} opciones={[['eur', '€'], ['miles', 'miles €'], ['millones', 'M€']]} />
      {vista && <Boton icono="guardar" onClick={() => void guardarVista(vista.ambito, { ...vista.configuracion(), consulta: consultaFiltros(q) })}><span className="texto-boton">Guardar vista</span></Boton>}{personalizar && <Boton icono="ajustes" onClick={personalizar}><span className="texto-boton">Personalizar</span></Boton>}</div>
  </div>;
}
const guardarVista = (ambito: string, configuracion: Fila) => abrirFormulario('Guardar vista', [{ clave: 'nombre', etiqueta: 'Nombre de la vista', obligatorio: true, ayuda: 'Si ya tienes una vista con ese nombre, se actualizará.' }, { clave: 'compartida', etiqueta: 'Compartir con el equipo', tipo: 'si_no', ayuda: 'Cada persona verá solo los datos que le permiten sus permisos.' }], async (v) => { await enviar('POST', '/vistas', { ambito, nombre: v.nombre, compartida: v.compartida, configuracion }); refrescar(); }, { ancho: 460 });
/** Pestañas de la pantalla y vistas guardadas. */
export function BarraVistas({ pestanas, ambito, abrir, etiqueta }: { pestanas: Array<{ href: string; texto: string; activa: boolean; n?: number }>; ambito: string; abrir: (v: Vista) => string; etiqueta: string }) {
  const { vistas } = useYo(); const { q } = useUbicacion(); const l = vistas.filter((v) => v.ambito === ambito); const actual = q.get('vista');
  // Sin scrollIntoView: en algunos navegadores movería también el punto desde el que avanza el tabulador.
  useEffect(() => { const a = document.querySelector<HTMLElement>('.barra-vistas .activa'); let c = a?.parentElement; while (c && c.scrollWidth <= c.clientWidth && !c.matches('.barra-vistas')) c = c.parentElement; if (!a || !c) return; const r = a.getBoundingClientRect(); const m = c.getBoundingClientRect(); if (r.left < m.left) c.scrollLeft -= m.left - r.left; else if (r.right > m.right) c.scrollLeft += r.right - m.right; }, [actual, etiqueta]);
  return <><h1 className="solo-lector">{`${etiqueta}: ${pestanas.find((p) => p.activa)?.texto ?? ''}`}</h1><nav className="barra-vistas" aria-label={etiqueta}><div className="tira">{pestanas.map((p) => <a key={p.href} href={p.href} className={p.activa && !actual ? 'activa' : ''} aria-current={p.activa && !actual ? 'page' : undefined} onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); navegar(p.href); }}>{p.texto}{p.n ? <span className="cuenta">{p.n}</span> : null}</a>)}
    {l.length > 0 && <span className="separador" aria-hidden="true" />}{l.map((v) => <a key={v.id} href={abrir(v)} className={`vista ${actual === v.id ? 'activa' : ''}`} aria-current={actual === v.id ? 'page' : undefined} title={v.compartida ? 'Vista compartida con el equipo' : 'Vista personal'} onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); navegar(abrir(v)); }}><Icono n={v.compartida ? 'enlace' : 'guardar'} t={12} />{v.nombre}</a>)}</div>
    {l.some((v) => v.propia) && <Menu etiqueta="Gestionar vistas guardadas" opciones={l.filter((v) => v.propia).map((v) => ({ texto: `Eliminar «${v.nombre}»`, icono: 'cerrar', accion: async () => { if (await confirmar({ titulo: 'Eliminar vista', texto: `La vista «${v.nombre}» desaparecerá${v.compartida ? ' para todo el equipo' : ''}. Los datos no cambian.`, boton: 'Eliminar', peligro: true })) { await intentar(() => enviar('DELETE', `/vistas/${v.id}`), 'Vista eliminada'); if (actual === v.id) navegar(con({ vista: null })); refrescar(); } } }))} />}</nav></>;
}
export const SinCoincidencias = () => <div className="vacio"><strong>Ninguna iniciativa coincide con los filtros</strong><p>Amplía la selección o quítala para ver toda la cartera de tu ámbito.</p><div className="acciones"><Boton tipo="primario" onClick={() => navegar(con(Object.fromEntries(PARAMETROS_FILTRO.map((k) => [k, null]))), { reemplazar: true })}>Quitar filtros</Boton></div></div>;
export const hayFiltros = (q: URLSearchParams) => PARAMETROS_FILTRO.some((k) => k !== 'ejercicio' && k !== 'hasta' && q.get(k));
export { conFiltros, fecha };
