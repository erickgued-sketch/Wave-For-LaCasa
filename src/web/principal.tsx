import { Component, StrictMode, useCallback, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Acceso } from './acceso';
import { Aplicacion } from './aplicacion';
import { leer, mensajeDe, refrescar, sesionPerdida, useDatos, vigilarCambios } from './api';
import { ProveedorYo, type Yo } from './contexto';
import { Boton, Cargando, Dialogos, Notas, Vacio } from './ui';
import './estilos.css';

/** Un fallo de pantalla nunca deja la página en blanco. */
class Limite extends Component<{ children: ReactNode }, { fallo: boolean }> {
  override state = { fallo: false }; static getDerivedStateFromError() { return { fallo: true }; }
  override render() { return this.state.fallo ? <main className="acceso"><Vacio titulo="Esta pantalla ha fallado" acciones={<><Boton onClick={() => location.assign('/')}>Ir a mi panel</Boton><Boton tipo="primario" onClick={() => location.reload()}>Recargar</Boton></>}>Los cambios que ya figuraban como guardados se conservan. Si vuelve a ocurrir, avisa a la persona que administra la aplicación.</Vacio></main> : this.props.children; }
}
// Tras publicar otra versión, una pestaña abierta puede pedir archivos que ya no existen: se recarga una sola vez.
addEventListener('vite:preloadError', (e) => { const antes = Number(sessionStorage.getItem('lacasa.recarga') ?? 0); if (Date.now() - antes < 60_000) return; e.preventDefault(); sessionStorage.setItem('lacasa.recarga', String(Date.now())); location.reload(); });
function Dentro({ comprobar }: { comprobar: () => void }) {
  const yo = useDatos<Yo>('/yo'); useEffect(() => vigilarCambios(), []);
  if (!yo.datos) return <main className="acceso">{yo.error ? <Vacio titulo="No se ha podido abrir la aplicación" acciones={<Boton tipo="primario" onClick={refrescar}>Reintentar</Boton>}>{yo.error.message}</Vacio> : <Cargando texto="Abriendo LACASA…" />}</main>;
  return <ProveedorYo yo={yo.datos}><Aplicacion salir={comprobar} /><Dialogos /></ProveedorYo>;
}
function Raiz() {
  const [estado, setEstado] = useState<{ paso: string; correo?: boolean } | null>(null); const [error, setError] = useState(''); const perdida = sesionPerdida.usar();
  // El enlace se borra de la barra de direcciones al abrirlo; la pantalla debe seguir hasta terminar.
  const [invitacion, setInvitacion] = useState(() => location.pathname === '/invitacion' && location.hash.length > 1);
  const comprobar = useCallback(() => { setError(''); leer('/acceso/estado').then((e) => { setEstado(e); if (e.paso === 'dentro') refrescar(); }, (e) => setError(mensajeDe(e))); }, []);
  useEffect(comprobar, [comprobar, perdida]);
  if (invitacion) return <Acceso estado={{ paso: 'invitacion' }} comprobar={() => { setInvitacion(false); comprobar(); }} />;
  if (error && !estado) return <main className="acceso"><Vacio titulo="Sin conexión con el servicio" acciones={<Boton tipo="primario" onClick={comprobar}>Reintentar</Boton>}>{error}</Vacio></main>;
  if (!estado) return <main className="acceso"><Cargando texto="Abriendo LACASA…" /></main>;
  return estado.paso === 'dentro' ? <Dentro comprobar={comprobar} /> : <Acceso estado={estado} comprobar={comprobar} />;
}
createRoot(document.getElementById('raiz')!).render(<StrictMode><Limite><Raiz /></Limite><Notas /></StrictMode>);
