// Altas disponibles desde cualquier pantalla.
import { ROLES } from '../shared/dominio';
import { enviar, refrescar, type Fila } from './api';
import type { useYo } from './contexto';
import { abrirFormulario, type CampoDef } from './formulario';
import { abrirFicha, navegar } from './rutas';
import { notificar } from './ui';

type Y = ReturnType<typeof useYo>;
export async function crearIniciativa(y: Y, inicial: Fila = {}) {
  const i = await abrirFormulario('Nueva iniciativa', [
    { clave: 'titulo', etiqueta: 'Título', obligatorio: true, ayuda: 'Una frase que diga qué va a cambiar.' }, { clave: 'frente_id', etiqueta: 'Frente contable principal', tipo: 'opcion', obligatorio: true, opciones: y.frentesAlta.map((f) => [f.id, y.programas.length > 1 ? `${f.nombre} · ${y.programa(f.programa_id)}` : f.nombre]), ancho: 1 },
    { clave: 'responsable_id', etiqueta: 'Responsable', tipo: 'persona', ancho: 1, ayuda: 'Puedes asignarlo más adelante.' }, { clave: 'problema', etiqueta: 'Problema que resuelve', tipo: 'area' }, { clave: 'resultado_esperado', etiqueta: 'Resultado esperado', tipo: 'area' },
    { clave: 'tipo_beneficio', etiqueta: 'Tipo de beneficio', tipo: 'opcion', vacio: 'Recurrente', opciones: [['puntual', 'Puntual'], ['no_financiero', 'No financiero']], ancho: 1 }, { clave: 'fecha_analisis', etiqueta: 'Fecha prevista de análisis', tipo: 'fecha', ancho: 1 },
  ], (v) => enviar('POST', '/iniciativas', Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null)), { descripcion: 'Alta de iniciativa' }), { inicial: { frente_id: y.frentesAlta.length === 1 ? y.frentesAlta[0]!.id : null, responsable_id: y.rol('responsable') ? y.usuario.id : null, ...inicial }, boton: 'Crear iniciativa', intro: 'El identificador se asigna automáticamente al guardar. La iniciativa nace en L0 · Idea.' });
  if (i) { notificar(`${i.codigo} creada`); refrescar(); abrirFicha(i.codigo, 'requisitos'); }
}
export async function crearReunion(y: Y) {
  const grupo = y.deGrupo('transformacion'); const frentes = y.frentes.filter((f) => f.activo && y.roles.some((r) => (r.rol === 'transformacion' || r.rol === 'lider_frente') && (r.frente_id ? r.frente_id === f.id : !r.programa_id || r.programa_id === f.programa_id)));
  const r = await abrirFormulario('Preparar reunión', [{ clave: 'frente_id', etiqueta: 'Ámbito', tipo: 'opcion', opciones: frentes.map((f) => [f.id, f.nombre]), vacio: grupo ? 'Toda la cartera' : 'Elige un frente', obligatorio: !grupo, ancho: 1 }, { clave: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', obligatorio: true, min: y.hoy, ancho: 1 }, { clave: 'titulo', etiqueta: 'Título', ayuda: 'Si lo dejas vacío se usará el ámbito de la reunión.' }] satisfies CampoDef[],
    (v) => enviar('POST', '/reuniones', { frente_id: v.frente_id, programa_id: frentes.find((f) => f.id === v.frente_id)?.programa_id ?? null, fecha: v.fecha, titulo: v.titulo ?? `Seguimiento semanal · ${frentes.find((f) => f.id === v.frente_id)?.nombre ?? 'Cartera'}` }), { inicial: { fecha: y.hoy }, boton: 'Preparar agenda', ancho: 520 });
  if (r) { refrescar(); navegar(`/reuniones/${r.id}`); }
}
export const nombreRol = (r: string) => ROLES[r as keyof typeof ROLES]?.nombre ?? r;
