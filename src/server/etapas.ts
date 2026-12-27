import { CONCEPTOS, entraEnEbitda, ROLES, type Etapa, type Rol } from '../shared/dominio';
import { evaluarEtapa, type DatosEtapa, type Devolucion, type Requisito } from '../shared/etapas';
import { tramo } from '../shared/dinero';
import { ErrorApp, type Fila, type Tx } from './bd';
import { aHito, leerValores, type ReglasVigentes } from './cartera';

export async function datosEtapa(tx: Tx, i: Fila): Promise<DatosEtapa> {
  const cerrados = await tx.q(`SELECT ejercicio, mes FROM periodos WHERE estado = 'cerrado' ORDER BY ejercicio DESC, mes DESC LIMIT 12`);
  const actual = (await tx.uno('SELECT coalesce((SELECT ejercicio FROM organizacion), extract(year FROM hoy())::int) AS e'))!.e as number;
  const ejercicios = [...new Set<number>([actual, ...cerrados.map((c) => c.ejercicio as number)])];
  const atribuidos = (await Promise.all(ejercicios.map(async (e) => (await leerValores(tx, e)).filter((v) => v.iniciativaId === i.id).map((v) => ({ ...v, ejercicio: e }))))).flat();
  const propias = await tx.q('SELECT * FROM lineas_impacto WHERE iniciativa_id = $1 AND activa', [i.id]);
  const planes = await tx.q(`SELECT linea_id, ejercicio, mes FROM (SELECT DISTINCT ON (linea_id, ejercicio, mes) linea_id, ejercicio, mes, importe_cts FROM valores_impacto WHERE iniciativa_id = $1 AND escenario = 'plan' ORDER BY linea_id, ejercicio, mes, version DESC) x WHERE importe_cts IS NOT NULL`, [i.id]);
  const lineas: DatosEtapa['lineas'] = propias.map((l) => {
    const p: Record<number, number[]> = {}; for (const x of planes) if (x.linea_id === l.id) (p[x.ejercicio] ??= []).push(x.mes);
    return { id: l.id, concepto: l.concepto, enEbitda: l.en_ebitda, clave: l.clave_atribucion, propia: true, planes: p };
  });
  for (const v of atribuidos.filter((x) => x.origenId !== i.id && (x.medida === 'plan' || x.medida === 'plan_borrador'))) {
    let l = lineas.find((x) => x.id === v.lineaId); if (!l) { l = { id: v.lineaId, concepto: v.concepto, enEbitda: v.enEbitda, clave: v.clave, propia: false, planes: {} }; lineas.push(l); }
    const m = (l.planes[v.ejercicio] ??= []); if (!m.includes(v.mes)) m.push(v.mes);
  }
  const caso = await tx.uno('SELECT * FROM casos_negocio WHERE iniciativa_id = $1 ORDER BY version DESC LIMIT 1', [i.id]);
  return {
    titulo: i.titulo, problema: i.problema, resultadoEsperado: i.resultado_esperado, alcance: i.alcance, indicadorInicial: i.indicador_inicial, dependencias: i.dependencias, frenteId: i.frente_id, responsableId: i.responsable_id, sostenimientoId: i.sostenimiento_id,
    fechaAnalisis: i.fecha_analisis, estimacionCts: i.estimacion_cts, tipoBeneficio: i.tipo_beneficio,
    caso: caso ? { lineaBase: caso.linea_base, fuente: caso.fuente, hipotesis: caso.hipotesis, plantilla: caso.plantilla, impactoNetoCts: caso.impacto_neto_cts, costesAdicionalesCts: caso.costes_adicionales_cts, costeImplantacionCts: caso.coste_implantacion_cts, solapamientosRevisados: caso.solapamientos_revisados } : null,
    lineas, hitos: (await tx.q('SELECT * FROM hitos WHERE iniciativa_id = $1 AND eliminado_en IS NULL ORDER BY fecha_comprometida NULLS LAST, titulo', [i.id])).map(aHito),
    riesgos: (await tx.uno('SELECT count(*)::int AS n FROM riesgos WHERE iniciativa_id = $1', [i.id]))!.n,
    indicadores: (await tx.q('SELECT i.*, (SELECT count(DISTINCT fecha)::int FROM indicadores_valores v WHERE v.indicador_id = i.id) AS valores FROM indicadores i WHERE i.iniciativa_id = $1 AND i.eliminado_en IS NULL', [i.id])).map((x) => ({ nombre: x.nombre, base: x.base, objetivo: x.objetivo, origen: x.origen, valores: x.valores })),
    evidencias: (await tx.q('SELECT tipo, estado, hito_id FROM evidencias WHERE iniciativa_id = $1', [i.id])).map((e) => ({ tipo: e.tipo, estado: e.estado, hitoId: e.hito_id })),
    cierres: cerrados.map((c) => {
      let recurrente: number | null = null; let puntual: number | null = null;
      for (const v of atribuidos) if (v.medida === 'real' && v.ejercicio === c.ejercicio && v.mes === c.mes && entraEnEbitda(v.concepto, v.enEbitda)) {
        const x = CONCEPTOS[v.concepto].signo * tramo(v.importeCts, v.desdePb, v.hastaPb);
        if (CONCEPTOS[v.concepto].recurrente) recurrente = (recurrente ?? 0) + x; else puntual = (puntual ?? 0) + x;
      }
      return { ejercicio: c.ejercicio, mes: c.mes, recurrenteCts: recurrente, puntualCts: puntual };
    }),
  };
}

export async function devolucionVigente(tx: Tx, i: Fila, destino: number): Promise<Devolucion | null> {
  const s = await tx.uno(`SELECT * FROM solicitudes WHERE iniciativa_id = $1 AND tipo = 'etapa' AND etapa_destino = $2 ORDER BY creado_en DESC LIMIT 1`, [i.id, destino]);
  if (s?.estado !== 'devuelta' || s.version_contenido !== i.version_contenido) return null;
  const nuevas = await tx.uno('SELECT 1 FROM evidencias WHERE iniciativa_id = $1 AND (subido_en > $2 OR revisado_en > $2) LIMIT 1', [i.id, s.resuelto_en]);
  return nuevas ? null : { claves: s.requisitos_devueltos, motivo: s.motivo_resolucion };
}
export async function requisitos(tx: Tx, i: Fila, reglas: ReglasVigentes, destino: Etapa, datos?: DatosEtapa): Promise<Requisito[]> {
  return evaluarEtapa(datos ?? await datosEtapa(tx, i), destino, reglas, destino === i.etapa + 1 ? await devolucionVigente(tx, i, destino) : null);
}

export interface Aprobadores { rol: string; personas: string[] }
/** Personas que pueden firmar cada rol, sin contar a quien solicita ni a la persona responsable. */
export async function aprobadores(tx: Tx, i: Pick<Fila, 'programa_id' | 'frente_id' | 'responsable_id'>, firmas: string[], solicitante: string | null): Promise<Aprobadores[]> {
  const l: Aprobadores[] = [];
  for (const rol of firmas) l.push({ rol, personas: (await tx.q('SELECT p AS id FROM personas_con_rol($1, $2, $3) p', [rol, i.programa_id, i.frente_id])).map((x) => x.id as string).filter((p) => p !== solicitante && p !== i.responsable_id) });
  return l;
}
/** Comprueba que hay una persona distinta para cada firma. Devuelve la explicación si falta alguien. */
export function faltaAprobador(l: Aprobadores[]): string | null {
  const vacio = l.find((x) => !x.personas.length);
  if (vacio) return `Falta una persona con el rol «${ROLES[vacio.rol as Rol].nombre}» en este ámbito que no sea quien solicita ni la responsable de la iniciativa. Pide a Administración que la invite, le asigne el rol o registre una suplencia.`;
  const asignar = (n: number, usados: Set<string>): boolean => n === l.length || l[n]!.personas.some((p) => !usados.has(p) && asignar(n + 1, new Set([...usados, p])));
  return asignar(0, new Set()) ? null : `Las firmas de ${l.map((x) => ROLES[x.rol as Rol].nombre).join(' y ')} recaen en la misma persona y deben ser personas distintas. Pide a Administración que asigne otra persona a uno de los roles.`;
}
export async function iniciativaPorId(tx: Tx, id: string): Promise<Fila> {
  const i = await tx.uno('SELECT * FROM iniciativas WHERE id = $1', [id]);
  if (!i) throw new ErrorApp(404, 'No se encuentra la iniciativa o no tienes acceso.');
  return i;
}
