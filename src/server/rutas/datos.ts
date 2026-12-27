import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { FILTROS_LISTA, ESTADOS_SEMANALES, leerFiltros, normalizar } from '../../shared/cartera';
import { escribirCsv, importeCsv, leerCsv, PLANTILLAS_CSV, type Celda, type FilaAnalizada, type TipoImportacion } from '../../shared/csv';
import { aCentimos, tramo } from '../../shared/dinero';
import { CONCEPTOS, MESES, SEMAFOROS, SITUACIONES, TIPOS_BENEFICIO, TIPOS_CATALOGO, entraEnEbitda, fecha, fechaHora, type Concepto } from '../../shared/dominio';
import { cumpleCuando } from '../../shared/hitos';
import { ErrorApp, traducirError, type Fila, type Tx } from '../bd';
import { cargarCartera, detalleValores } from '../cartera';
import { insertar, type Ruta } from '../contexto';
import { sha256 } from '../seguridad';
import { insertarIniciativa } from './iniciativas';

const tipoZ = z.enum(['iniciativas', 'hitos', 'impactos']);
const importacion = z.object({ tipo: tipoZ, archivo: z.string().max(200), contenido: z.string().max(4_500_000), mapeo: z.record(z.string(), z.number().int().min(0).max(200)).optional() }).strict();
const igual = (a: string, b: string) => normalizar(a).replace(/[^a-z0-9]/g, '') === normalizar(b).replace(/[^a-z0-9]/g, '');

function fechaDe(v: string): string {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v) ?? null; const iso = m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : v;
  if (!z.iso.date().safeParse(iso).success) throw new ErrorApp(422, `La fecha «${v}» no es válida. Usa día/mes/año.`);
  return iso;
}
function siNo(v: string): boolean { const n = normalizar(v); if (['si', 's', '1', 'verdadero', 'x'].includes(n)) return true; if (['no', 'n', '0', 'falso'].includes(n)) return false; throw new ErrorApp(422, `«${v}» debe ser Sí o No.`); }
function importe(v: string): number { try { return aCentimos(v); } catch (e) { throw new ErrorApp(422, (e as Error).message); } }

interface Contexto { tx: Tx; usuario: string; programas: Fila[]; frentes: Fila[]; catalogos: Fila[]; personas: Map<string, string>; vistos: Set<string>; lineas: Map<string, string> }
async function preparar(tx: Tx, usuario: string): Promise<Contexto> {
  return { tx, usuario, programas: await tx.q('SELECT * FROM programas WHERE activo'), frentes: await tx.q('SELECT * FROM frentes WHERE activo'), catalogos: await tx.q('SELECT * FROM catalogos WHERE activo'), personas: new Map((await tx.q(`SELECT lower(correo) AS c, id FROM usuarios WHERE estado <> 'desactivado'`)).map((u) => [u.c as string, u.id as string])), vistos: new Set(), lineas: new Map() };
}
const catalogo = (c: Contexto, tipo: string, v: string | undefined) => { if (!v) return null; const l = c.catalogos.filter((x) => x.tipo === tipo && (igual(x.codigo, v) || igual(x.nombre, v))); if (l.length !== 1) throw new ErrorApp(422, `«${v}» no está en el catálogo de ${TIPOS_CATALOGO[tipo as keyof typeof TIPOS_CATALOGO].toLowerCase()}.`); return l[0]!.id as string; };
const persona = (c: Contexto, v: string | undefined) => { if (!v) return null; const p = c.personas.get(v.toLowerCase()); if (!p) throw new ErrorApp(422, `No hay ninguna cuenta con el correo ${v}.`); return p; };
async function iniciativaDe(c: Contexto, v: string): Promise<Fila> { const i = await c.tx.uno('SELECT * FROM iniciativas WHERE codigo = upper($1) OR referencia_externa = $1', [v]); if (!i) throw new ErrorApp(422, `No se encuentra la iniciativa «${v}» o no tienes acceso.`); return i; }
const unaVez = (c: Contexto, k: string, que: string) => { if (c.vistos.has(k)) throw new ErrorApp(422, `${que} aparece dos veces en el archivo.`); c.vistos.add(k); };

async function procesarFila(c: Contexto, tipo: TipoImportacion, d: Record<string, string>): Promise<Pick<FilaAnalizada, 'estado' | 'resumen'>> {
  const falta = PLANTILLAS_CSV[tipo].columnas.filter((x) => x.obligatoria && !d[x.clave]); if (falta.length) throw new ErrorApp(422, `Falta ${falta.map((x) => `«${x.nombre}»`).join(', ')}.`);
  const { tx } = c;
  if (tipo === 'iniciativas') {
    unaVez(c, d.referencia_externa!, 'La referencia'); const resumen = `${d.referencia_externa} · ${d.titulo}`;
    if (await tx.uno('SELECT 1 FROM iniciativas WHERE referencia_externa = $1', [d.referencia_externa])) return { estado: 'repetida', resumen };
    const p = c.programas.filter((x) => igual(x.codigo, d.programa!) || igual(x.nombre, d.programa!)); if (p.length !== 1) throw new ErrorApp(422, `No existe el programa «${d.programa}».`);
    const f = c.frentes.filter((x) => x.programa_id === p[0]!.id && igual(x.nombre, d.frente!)); if (f.length !== 1) throw new ErrorApp(422, `No existe el frente «${d.frente}» en ese programa.`);
    const t = d.tipo_beneficio ? Object.entries(TIPOS_BENEFICIO).find(([, n]) => igual(n, d.tipo_beneficio!))?.[0] : 'recurrente'; if (!t) throw new ErrorApp(422, `«${d.tipo_beneficio}» no es un tipo de beneficio.`);
    if (d.titulo!.length < 3 || d.titulo!.length > 200) throw new ErrorApp(422, 'El título debe tener entre 3 y 200 caracteres.');
    await insertarIniciativa(tx, c.usuario, {
      referencia_externa: d.referencia_externa, titulo: d.titulo!, frente_id: f[0]!.id, problema: d.problema || null, resultado_esperado: d.resultado_esperado || null, propuesta: d.propuesta || null, alcance: d.alcance || null, exclusiones: d.exclusiones || null, indicador_inicial: d.indicador_inicial || null,
      tipo_beneficio: t, estimacion_cts: d.estimacion ? importe(d.estimacion) : null, responsable_id: persona(c, d.responsable), patrocinador_id: persona(c, d.patrocinador), fecha_analisis: d.fecha_analisis ? fechaDe(d.fecha_analisis) : null, fecha_inicio: d.fecha_inicio ? fechaDe(d.fecha_inicio) : null, fecha_fin: d.fecha_fin ? fechaDe(d.fecha_fin) : null,
      pais_id: catalogo(c, 'pais', d.pais), centro_id: catalogo(c, 'centro', d.centro), marca_id: catalogo(c, 'marca', d.marca), canal_id: catalogo(c, 'canal', d.canal), etiquetas: (d.etiquetas ?? '').split(',').map((x) => x.trim()).filter(Boolean),
    });
    return { estado: 'nueva', resumen };
  }
  const i = await iniciativaDe(c, d.iniciativa!);
  if (tipo === 'hitos') {
    unaVez(c, `${i.id}|${d.referencia_externa}`, 'La referencia del hito'); const resumen = `${i.codigo} · ${d.titulo}`;
    if (await tx.uno('SELECT 1 FROM hitos WHERE iniciativa_id = $1 AND referencia_externa = $2', [i.id, d.referencia_externa])) return { estado: 'repetida', resumen };
    const peso = d.peso ? Number(d.peso.replace(',', '.')) : null; if (peso !== null && !(peso >= 0 && peso <= 9999)) throw new ErrorApp(422, 'El peso no es válido.');
    const f = { fecha_inicio: d.fecha_inicio ? fechaDe(d.fecha_inicio) : null, fecha_comprometida: d.fecha_comprometida ? fechaDe(d.fecha_comprometida) : null, fecha_prevista: d.fecha_prevista ? fechaDe(d.fecha_prevista) : null };
    if (f.fecha_inicio && f.fecha_comprometida && f.fecha_comprometida < f.fecha_inicio) throw new ErrorApp(422, 'La fecha comprometida es anterior al inicio.');
    await insertar(tx, 'hitos', { iniciativa_id: i.id, referencia_externa: d.referencia_externa, titulo: d.titulo, ...f, responsable_id: persona(c, d.responsable), peso, critico: d.critico ? siNo(d.critico) : false, imprescindible: d.imprescindible ? siNo(d.imprescindible) : true });
    return { estado: 'nueva', resumen };
  }
  const concepto = (Object.entries(CONCEPTOS).find(([k, x]) => igual(k, d.concepto!) || igual(x.nombre, d.concepto!))?.[0] ?? null) as Concepto | null; if (!concepto) throw new ErrorApp(422, `«${d.concepto}» no es un concepto de impacto.`);
  const escenario = ({ plan: 'plan', prevision: 'prevision', real: 'real' } as Record<string, string>)[normalizar(d.escenario!)]; if (!escenario) throw new ErrorApp(422, `«${d.escenario}» no es un escenario. Usa Plan, Previsión o Real.`);
  const mes = /^\d+$/.test(d.mes!) ? Number(d.mes) : MESES.findIndex((m) => normalizar(m).startsWith(normalizar(d.mes!).slice(0, 3))) + 1; const ejercicio = Number(d.ejercicio);
  if (!(mes >= 1 && mes <= 12) || !(ejercicio >= 2000 && ejercicio <= 2100)) throw new ErrorApp(422, 'El ejercicio o el mes no son válidos.');
  const dim = { concepto, centro_id: catalogo(c, 'centro', d.centro), sociedad_id: catalogo(c, 'sociedad', d.sociedad), cuenta_id: catalogo(c, 'cuenta', d.cuenta), centro_coste_id: catalogo(c, 'centro_coste', d.centro_coste), clave_atribucion: d.clave_atribucion?.trim().replace(/\s+/g, ' ').toUpperCase() || null };
  const kl = `${i.id}|${Object.values(dim).join('|')}`; unaVez(c, `${kl}|${ejercicio}|${mes}|${escenario}`, 'El mismo importe'); const cts = importe(d.importe!); const resumen = `${i.codigo} · ${CONCEPTOS[concepto].nombre} · ${escenario} · ${MESES[mes - 1]} ${ejercicio}`;
  let linea = c.lineas.get(kl) ?? (await tx.uno(`SELECT id FROM lineas_impacto WHERE activa AND iniciativa_id = $1 AND concepto = $2 AND centro_id IS NOT DISTINCT FROM $3 AND sociedad_id IS NOT DISTINCT FROM $4 AND cuenta_id IS NOT DISTINCT FROM $5 AND centro_coste_id IS NOT DISTINCT FROM $6 AND clave_atribucion IS NOT DISTINCT FROM $7`, [i.id, ...Object.values(dim)]))?.id;
  linea ??= await insertar(tx, 'lineas_impacto', { ...dim, iniciativa_id: i.id }); 
  const previo = await tx.uno('SELECT version, importe_cts, estado FROM valores_impacto WHERE linea_id = $1 AND ejercicio = $2 AND mes = $3 AND escenario = $4 ORDER BY version DESC LIMIT 1', [linea, ejercicio, mes, escenario]);
  if (previo && previo.importe_cts === cts && previo.estado !== 'devuelto') { c.lineas.set(kl, linea!); return { estado: 'repetida', resumen }; }
  await tx.q(`INSERT INTO valores_impacto (linea_id, iniciativa_id, ejercicio, mes, escenario, version, importe_cts, estado, motivo, referencia_origen, fecha_corte, creado_por) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, hoy(), $11)`,
    [linea, i.id, ejercicio, mes, escenario, (previo?.version ?? 0) + 1, cts, escenario === 'plan' ? 'borrador' : escenario === 'prevision' ? 'vigente' : 'declarado', d.motivo || null, d.referencia_origen || null, c.usuario]);
  c.lineas.set(kl, linea!); return { estado: previo ? 'cambio' : 'nueva', resumen };
}

function interpretar(b: z.output<typeof importacion>) {
  let filas: string[][]; try { filas = leerCsv(b.contenido); } catch (e) { throw new ErrorApp(422, (e as Error).message); }
  if (filas.length < 1) throw new ErrorApp(422, 'El archivo está vacío.'); if (b.contenido.includes('\uFFFD')) throw new ErrorApp(422, 'El archivo no está en UTF-8. Guárdalo como «CSV UTF-8».');
  const cabecera = filas[0]!.map((x) => x.trim()); if (filas.length > 5001) throw new ErrorApp(422, 'El máximo es de 5.000 filas por archivo.');
  const mapeo = b.mapeo ?? Object.fromEntries(PLANTILLAS_CSV[b.tipo].columnas.flatMap((c) => { const n = cabecera.findIndex((x) => igual(x, c.nombre) || igual(x, c.clave)); return n >= 0 ? [[c.clave, n]] : []; }));
  const validas = new Set(PLANTILLAS_CSV[b.tipo].columnas.map((c) => c.clave));
  return { cabecera, mapeo, filas: filas.slice(1).map((f) => Object.fromEntries(Object.entries(mapeo).filter(([k]) => validas.has(k)).map(([k, n]) => [k, (f[n as number] ?? '').trim().replace(/^'(?=[=+\-@])/, '')]))) };
}
/** Ejecuta las filas con las mismas reglas que la aplicación. La vista previa se deshace siempre. */
async function ejecutar(tx: Tx, usuario: string, tipo: TipoImportacion, filas: Array<Record<string, string>>, definitivo: boolean): Promise<FilaAnalizada[]> {
  const c = await preparar(tx, usuario); const l: FilaAnalizada[] = [];
  if (!definitivo) await tx.q(`SELECT set_config('app.simulacion', 'si', true)`);
  await tx.q('SAVEPOINT importacion');
  for (const [n, d] of filas.entries()) {
    await tx.q('SAVEPOINT fila');
    try { l.push({ fila: n + 2, errores: [], ...(await procesarFila(c, tipo, d)) }); await tx.q('RELEASE SAVEPOINT fila'); }
    catch (e) { const t = traducirError(e); if (!t || t.estado >= 500) throw e; await tx.q('ROLLBACK TO SAVEPOINT fila'); l.push({ fila: n + 2, estado: 'error', resumen: d.titulo ?? d.iniciativa ?? '', errores: [t.message] }); }
  }
  if (!definitivo) { await tx.q('ROLLBACK TO SAVEPOINT importacion'); await tx.q(`SELECT set_config('app.simulacion', '', true)`); }
  return l;
}

const alcance = (f: ReturnType<typeof leerFiltros>, q: Record<string, string | undefined>) => { const n = FILTROS_LISTA.filter((k) => f[k]?.length).length + [f.q, f.tipo, f.mias, q.medida, q.mes, q.cuando].filter(Boolean).length; return n ? `Filtrado (${n} ${n === 1 ? 'filtro' : 'filtros'})` : 'Todo el alcance autorizado'; };

export function rutasDatos(ruta: Ruta) {
  ruta('POST', '/importar/analizar', { cuerpo: importacion }, async ({ tx, usuario, cuerpo: b }) => {
    const x = interpretar(b); const faltan = PLANTILLAS_CSV[b.tipo].columnas.filter((c) => c.obligatoria && x.mapeo[c.clave] === undefined).map((c) => c.nombre);
    if (faltan.length) return { cabecera: x.cabecera, mapeo: x.mapeo, faltan, filas: [], resumen: null };
    const filas = await ejecutar(tx, usuario, b.tipo, x.filas, false); return { cabecera: x.cabecera, mapeo: x.mapeo, faltan: [], filas, resumen: contar(filas) };
  });
  ruta('POST', '/importar/aplicar', { cuerpo: importacion }, async ({ tx, usuario, cuerpo: b }) => {
    const x = interpretar(b); let filas = await ejecutar(tx, usuario, b.tipo, x.filas, false);
    // Todo o nada: si una sola fila falla, no se guarda ninguna.
    if (filas.some((f) => f.estado === 'error')) throw new ErrorApp(422, 'El archivo tiene errores. No se ha guardado ninguna fila.', { filas: filas.filter((f) => f.estado === 'error') }, 'importacion');
    filas = await ejecutar(tx, usuario, b.tipo, x.filas, true); if (filas.some((f) => f.estado === 'error')) throw new ErrorApp(409, 'Los datos cambiaron durante la importación. No se ha guardado ninguna fila. Repite la vista previa.', undefined, 'conflicto');
    const resumen = contar(filas); await insertar(tx, 'importaciones', { tipo: b.tipo, archivo: b.archivo, sha256: sha256(Buffer.from(b.contenido)), mapeo: JSON.stringify(x.mapeo), resumen: JSON.stringify(resumen), usuario_id: usuario });
    return { resumen, filas };
  });
  ruta('GET', '/importaciones', {}, async ({ tx }) => tx.q('SELECT id, tipo, archivo, resumen, usuario_id, creado_en FROM importaciones ORDER BY creado_en DESC LIMIT 50'));

  const enviar = (res: FastifyReply, nombre: string, filas: Celda[][]) => { res.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${nombre}.csv"`); return escribirCsv(filas); };
  ruta('GET', '/plantillas/:tipo', {}, async ({ params, res }) => { const t = tipoZ.safeParse(params.tipo); if (!t.success) throw new ErrorApp(404, 'La plantilla no existe.'); return enviar(res, `plantilla-${t.data}`, [PLANTILLAS_CSV[t.data].columnas.map((c) => c.nombre)]); });

  ruta('GET', '/exportar/:conjunto', {}, async ({ tx, params, req, usuario, res }) => {
    const consulta = req.query as Record<string, string | undefined>; const f = leerFiltros(consulta); const c = await cargarCartera(tx, f, usuario); const ids = c.filas.map((x) => x.id);
    const nombre = (t: string, l: Fila[]) => { const m = new Map(l.map((x) => [x.id as string, x.nombre as string])); return (id: string | null | undefined) => (id ? m.get(id) ?? '' : ''); void t; };
    const persona = nombre('p', await tx.q('SELECT id, nombre FROM usuarios')); const frente = nombre('f', await tx.q('SELECT id, nombre FROM frentes')); const programa = nombre('g', await tx.q('SELECT id, nombre FROM programas')); const cat = nombre('c', await tx.q('SELECT id, codigo || $1 || nombre AS nombre FROM catalogos', [' · ']));
    const corte = fechaHora(new Date()); const cola = [corte, c.ejercicio, c.ultimo_cerrado ? MESES[c.ultimo_cerrado - 1]! : 'Sin cierres', alcance(f, consulta)]; const colaT = ['Fecha de corte', 'Ejercicio', 'Último mes cerrado', 'Alcance']; const fichero = `lacasa-${params.conjunto}-${c.hoy}`; const porId = new Map(c.filas.map((x) => [x.id, x]));
    switch (params.conjunto) {
      case 'iniciativas': return enviar(res, fichero, [
        ['Identificador', 'Título', 'Programa', 'Frente', 'Etapa', 'Situación', 'Tipo de beneficio', 'Responsable', 'País', 'Centro', 'Marca', 'Canal', 'Etiquetas', 'Estado semanal', 'Semáforo financiero', 'Semáforo de ejecución', 'Avance (%)', 'Objetivo anual', 'Plan anual aprobado', 'Plan acumulado', 'Real validado acumulado', 'Declarado pendiente', 'Captura (%)', 'Desviación acumulada', 'Previsión anual', 'Previsión provisional', 'Valor en riesgo', 'Unidad', 'Versión', ...colaT],
        ...c.filas.map((x) => [x.codigo, x.titulo, programa(x.programa_id), frente(x.frente_id), `L${x.etapa}`, SITUACIONES[x.situacion], TIPOS_BENEFICIO[x.tipo_beneficio], persona(x.responsable_id), cat(x.pais_id), cat(x.centro_id), cat(x.marca_id), cat(x.canal_id), x.etiquetas.join(', '), ESTADOS_SEMANALES[x.estado_semanal], SEMAFOROS[x.financiero.color], SEMAFOROS[x.ejecucion.color], x.avance === null ? 'Sin plan' : Math.round(x.avance * 100) / 100,
          importeCsv(x.r.objetivo), importeCsv(x.r.planAnual), importeCsv(x.r.planAcumulado), importeCsv(x.r.realAcumulado), importeCsv(x.r.declaradoPendiente), x.r.captura === null ? 'No aplica' : Math.round(x.r.captura * 100) / 100, importeCsv(x.r.desviacionAcumulada), importeCsv(x.r.prevision), x.r.previsionProvisional, importeCsv(x.r.valorEnRiesgo), 'EUR', x.version, ...cola])]);
      case 'impactos': {
        const nombres = { plan: 'Plan aprobado', plan_original: 'Plan original', plan_borrador: 'Plan en borrador', prevision: 'Previsión vigente', real: 'Real validado', declarado: 'Real declarado pendiente' };
        return enviar(res, fichero, [['Identificador', 'Título', 'Programa', 'Frente', 'Iniciativa de origen', 'Línea', 'Concepto', 'En EBITDA', 'Clave de atribución', 'Centro', 'Sociedad', 'Cuenta', 'Centro de coste', 'Mes', 'Escenario', 'Importe registrado', 'Aportación con signo y reparto', 'Unidad', 'Versión', 'Referencia de origen', 'Evidencia', ...colaT],
          ...detalleValores(c, f, { medida: consulta.medida, mes: Number(consulta.mes) || undefined }).sort((a, b) => a.iniciativaId.localeCompare(b.iniciativaId) || a.lineaId.localeCompare(b.lineaId) || a.mes - b.mes).map((v) => { const i = porId.get(v.iniciativaId)!; const t = tramo(v.importeCts, v.desdePb, v.hastaPb);
            return [i.codigo, i.titulo, programa(i.programa_id), frente(i.frente_id), v.origen_codigo, v.lineaId, CONCEPTOS[v.concepto].nombre, entraEnEbitda(v.concepto, v.enEbitda), v.clave, cat(v.centro_id), cat(v.sociedad_id), cat(v.cuenta_id), cat(v.centro_coste_id), v.mes, nombres[v.medida], importeCsv(t), importeCsv(v.aporta), 'EUR', v.version, v.referencia_origen ?? '', v.evidencia_id ?? '', ...cola]; })]);
      }
      case 'hitos': return enviar(res, fichero, [['Identificador', 'Iniciativa', 'Hito', 'Inicio', 'Fecha comprometida', 'Fecha prevista', 'Fecha real', 'Responsable', 'Peso', 'Crítico', 'Imprescindible', 'Avance (%)', 'Versión', ...colaT], ...(await tx.q('SELECT h.*, i.codigo, i.titulo AS iniciativa FROM hitos h JOIN iniciativas i ON i.id = h.iniciativa_id WHERE h.eliminado_en IS NULL AND i.id = ANY ($1) ORDER BY i.codigo, h.fecha_comprometida', [ids])).filter((h) => cumpleCuando(h as never, consulta.cuando, c.hoy)).map((h) => [h.codigo, h.iniciativa, h.titulo, h.fecha_inicio && fecha(h.fecha_inicio), h.fecha_comprometida && fecha(h.fecha_comprometida), h.fecha_prevista && fecha(h.fecha_prevista), h.fecha_real && fecha(h.fecha_real), persona(h.responsable_id), h.peso, h.critico, h.imprescindible, h.avance, h.version, ...cola])]);
      case 'indicadores': return enviar(res, fichero, [['Identificador', 'Iniciativa', 'Indicador', 'Unidad', 'Origen', 'Frecuencia', 'Sentido de mejora', 'Base', 'Objetivo', 'Fecha', 'Valor', 'Versión', ...colaT], ...(await tx.q(`SELECT k.*, i.codigo, i.titulo AS iniciativa, v.fecha, v.valor, v.version AS version_valor FROM indicadores k JOIN iniciativas i ON i.id = k.iniciativa_id LEFT JOIN (SELECT DISTINCT ON (indicador_id, fecha) * FROM indicadores_valores ORDER BY indicador_id, fecha, version DESC) v ON v.indicador_id = k.id WHERE k.eliminado_en IS NULL AND i.id = ANY ($1) ORDER BY i.codigo, k.nombre, v.fecha`, [ids])).map((k) => [k.codigo, k.iniciativa, k.nombre, k.unidad, k.origen, k.frecuencia, k.sentido === 'subir' ? 'Subir' : 'Bajar', k.base, k.objetivo, k.fecha && fecha(k.fecha), k.valor, k.version_valor, ...cola])]);
      case 'riesgos': return enviar(res, fichero, [['Identificador', 'Iniciativa', 'Tipo', 'Riesgo', 'Probabilidad', 'Impacto', 'Importe expuesto', 'Unidad', 'Mitigación', 'Responsable', 'Fecha límite', 'Estado', 'Versión', ...colaT], ...(await tx.q('SELECT r.*, i.codigo, i.titulo AS iniciativa FROM riesgos r JOIN iniciativas i ON i.id = r.iniciativa_id WHERE i.id = ANY ($1) ORDER BY i.codigo', [ids])).map((r) => [r.codigo, r.iniciativa, r.tipo, r.titulo, r.probabilidad, r.impacto, importeCsv(r.expuesto_cts), 'EUR', r.mitigacion, persona(r.responsable_id), r.fecha_limite && fecha(r.fecha_limite), r.estado, r.version, ...cola])]);
      case 'acciones': return enviar(res, fichero, [['Identificador', 'Iniciativa', 'Acción', 'Responsable', 'Fecha', 'Estado', 'Comentario', 'Versión', ...colaT], ...(await tx.q('SELECT a.*, i.codigo, i.titulo AS iniciativa FROM acciones a JOIN iniciativas i ON i.id = a.iniciativa_id WHERE i.id = ANY ($1) ORDER BY a.fecha', [ids])).map((a) => [a.codigo, a.iniciativa, a.titulo, persona(a.responsable_id), fecha(a.fecha), a.estado, a.comentario, a.version, ...cola])]);
      default: throw new ErrorApp(404, 'La exportación no existe.');
    }
  });
}
const contar = (l: FilaAnalizada[]) => ({ total: l.length, nuevas: l.filter((f) => f.estado === 'nueva').length, cambios: l.filter((f) => f.estado === 'cambio').length, repetidas: l.filter((f) => f.estado === 'repetida').length, errores: l.filter((f) => f.estado === 'error').length });
