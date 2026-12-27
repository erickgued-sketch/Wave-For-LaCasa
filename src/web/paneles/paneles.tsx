import { useEffect } from 'react';
import type { Cartera } from '../../shared/cartera';
import { MESES } from '../../shared/dominio';
import { useDatos, type Fila } from '../api';
import { useYo, type Vista } from '../contexto';
import { BarraFiltros, BarraVistas, consultaFiltros, hayFiltros, SinCoincidencias, useCartera } from '../filtros';
import { con, conFiltros, navegar, useUbicacion } from '../rutas';
import { Boton, Carga, Fallo, Cargando, Vacio } from '../ui';
import { modulosComite } from './comite';
import { modulosOficina } from './oficina';
import { ImpactoFinanciero, modulosImpacto } from './impacto';
import { modulosPlan } from './plan';
import { Aprobaciones } from './aprobaciones';
import { MiTrabajo } from './mi-trabajo';
import { Modulos, personalizarPanel, useDistribucion, type Modulo } from './modulos';
import { crearIniciativa } from '../altas';

export const PANELES = { 'mi-trabajo': 'Mi trabajo', comite: 'Comité de Dirección', oficina: 'Oficina de Transformación', 'impacto-financiero': 'Impacto financiero', plan: 'Plan de ejecución', aprobaciones: 'Mis aprobaciones' } as const;
type Panel = keyof typeof PANELES;
export function panelInicial(y: ReturnType<typeof useYo>): string {
  const p = y.preferencias['panel.inicial']; if (p === 'inicio') return '/inicio'; if (p in PANELES) return `/paneles/${p}`;
  if (y.rol('direccion')) return '/paneles/comite'; if (y.rol('transformacion')) return '/paneles/oficina'; if (!y.roles.length || y.roles.every((r) => r.rol === 'administrador')) return '/inicio'; return '/paneles/mi-trabajo';
}
export const abrirVista = (v: Vista) => { const p = new URLSearchParams(v.configuracion.consulta ?? ''); p.set('vista', v.id); for (const [k, x] of Object.entries((v.configuracion.extra ?? {}) as Record<string, string>)) p.set(k, x); return `${v.configuracion.ruta ?? '/paneles'}?${p.toString().replaceAll('%2C', ',')}`; };

/** Estado inicial de una cartera sin iniciativas: explica el siguiente paso según el perfil. */
export function SinCartera() {
  const y = useYo(); const puede = y.frentesAlta.length > 0; const admin = y.rol('administrador');
  return <Vacio titulo="Sin datos: todavía no hay iniciativas" acciones={<>{puede && <Boton tipo="primario" icono="mas" onClick={() => void crearIniciativa(y)}>Crear primera iniciativa</Boton>}{y.rol('transformacion', 'lider_frente') && <Boton icono="subir" onClick={() => navegar('/importar')}>Importar cartera</Boton>}{!puede && admin && <Boton tipo="primario" onClick={() => navegar('/administracion/puesta-en-marcha')}>Ver la puesta en marcha</Boton>}</>}>
    {puede ? 'Los importes aparecerán cuando registres la primera iniciativa. Hasta entonces se muestra «Sin dato», que no equivale a 0 €.' : !y.roles.length ? 'Tu usuario no tiene ningún ámbito asignado. Pide a la persona que administra la aplicación que te asigne un perfil.' : !y.frentes.length ? 'Antes hay que crear al menos un programa y un frente en Administración.' : 'Cuando el equipo registre iniciativas en tu ámbito, las verás aquí.'}</Vacio>;
}
export function Paneles({ panel, presentar }: { panel: string; presentar: boolean }) {
  const p = (panel in PANELES ? panel : 'mi-trabajo') as Panel; const { q, ruta } = useUbicacion(); const y = useYo(); const cartera = useCartera(); const ap = useDatos<Fila>('/aprobaciones'); const pendientes = ap.datos ? ['solicitudes', 'reales', 'repartos', 'evidencias', 'reglas'].reduce((n, k) => n + ap.datos![k].length, 0) : 0;
  const oficina = useDatos<Fila>(p === 'oficina' ? `/oficina?${consultaFiltros(q)}` : null, { mantener: true }); const hitos = useDatos<Fila>(p === 'plan' ? `/libro/hitos?${consultaFiltros(q)}` : null, { mantener: true }); const acciones = useDatos<Fila>(p === 'plan' ? `/libro/acciones?${consultaFiltros(q)}` : null, { mantener: true });
  const d = useDistribucion(p); const c = cartera.datos; const cierre = p === 'impacto-financiero' && q.get('cierre');
  useEffect(() => { if (panel && !(panel in PANELES)) navegar(conFiltros('/paneles/mi-trabajo'), { reemplazar: true }); }, [panel]);
  let modulos: Modulo[] = []; if (c) modulos = p === 'comite' ? modulosComite(c, presentar) : p === 'oficina' ? modulosOficina(c, oficina.datos) : p === 'impacto-financiero' ? modulosImpacto(c) : p === 'plan' ? modulosPlan(c, hitos.datos, acciones.datos) : [];
  const sinFilas = c && !c.filas.length; const conModulos = modulos.length > 0 && !sinFilas && !cierre;
  let cuerpo; if (p === 'aprobaciones') cuerpo = <Carga de={ap}>{(a) => <Aprobaciones a={a} />}</Carga>; else if (p === 'mi-trabajo') cuerpo = <MiTrabajo />; else if (cierre) cuerpo = <ImpactoFinanciero cierre={cierre} />; else if (!c) cuerpo = cartera.error ? <Fallo e={cartera.error} /> : <Cargando />;
  else if (sinFilas) cuerpo = hayFiltros(q) ? <SinCoincidencias /> : <SinCartera />; else cuerpo = <Modulos modulos={modulos} distribucion={d} />;
  if (presentar) return <div className="pagina"><Presentacion c={c} titulo={PANELES[p]} />{cuerpo}</div>;
  return <div className="pagina"><BarraVistas etiqueta="Paneles" ambito="panel" abrir={abrirVista} pestanas={Object.entries(PANELES).map(([k, t]) => ({ href: conFiltros(`/paneles/${k}`), texto: t, activa: k === p, n: k === 'aprobaciones' ? pendientes : undefined }))} />
    {p !== 'aprobaciones' && p !== 'mi-trabajo' && !cierre && <BarraFiltros cartera={c} conteo={c ? `${c.filas.length} ${c.filas.length === 1 ? 'iniciativa' : 'iniciativas'}` : undefined} vista={{ ambito: 'panel', configuracion: () => ({ ruta }) }} personalizar={conModulos ? () => personalizarPanel(p, modulos, d) : undefined}
      acciones={<>{p === 'impacto-financiero' && y.deGrupo('finanzas', 'direccion', 'transformacion') && <Boton icono="candado" onClick={() => navegar(con({ cierre: `${c?.ejercicio ?? y.hoy.slice(0, 4)}-${Math.min(12, (c?.ultimo_cerrado ?? 0) + 1)}` }))}>Cierre mensual</Boton>}{conModulos && <Boton icono="pantalla" title="Presentar" onClick={() => navegar(con({ presentar: '1' }))}><span className={p === 'impacto-financiero' ? 'solo-lector' : 'texto-boton'}>Presentar</span></Boton>}</>} />}
    {cuerpo}</div>;
}
function Presentacion({ c, titulo }: { c: Cartera | undefined; titulo: string }) {
  const y = useYo(); const salir = () => { if (document.fullscreenElement) void document.exitFullscreen(); navegar(con({ presentar: null }), { reemplazar: true }); };
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.fullscreenElement) salir(); }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);
  return <header className="titulo-presentacion"><div><h1>{y.organizacion?.nombre ?? 'LACASA'} · {titulo}</h1>{c && <p>Ejercicio {c.ejercicio} · {c.ultimo_cerrado ? `Último cierre: ${MESES[c.ultimo_cerrado - 1]}` : 'Sin meses cerrados'} · {c.filas.length} iniciativas</p>}</div><div className="acciones no-proyectar"><Boton icono="pantalla" onClick={() => void document.documentElement.requestFullscreen?.()}>Pantalla completa</Boton><Boton icono="cerrar" onClick={salir}>Salir de la presentación</Boton></div></header>;
}
