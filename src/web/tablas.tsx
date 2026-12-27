import { useState, type ReactNode } from 'react';
import type { Mes } from '../shared/motor';
import { MESES_CORTOS } from '../shared/dominio';
import { enviar, leer, refrescar, type Fila } from './api';
import { Importe } from './contexto';
import { intentar } from './formulario';
import { Icono } from './iconos';
import { pedirMotivo } from './ui';

/** Suma que conserva «Sin dato» cuando no hay ningún importe. */
export const sumar = (l: Array<number | null | undefined>): number | null => { const x = l.filter((v): v is number => v !== null && v !== undefined); return x.length ? x.reduce((a, b) => a + b, 0) : null; };
export interface FilaMeses { nombre: ReactNode; clave: string; valores: Array<number | null>; clase?: string; signo?: boolean }
/** Tabla enero–diciembre con trimestres, total anual y acumulado al último cierre. */
export function TablaMensual({ filas, hasta, cerrado }: { filas: FilaMeses[]; hasta: number; cerrado: number }) {
  return <div className="marco-tabla" tabIndex={0} role="region" aria-label="Importes por mes"><table className="tabla mensual"><thead><tr><th>Concepto</th>{MESES_CORTOS.map((m, i) => [<th key={m} className={`d ${i < cerrado ? 'cerrado' : ''}`} title={i < cerrado ? 'Mes cerrado' : 'Mes abierto'}>{m}{i < cerrado && <Icono n="candado" t={10} />}</th>, i % 3 === 2 && <th key={`t${i}`} className="d trimestre">T{(i + 1) / 3}</th>])}<th className="d total">Año</th><th className="d total">{hasta ? `Ene–${MESES_CORTOS[hasta - 1]}` : 'Acum.'}</th></tr></thead>
    <tbody>{filas.map((f) => <tr key={f.clave} className={f.clase}><th scope="row">{f.nombre}</th>{f.valores.map((v, i) => [<td key={i} className={`d ${i < cerrado ? 'cerrado' : ''}`}><Importe v={v} vacio="—" signo={f.signo} /></td>, i % 3 === 2 && <td key={`t${i}`} className="d trimestre"><Importe v={sumar(f.valores.slice(i - 2, i + 1))} vacio="—" signo={f.signo} /></td>])}<td className="d total"><Importe v={sumar(f.valores)} vacio="—" signo={f.signo} /></td><td className="d total"><Importe v={hasta ? sumar(f.valores.slice(0, hasta)) : null} vacio="—" signo={f.signo} /></td></tr>)}</tbody></table></div>;
}
export const filasDeMeses = (m: Mes[]): FilaMeses[] => [
  { clave: 'original', nombre: 'Plan original', valores: m.map((x) => x.planOriginal), clase: 'suave' }, { clave: 'plan', nombre: 'Plan aprobado', valores: m.map((x) => x.plan) }, { clave: 'real', nombre: 'Real validado', valores: m.map((x) => (x.cerrado ? x.real : null)) }, { clave: 'declarado', nombre: 'Declarado sin validar', valores: m.map((x) => x.declarado), clase: 'suave' }, { clave: 'prevision', nombre: 'Previsión de meses abiertos', valores: m.map((x) => (x.cerrado ? null : x.prevision)) },
  { clave: 'total', nombre: 'Real + previsión', valores: m.map((x) => (x.cerrado ? x.real : x.prevision)), clase: 'fuerte' }, { clave: 'desviacion', nombre: 'Desviación frente al plan', signo: true, clase: 'fuerte', valores: m.map((x) => { const v = x.cerrado ? x.real : x.prevision; return v === null || x.plan === null ? null : v - x.plan; }) },
];
/** Abre un archivo privado mediante un enlace personal que caduca en un minuto. */
export async function abrirEvidencia(id: string) { await intentar(async () => { const { url } = await leer<{ url: string }>(`/evidencias/${id}/enlace`); const a = document.createElement('a'); a.href = url; a.download = ''; document.body.append(a); a.click(); a.remove(); }); }
export const EnlaceEvidencia = ({ id, nombre }: { id: string | null; nombre?: string | null }) => (id ? <button type="button" className="enlace" onClick={() => void abrirEvidencia(id)}><Icono n="enlace" t={12} />{nombre ?? 'Ver archivo'}</button> : <span className="sin-dato">Sin archivo</span>);
export async function resolverReales(ids: string[], decision: 'validado' | 'devuelto', descripcion: string): Promise<boolean> {
  let motivo: string | null = null; if (decision === 'devuelto') { motivo = (await pedirMotivo({ titulo: 'Devolver importe', texto: `${descripcion}. La persona que lo declaró recibirá tu explicación.`, boton: 'Devolver', peligro: true })) ?? null; if (!motivo) return false; }
  const ok = await intentar(() => enviar('POST', '/valores/resolver', { ids, decision, motivo }, { descripcion: 'Validación de reales' }), decision === 'validado' ? (ids.length === 1 ? 'Importe validado' : `${ids.length} importes validados`) : 'Importe devuelto'); refrescar(); return ok;
}
/** Selección múltiple para listas. */
export function useSeleccion() { const [s, setS] = useState<Set<string>>(new Set()); return { s, limpiar: () => setS(new Set()), alternar: (id: string) => setS((x) => { const n = new Set(x); if (!n.delete(id)) n.add(id); return n; }), todos: (ids: string[]) => setS((x) => (ids.every((i) => x.has(i)) ? new Set() : new Set(ids))), poner: (ids: string[]) => setS(new Set(ids)) }; }
export type { Fila };
