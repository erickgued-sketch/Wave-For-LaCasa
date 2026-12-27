import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Acceso } from './acceso';
import { Aplicacion } from './aplicacion';
import { leer, mensajeDe, refrescar, sesionPerdida, useDatos, vigilarCambios } from './api';
import { ProveedorYo, type Yo } from './contexto';
import { Boton, Cargando, Dialogos, Notas, Vacio } from './ui';
import './estilos.css';

function Dentro({ comprobar }: { comprobar: () => void }) {
  const yo = useDatos<Yo>('/yo'); useEffect(() => vigilarCambios(), []);
  if (!yo.datos) return <main className="acceso">{yo.error ? <Vacio titulo="No se ha podido abrir la aplicación" acciones={<Boton tipo="primario" onClick={refrescar}>Reintentar</Boton>}>{yo.error.message}</Vacio> : <Cargando texto="Abriendo LACASA…" />}</main>;
  return <ProveedorYo yo={yo.datos}><Aplicacion salir={comprobar} /><Dialogos /></ProveedorYo>;
}
function Raiz() {
  const [estado, setEstado] = useState<{ paso: string; correo?: boolean } | null>(null); const [error, setError] = useState(''); const perdida = sesionPerdida.usar();
  const comprobar = useCallback(() => { setError(''); leer('/acceso/estado').then((e) => { setEstado(e); if (e.paso === 'dentro') refrescar(); }, (e) => setError(mensajeDe(e))); }, []);
  useEffect(comprobar, [comprobar, perdida]);
  if (location.pathname === '/invitacion' && location.hash.length > 1) return <Acceso estado={{ paso: 'invitacion' }} comprobar={comprobar} />;
  if (error && !estado) return <main className="acceso"><Vacio titulo="Sin conexión con el servicio" acciones={<Boton tipo="primario" onClick={comprobar}>Reintentar</Boton>}>{error}</Vacio></main>;
  if (!estado) return <main className="acceso"><Cargando texto="Abriendo LACASA…" /></main>;
  return estado.paso === 'dentro' ? <Dentro comprobar={comprobar} /> : <Acceso estado={estado} comprobar={comprobar} />;
}
createRoot(document.getElementById('raiz')!).render(<StrictMode><Raiz /><Notas /></StrictMode>);
