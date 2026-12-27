import { useEffect } from 'react';
import { useYo } from '../contexto';
import { enlace, navegar } from '../rutas';
import { Vacio } from '../ui';
import { Auditoria, Supervision } from './control';
import { Equipo } from './equipo';
import { Estructura, Organizacion } from './estructura';
import { Objetivos, ReglasCalculo } from './objetivos';
import { PuestaEnMarcha } from './puesta';

export const SECCIONES_ADMIN: Record<string, { nombre: string; roles: Array<'administrador' | 'transformacion' | 'finanzas'> }> = { 'puesta-en-marcha': { nombre: 'Puesta en marcha', roles: ['administrador', 'transformacion', 'finanzas'] }, organizacion: { nombre: 'Organización', roles: ['administrador'] }, estructura: { nombre: 'Programas, frentes y catálogos', roles: ['administrador'] }, equipo: { nombre: 'Equipo y permisos', roles: ['administrador'] }, objetivos: { nombre: 'Objetivos', roles: ['transformacion', 'finanzas'] }, reglas: { nombre: 'Reglas de cálculo y firma', roles: ['administrador', 'transformacion', 'finanzas'] }, auditoria: { nombre: 'Auditoría', roles: ['administrador', 'transformacion', 'finanzas'] }, supervision: { nombre: 'Supervisión', roles: ['administrador'] } };
export default function Administracion({ seccion }: { seccion: string }) {
  const y = useYo(); const permitidas = Object.entries(SECCIONES_ADMIN).filter(([, s]) => s.roles.some((r) => (r === 'administrador' ? y.rol(r) : y.deGrupo(r)))); const s = permitidas.some(([k]) => k === seccion) ? seccion : ''; useEffect(() => { if (!s && permitidas[0] && !(seccion in SECCIONES_ADMIN)) navegar(`/administracion/${permitidas[0][0]}`, { reemplazar: true }); }, [seccion]);
  if (!permitidas.length) return <Vacio titulo="No tienes acceso a la administración">La gestiona el perfil de administración. Transformación y Finanzas de Grupo acceden a objetivos y reglas.</Vacio>;
  const pantalla = { 'puesta-en-marcha': <PuestaEnMarcha />, organizacion: <Organizacion />, estructura: <Estructura />, equipo: <Equipo />, objetivos: <Objetivos />, reglas: <ReglasCalculo />, auditoria: <Auditoria />, supervision: <Supervision /> }[s];
  return <div className="pagina con-lateral"><nav className="lateral" aria-label="Administración">{permitidas.map(([k, x]) => <a key={k} {...enlace(`/administracion/${k}`)} className={k === s ? 'activa' : ''} aria-current={k === s ? 'page' : undefined}>{x.nombre}</a>)}</nav><div className="principal-lateral">{pantalla ?? <Vacio titulo="Esta sección no está disponible para tu perfil" />}</div></div>;
}
