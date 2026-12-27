import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { enviar, ErrorApi, mensajeDe, type Fila } from './api';
import { navegar } from './rutas';
import { Boton, Cargando } from './ui';

const Marco = ({ titulo, children }: { titulo: string; children: ReactNode }) => <main className="acceso"><div className="caja"><div className="marca-acceso">LACASA<span>Oficina de Transformación</span></div><h1>{titulo}</h1>{children}</div></main>;
function Formulario({ enviarlo, boton, children }: { enviarlo: () => Promise<void>; boton: string; children: ReactNode }) {
  const [error, setError] = useState(''); const [t, setT] = useState(false);
  return <form onSubmit={async (e: FormEvent) => { e.preventDefault(); setError(''); setT(true); try { await enviarlo(); } catch (x) { setError(mensajeDe(x)); } finally { setT(false); } }}>{children}{error && <p className="error-general" role="alert">{error}</p>}<Boton tipo="primario" type="submit" trabajando={t}>{t ? 'Comprobando…' : boton}</Boton></form>;
}
const Dato = ({ id, etiqueta, ...p }: { id: string; etiqueta: string } & React.InputHTMLAttributes<HTMLInputElement>) => <div className="campo"><label htmlFor={id}>{etiqueta}</label><input id={id} required {...p} /></div>;
const publico = (url: string, cuerpo: unknown) => enviar('POST', url, cuerpo, { sinReintento: true });

function Entrar({ alTerminar, correoDisponible }: { alTerminar: () => void; correoDisponible: boolean }) {
  const [correo, setCorreo] = useState(''); const [clave, setClave] = useState(''); const [recuperar, setRecuperar] = useState(false); const [mensaje, setMensaje] = useState('');
  if (recuperar) return <Marco titulo="Recuperar el acceso">{mensaje ? <p className="texto">{mensaje}</p> : <Formulario boton="Enviar enlace" enviarlo={async () => { setMensaje((await publico('/acceso/recuperar', { correo })).mensaje); }}><p className="texto">{correoDisponible ? 'Escribe tu correo y recibirás un enlace de un solo uso, válido durante una hora.' : 'Pide un enlace de recuperación a la persona que administra la aplicación.'}</p><Dato id="correo" etiqueta="Correo" type="email" autoComplete="username" autoFocus value={correo} onChange={(e) => setCorreo(e.target.value)} /></Formulario>}<button type="button" className="enlace" onClick={() => { setRecuperar(false); setMensaje(''); }}>Volver a iniciar sesión</button></Marco>;
  return <Marco titulo="Iniciar sesión"><Formulario boton="Entrar" enviarlo={async () => { await publico('/acceso/entrar', { correo, clave }); alTerminar(); }}><Dato id="correo" etiqueta="Correo" type="email" autoComplete="username" autoFocus value={correo} onChange={(e) => setCorreo(e.target.value)} /><Dato id="clave" etiqueta="Contraseña" type="password" autoComplete="current-password" value={clave} onChange={(e) => setClave(e.target.value)} /></Formulario>
    <button type="button" className="enlace" onClick={() => setRecuperar(true)}>He olvidado mi contraseña</button><p className="nota-acceso">El acceso es por invitación. Si no tienes cuenta, pídela a la persona que administra la aplicación.</p></Marco>;
}
function SegundoFactor({ alTerminar, salir }: { alTerminar: () => void; salir: () => void }) {
  const [codigo, setCodigo] = useState('');
  return <Marco titulo="Verificación en dos pasos"><Formulario boton="Verificar" enviarlo={async () => { await publico('/acceso/segundo-factor', { codigo }); alTerminar(); }}><p className="texto">Escribe el código de seis cifras de tu aplicación de autenticación, o uno de tus códigos de recuperación.</p><Dato id="codigo" etiqueta="Código" autoComplete="one-time-code" autoFocus value={codigo} onChange={(e) => setCodigo(e.target.value)} /></Formulario><button type="button" className="enlace" onClick={salir}>Entrar con otra cuenta</button></Marco>;
}
export function ActivarFactor({ alTerminar, dentro }: { alTerminar: () => void; dentro?: boolean }) {
  const [p, setP] = useState<{ secreto: string; qr: string } | null>(null); const [error, setError] = useState(''); const [codigo, setCodigo] = useState(''); const [codigos, setCodigos] = useState<string[] | null>(null);
  useEffect(() => { publico('/acceso/segundo-factor/preparar', {}).then(setP, (e) => setError(mensajeDe(e))); }, []);
  const contenido = codigos ? <><p className="texto">El segundo factor está activo. Guarda estos códigos en un lugar seguro: cada uno sirve una sola vez si pierdes el teléfono. No se volverán a mostrar.</p><ul className="codigos">{codigos.map((c) => <li key={c}><code>{c}</code></li>)}</ul><div className="acciones"><Boton icono="copiar" onClick={() => void navigator.clipboard.writeText(codigos.join('\n'))}>Copiar códigos</Boton><Boton tipo="primario" onClick={alTerminar}>Los he guardado</Boton></div></>
    : error ? <p className="error-general" role="alert">{error}</p> : !p ? <Cargando texto="Preparando el código…" /> : <Formulario boton="Activar" enviarlo={async () => { setCodigos((await publico('/acceso/segundo-factor/activar', { codigo })).codigos); }}><p className="texto">Escanea el código con una aplicación de autenticación, como Microsoft Authenticator, Google Authenticator o 1Password, y escribe las seis cifras que muestra.</p><div className="qr"><img src={p.qr} width={180} height={180} alt="Código QR para la aplicación de autenticación" /><div><span>Si no puedes escanearlo, escribe esta clave:</span><code className="secreto">{p.secreto.match(/.{1,4}/g)!.join(' ')}</code></div></div><Dato id="codigo" etiqueta="Código de seis cifras" inputMode="numeric" autoComplete="one-time-code" value={codigo} onChange={(e) => setCodigo(e.target.value)} /></Formulario>;
  return dentro ? contenido : <Marco titulo={codigos ? 'Códigos de recuperación' : 'Activa la verificación en dos pasos'}>{!codigos && <p className="texto">Tu perfil administra la aplicación o valida importes, y por eso necesita un segundo factor.</p>}{contenido}</Marco>;
}
function Invitacion({ alTerminar }: { alTerminar: () => void }) {
  const [token] = useState(() => location.hash.slice(1)); const [d, setD] = useState<Fila | null>(null); const [error, setError] = useState(''); const [clave, setClave] = useState(''); const [otra, setOtra] = useState('');
  useEffect(() => { history.replaceState(null, '', '/invitacion'); if (!token) { setError('El enlace está incompleto. Ábrelo desde el mensaje original.'); return; } publico('/acceso/invitacion/comprobar', { token }).then(setD, (e) => setError(mensajeDe(e))); }, [token]);
  if (error) return <Marco titulo="Enlace no disponible"><p className="texto">{error}</p><button type="button" className="enlace" onClick={() => { navegar('/', { reemplazar: true }); alTerminar(); }}>Ir a iniciar sesión</button></Marco>; if (!d) return <Marco titulo="Comprobando el enlace"><Cargando texto="Un momento…" /></Marco>;
  return <Marco titulo={d.tipo === 'alta' ? `Te damos la bienvenida, ${d.nombre}` : 'Crea una contraseña nueva'}><Formulario boton={d.tipo === 'alta' ? 'Crear cuenta y entrar' : 'Guardar y entrar'} enviarlo={async () => { if (clave !== otra) throw new ErrorApi(422, 'Las contraseñas no coinciden.'); await publico('/acceso/invitacion/aceptar', { token, clave }); navegar('/', { reemplazar: true }); alTerminar(); }}>
    <p className="texto">Usa al menos 12 caracteres. Una frase de varias palabras es fácil de recordar y difícil de adivinar.</p><input type="email" value={d.correo} readOnly autoComplete="username" className="solo-lector" tabIndex={-1} aria-hidden="true" /><Dato id="clave" etiqueta="Contraseña" type="password" autoComplete="new-password" autoFocus value={clave} onChange={(e) => setClave(e.target.value)} /><Dato id="otra" etiqueta="Repite la contraseña" type="password" autoComplete="new-password" value={otra} onChange={(e) => setOtra(e.target.value)} aria-invalid={Boolean(otra) && otra !== clave} />{otra && otra !== clave && <p className="error-campo">Las contraseñas no coinciden.</p>}</Formulario></Marco>;
}
export function Acceso({ estado, comprobar }: { estado: { paso: string; correo?: boolean }; comprobar: () => void }) {
  if (location.pathname === '/invitacion' && location.hash.length > 1 || estado.paso === 'invitacion') return <Invitacion alTerminar={comprobar} />;
  const salir = () => void publico('/acceso/salir', {}).then(comprobar);
  if (estado.paso === 'segundo_factor') return <SegundoFactor alTerminar={comprobar} salir={salir} />; if (estado.paso === 'configurar_segundo_factor') return <ActivarFactor alTerminar={comprobar} />;
  return <Entrar alTerminar={comprobar} correoDisponible={Boolean(estado.correo)} />;
}
