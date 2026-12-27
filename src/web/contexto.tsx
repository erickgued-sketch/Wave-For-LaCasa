import { createContext, useContext, type ReactNode } from 'react';
import type { Rol, TipoCatalogo } from '../shared/dominio';
import type { Reglas } from '../shared/motor';
import { euros, type Unidad } from '../shared/dinero';
import { crearAlmacen, enviar, type Fila } from './api';

export interface Yo {
  usuario: { id: string; nombre: string; correo: string; cargo: string | null; mfa: boolean }; roles: Array<{ rol: Rol; programa_id: string | null; frente_id: string | null; titular_id: string | null }>;
  organizacion: { nombre: string; ejercicio: number; fecha_inicio: string; dia_cierre: number; version: number } | null; hoy: string; programas: Fila[]; frentes: Fila[]; catalogos: Array<{ id: string; tipo: TipoCatalogo; codigo: string; nombre: string; activo: boolean; version: number }>;
  personas: Array<{ id: string; nombre: string; estado: string; cargo: string | null; roles: Rol[] }>; preferencias: Record<string, any>; vistas: Vista[]; avisos: number; reglas: Reglas & { requisitosOpcionales: string[] }; reglas_confirmadas: { desde: string; en: string } | null; ejercicios: number[]; revision: string;
}
export interface Vista { id: string; ambito: string; nombre: string; compartida: boolean; propia: boolean; configuracion: Fila }
const Contexto = createContext<Yo | null>(null);
export const ProveedorYo = ({ yo, children }: { yo: Yo; children: ReactNode }) => <Contexto.Provider value={yo}>{children}</Contexto.Provider>;

export function useYo() {
  const yo = useContext(Contexto)!; const rol = (...r: Rol[]) => yo.roles.some((x) => r.includes(x.rol)); const deGrupo = (...r: Rol[]) => yo.roles.some((x) => r.includes(x.rol) && !x.programa_id && !x.frente_id);
  const catalogo = (id: string | null | undefined) => { const c = id ? yo.catalogos.find((x) => x.id === id) : null; return c ? c.nombre : null; };
  return {
    ...yo, rol, deGrupo, catalogo, persona: (id: string | null | undefined) => (id ? yo.personas.find((p) => p.id === id)?.nombre ?? 'Persona no disponible' : 'Sin asignar'),
    frente: (id: string | null | undefined) => yo.frentes.find((f) => f.id === id)?.nombre ?? 'Sin frente', programa: (id: string | null | undefined) => yo.programas.find((f) => f.id === id)?.nombre ?? 'Sin programa',
    /** Frentes en los que la persona puede dar de alta iniciativas. */
    frentesAlta: yo.frentes.filter((f) => f.activo && yo.roles.some((r) => ['transformacion', 'lider_frente', 'responsable', 'direccion', 'finanzas'].includes(r.rol) && (r.frente_id ? r.frente_id === f.id : !r.programa_id || r.programa_id === f.programa_id))),
  };
}
export const guardarPreferencia = (clave: string, valor: unknown) => enviar('PUT', '/preferencias', { clave, valor }, { descripcion: 'Preferencia de pantalla' });

// --------------------------------------------------------- Unidad de importe
const guardada = (() => { try { return localStorage.getItem('lacasa.unidad') as Unidad | null; } catch { return null; } })();
export const unidad = crearAlmacen<Unidad>(guardada && ['eur', 'miles', 'millones'].includes(guardada) ? guardada : 'miles');
export function cambiarUnidad(u: Unidad) { unidad.poner(u); try { localStorage.setItem('lacasa.unidad', u); } catch { /* sin almacenamiento local */ } }
/** Importe en la unidad elegida. El valor exacto en euros queda en el texto emergente. */
export function Importe({ v, signo, vacio = 'Sin dato', simbolo = false, clase }: { v: number | null | undefined; signo?: boolean; vacio?: string; simbolo?: boolean; clase?: string }) {
  const u = unidad.usar(); if (v === null || v === undefined) return <span className="sin-dato">{vacio}</span>;
  return <span className={`num ${v < 0 ? 'negativo' : ''} ${clase ?? ''}`} title={euros(v, 'eur', { signo, exacto: true })}>{euros(v, u, { signo, simbolo })}</span>;
}
