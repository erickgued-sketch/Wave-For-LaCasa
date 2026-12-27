// Diálogos de decisión y acción, comunes a la ficha, el comité y las reuniones.
import { fecha } from '../../shared/dominio';
import { enviar, refrescar, type Fila } from '../api';
import { Importe, type useYo } from '../contexto';
import { abrirFormulario, guardarVersion, type CampoDef } from '../formulario';
import { notificar } from '../ui';

type Y = ReturnType<typeof useYo>;
export const ESTADOS_DECISION: Record<string, string> = { pendiente: 'Pendiente', tomada: 'Tomada', descartada: 'Descartada' };
export const ESTADOS_ACCION: Record<string, string> = { pendiente: 'Pendiente', en_curso: 'En curso', completada: 'Completada', cancelada: 'Cancelada' };
export interface Ambito { iniciativa_id?: string | null; programa_id?: string | null; frente_id?: string | null; reunion_id?: string | null }
const camposDecision: CampoDef[] = [{ clave: 'decision', etiqueta: 'Decisión que se necesita', tipo: 'area', obligatorio: true }, { clave: 'causa', etiqueta: 'Causa', tipo: 'area', obligatorio: true }, { clave: 'decisor_id', etiqueta: 'Persona que debe decidir', tipo: 'persona', obligatorio: true, ancho: 1 }, { clave: 'fecha_limite', etiqueta: 'Fecha límite', tipo: 'fecha', obligatorio: true, ancho: 1 }, { clave: 'expuesto_cts', etiqueta: 'Importe expuesto (€)', tipo: 'importe', ancho: 1, ayuda: 'EBITDA anual que depende de la decisión.' }];
const camposAccion: CampoDef[] = [{ clave: 'titulo', etiqueta: 'Acción', tipo: 'area', obligatorio: true }, { clave: 'responsable_id', etiqueta: 'Responsable', tipo: 'persona', obligatorio: true, ancho: 1 }, { clave: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', obligatorio: true, ancho: 1 }];
export async function nuevaDecision(a: Ambito, iniciativas?: Array<[string, string]>) {
  const c = iniciativas ? [{ clave: 'iniciativa_id', etiqueta: 'Iniciativa', tipo: 'opcion' as const, opciones: iniciativas, vacio: 'General de la reunión', ancho: 2 as const }, ...camposDecision] : camposDecision;
  if (await abrirFormulario('Nueva decisión', c, (v) => enviar('POST', '/decisiones', { ...a, ...v }), { boton: 'Registrar decisión' })) { notificar('Decisión registrada'); refrescar(); }
}
export async function nuevaAccion(a: Ambito & { hito_id?: string; decision_id?: string }, iniciativas?: Array<[string, string]>) {
  const c = iniciativas ? [{ clave: 'iniciativa_id', etiqueta: 'Iniciativa', tipo: 'opcion' as const, opciones: iniciativas, vacio: 'General de la reunión', ancho: 2 as const }, ...camposAccion] : camposAccion;
  if (await abrirFormulario('Nueva acción', c, (v) => enviar('POST', '/acciones', { ...a, ...v }), { boton: 'Crear acción' })) { notificar('Acción creada'); refrescar(); }
}
const etiquetas = (l: CampoDef[]) => Object.fromEntries(l.map((c) => [c.clave, c]));
const cambiosDe = (v: Fila, d: Fila) => Object.fromEntries(Object.entries(v).filter(([k, x]) => (x ?? null) !== (d[k] ?? null)));
export async function DialogoDecision(d: Fila, y: Y) {
  const c: CampoDef[] = [{ clave: 'estado', etiqueta: 'Estado', tipo: 'opcion', opciones: Object.entries(ESTADOS_DECISION), obligatorio: true, ancho: 1 }, ...camposDecision.filter((x) => x.clave === 'expuesto_cts'), { clave: 'resolucion', etiqueta: 'Decisión adoptada', tipo: 'area', obligatorio: true, mostrar: (v) => v.estado !== 'pendiente' }, ...camposDecision.filter((x) => x.clave !== 'expuesto_cts')];
  const ok = await abrirFormulario('Decisión', c, async (v) => { const cambios = cambiosDe(v, d); if (Object.keys(cambios).length) await guardarVersion(`/decisiones/${d.id}`, d.version, cambios, etiquetas(c), { descripcion: 'Decisión' }); return true; },
    { inicial: d, intro: <>{d.codigo && <><strong>{d.codigo}</strong> · {d.titulo ?? d.iniciativa}. </>}Solicitada a {y.persona(d.decisor_id)} para el {fecha(d.fecha_limite)}. Importe expuesto: <Importe v={d.expuesto_cts} simbolo />.</> }); if (ok) { notificar('Decisión actualizada'); refrescar(); }
}
export async function DialogoAccion(a: Fila) {
  const c: CampoDef[] = [{ clave: 'estado', etiqueta: 'Estado', tipo: 'opcion', opciones: Object.entries(ESTADOS_ACCION), obligatorio: true, ancho: 1 }, { clave: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', obligatorio: true, ancho: 1 }, { clave: 'comentario', etiqueta: 'Comentario', tipo: 'area' }, ...camposAccion.filter((x) => x.clave !== 'fecha')];
  const ok = await abrirFormulario('Acción', c, async (v) => { const cambios = cambiosDe(v, a); if (Object.keys(cambios).length) await guardarVersion(`/acciones/${a.id}`, a.version, cambios, etiquetas(c), { descripcion: 'Acción' }); return true; }, { inicial: a }); if (ok) { notificar('Acción actualizada'); refrescar(); }
}
export { cambiosDe, etiquetas };
