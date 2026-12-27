import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { Cartera } from '../shared/cartera';
import { fechaHora, ROLES } from '../shared/dominio';
import { enviar, pendientes, refrescar, reintentos, useDatos, type Fila } from './api';
import { useYo } from './contexto';
import { crearIniciativa, crearReunion } from './altas';
import { Icono, type NombreIcono } from './iconos';
import { conFiltros, dirFicha, enlace, navegar, useUbicacion } from './rutas';
import { Boton, Cargando, Estado, Flotante, Menu, Vacio } from './ui';
import { Paneles, panelInicial } from './paneles/paneles';
import { Ficha } from './ficha/ficha';
const Inicio = lazy(() => import('./inicio')); const Libro = lazy(() => import('./libro/libro')); const Reuniones = lazy(() => import('./reuniones')); const Administracion = lazy(() => import('./admin/administracion')); const Ayuda = lazy(() => import('./ayuda')); const Importar = lazy(() => import('./importar')); const Cuenta = lazy(() => import('./cuenta'));

const NAVEGACION: Array<{ href: string; texto: string; icono: NombreIcono; filtros?: boolean }> = [{ href: '/inicio', texto: 'Inicio', icono: 'inicio' }, { href: '/paneles', texto: 'Paneles', icono: 'panel', filtros: true }, { href: '/libro', texto: 'Libro de trabajo', icono: 'libro', filtros: true }, { href: '/reuniones', texto: 'Reuniones', icono: 'reunion' }, { href: '/ayuda', texto: 'Ayuda', icono: 'ayuda' }];

function Buscador() {
  const [t, setT] = useState(''); const [f, setF] = useState(''); const [abierto, setAbierto] = useState(false); const [i, setI] = useState(-1); const caja = useRef<HTMLDivElement>(null); const entrada = useRef<HTMLInputElement>(null);
  useEffect(() => { const x = setTimeout(() => setF(t.trim()), 250); return () => clearTimeout(x); }, [t]);
  useEffect(() => { const tecla = (e: KeyboardEvent) => { if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !(e.target as HTMLElement).closest('input,textarea,select,[contenteditable]'))) { e.preventDefault(); entrada.current?.focus(); } }; const fuera = (e: PointerEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false); }; addEventListener('keydown', tecla); addEventListener('pointerdown', fuera); return () => { removeEventListener('keydown', tecla); removeEventListener('pointerdown', fuera); }; }, []);
  const r = useDatos<Cartera>(f.length > 1 ? `/cartera?archivadas=1&q=${encodeURIComponent(f)}` : null); const l = r.datos?.filas.slice(0, 8) ?? []; const ir = (codigo: string) => { setAbierto(false); setT(''); navegar(dirFicha(codigo), { estado: { ficha: true } }); };
  return <div className="buscador" ref={caja} role="search"><Icono n="buscar" /><input ref={entrada} type="search" role="combobox" aria-expanded={abierto && f.length > 1} aria-controls="resultados-busqueda" aria-label="Buscar iniciativas por ID o texto" placeholder="Buscar por ID o texto" value={t} onFocus={() => setAbierto(true)} onChange={(e) => { setT(e.target.value); setAbierto(true); setI(-1); }}
    onKeyDown={(e) => { if (e.key === 'Escape') { setAbierto(false); entrada.current?.blur(); } if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(x + 1, l.length - 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(x - 1, -1)); } if (e.key === 'Enter' && t.trim()) { if (l[i]) ir(l[i]!.codigo); else { setAbierto(false); navegar(`/libro/iniciativas?q=${encodeURIComponent(t.trim())}`); } } }} />
    {abierto && f.length > 1 && <div className="resultados" id="resultados-busqueda" role="listbox">{!r.datos ? <Cargando texto="Buscando…" /> : !l.length ? <p className="nada">Ninguna iniciativa de tu ámbito coincide con «{f}».</p> : <>{l.map((x, k) => <button key={x.id} type="button" role="option" aria-selected={k === i} onClick={() => ir(x.codigo)}><code>{x.codigo}</code><span>{x.titulo}</span><small>L{x.etapa}{x.archivada ? ' · archivada' : ''}</small></button>)}{r.datos.filas.length > 8 && <button type="button" className="todos" onClick={() => { setAbierto(false); navegar(`/libro/iniciativas?q=${encodeURIComponent(f)}`); }}>Ver los {r.datos.filas.length} resultados en el libro</button>}</>}</div>}</div>;
}
function Avisos() {
  const { avisos } = useYo();
  return <Flotante etiqueta="Avisos" ancho={380} alinear="fin" clase="avisos" boton={(p) => <button type="button" {...p} className="boton cabecera solo-icono" aria-label={avisos ? `Avisos: ${avisos} sin leer` : 'Avisos'} title="Avisos"><Icono n="aviso" />{avisos > 0 && <span className="punto">{avisos > 99 ? '99+' : avisos}</span>}</button>}>{(cerrar) => <ListaAvisos cerrar={cerrar} />}</Flotante>;
}
export function ListaAvisos({ cerrar }: { cerrar?: () => void }) {
  const l = useDatos<Fila[]>('/avisos'); if (!l.datos) return <Cargando />; const nuevos = l.datos.filter((a) => !a.leido_en).length; const leerlos = async (ids?: string[]) => { await enviar('POST', '/avisos/leer', ids ? { ids } : {}, { descripcion: 'Avisos leídos' }); refrescar(); };
  return <><header><strong>Avisos</strong>{nuevos > 0 && <button type="button" className="enlace" onClick={() => void leerlos()}>Marcar todo como leído</button>}</header>{!l.datos.length && <p className="nada">No tienes avisos.</p>}
    {l.datos.map((a) => <a key={a.id} href={a.enlace ?? '#'} className={a.leido_en ? '' : 'nuevo'} onClick={(e) => { e.preventDefault(); if (!a.leido_en) void leerlos([a.id]); cerrar?.(); if (a.enlace) navegar(a.enlace); }}><strong>{a.titulo}</strong>{a.cuerpo && <span>{a.cuerpo}</span>}<small>{fechaHora(a.creado_en)}</small></a>)}</>;
}
function AvisoConexion() {
  const l = pendientes.usar(); const [linea, setLinea] = useState(navigator.onLine); useEffect(() => { const f = () => setLinea(navigator.onLine); addEventListener('online', f); addEventListener('offline', f); return () => { removeEventListener('online', f); removeEventListener('offline', f); }; }, []);
  if (linea && !l.length) return null;
  return <div className="aviso-conexion" role="alert"><Estado e="ambar">{l.length ? `${l.length === 1 ? 'Hay 1 cambio sin guardar' : `Hay ${l.length} cambios sin guardar`}: ${[...new Set(l.map((x) => x.descripcion))].join(', ')}.` : 'Sin conexión.'}</Estado><span>{l.length ? 'Se reintentará automáticamente. No cierres esta pestaña.' : 'Lo que ves puede no estar al día.'}</span>{l.length > 0 && <Boton onClick={() => reintentos.poner((x) => x + 1)}>Reintentar ahora</Boton>}</div>;
}
export function Aplicacion({ salir }: { salir: () => void }) {
  const { ruta, q } = useUbicacion(); const y = useYo(); const presentar = q.get('presentar') === '1'; const ficha = q.get('ficha');
  useEffect(() => { if (ruta === '/') navegar(panelInicial(y) + location.search, { reemplazar: true }); else if (ruta === '/paneles') navegar(conFiltros(panelInicial(y)), { reemplazar: true }); else if (ruta === '/libro') navegar(conFiltros('/libro/iniciativas'), { reemplazar: true }); else if (ruta === '/administracion') navegar('/administracion/puesta-en-marcha', { reemplazar: true }); }, [ruta]);
  const gestiona = y.rol('transformacion', 'lider_frente'); const administra = y.rol('administrador'); const primero = ruta.split('/')[1];
  const crear = [y.frentesAlta.length > 0 && { texto: 'Nueva iniciativa', icono: 'mas' as const, accion: () => void crearIniciativa(y) }, gestiona && { texto: 'Preparar reunión', icono: 'reunion' as const, accion: () => void crearReunion(y) }, y.rol('transformacion', 'lider_frente') && { texto: 'Importar cartera', icono: 'subir' as const, accion: () => navegar('/importar') }, administra && { texto: 'Invitar a una persona', icono: 'perfil' as const, accion: () => navegar('/administracion/equipo?invitar=1') }];
  let pantalla; switch (primero) {
    case 'inicio': pantalla = <Inicio />; break; case 'paneles': pantalla = <Paneles panel={ruta.split('/')[2] ?? ''} presentar={presentar} />; break; case 'libro': pantalla = <Libro pestana={ruta.split('/')[2] ?? ''} />; break; case 'reuniones': pantalla = <Reuniones id={ruta.split('/')[2]} />; break;
    case 'administracion': pantalla = <Administracion seccion={ruta.split('/')[2] ?? ''} />; break; case 'ayuda': pantalla = <Ayuda tema={ruta.split('/')[2]} />; break; case 'importar': pantalla = <Importar />; break; case 'cuenta': pantalla = <Cuenta />; break; case '': case undefined: pantalla = null; break;
    default: pantalla = <Vacio titulo="Esta página no existe" acciones={<Boton tipo="primario" onClick={() => navegar('/')}>Volver al inicio</Boton>}>Comprueba la dirección o vuelve a tu panel.</Vacio>;
  }
  return <div className={`aplicacion ${presentar ? 'presentacion' : ''}`}>
    {!presentar && <header className="cabecera"><a className="saltar" href="#contenido" onClick={(e) => { e.preventDefault(); document.getElementById('contenido')?.focus(); }}>Ir al contenido</a><a {...enlace('/')} className="marca">LACASA</a>
      <nav aria-label="Principal">{NAVEGACION.map((n) => { const activa = `/${primero}` === n.href; return <a key={n.href} {...enlace(n.filtros ? conFiltros(n.href) : n.href)} aria-current={activa ? 'page' : undefined} className={activa ? 'activa' : ''}><Icono n={n.icono} /><span>{n.texto}</span></a>; })}</nav>
      <div className="utilidades"><Buscador />{crear.some(Boolean) && <Menu etiqueta="Crear" icono="mas" texto="Crear" tipo="normal" opciones={crear} />}<Avisos />
        <Flotante etiqueta="Perfil" ancho={270} alinear="fin" clase="menu perfil" boton={(p) => <button type="button" {...p} className="boton cabecera" title={`Perfil de ${y.usuario.nombre}`}><span className="avatar" aria-hidden="true">{y.usuario.nombre.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toLocaleUpperCase('es')}</span><span className="solo-lector">Perfil de {y.usuario.nombre}</span></button>}>{(cerrar) => <><div className="quien"><strong>{y.usuario.nombre}</strong><span>{y.usuario.correo}</span><small>{[...new Set(y.roles.map((r) => ROLES[r.rol].nombre + (r.titular_id ? ' (suplencia)' : '')))].join(' · ') || 'Sin permisos asignados'}</small></div>
          <button type="button" onClick={() => { cerrar(); navegar('/cuenta'); }}><Icono n="perfil" />Mi cuenta y sesiones</button>{(administra || y.deGrupo('transformacion', 'finanzas')) && <button type="button" onClick={() => { cerrar(); navegar('/administracion'); }}><Icono n="ajustes" />Administración</button>}<button type="button" onClick={() => void enviar('POST', '/acceso/salir', {}, { sinReintento: true }).finally(() => { navegar('/', { reemplazar: true }); salir(); })}><Icono n="derecha" />Cerrar sesión</button></>}</Flotante></div></header>}
    <AvisoConexion /><main id="contenido" tabIndex={-1}><Suspense fallback={<Cargando />}>{pantalla}</Suspense></main>
    {ficha && <Ficha key={ficha} codigo={ficha} />}</div>;
}
