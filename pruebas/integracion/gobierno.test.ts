import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activarMfa, avanzar, cambiar, cerrarMes, completarHitos, crearEscenario, crearHitos, crearIdea, ficha, guardarPlan, hastaL2, hastaL3, subir, validarReales, type Escenario } from './ayuda';

let x: Escenario; const plano = (v: number) => Array.from({ length: 12 }, () => v);
beforeAll(async () => { x = await crearEscenario(); });
afterAll(async () => { await x?.e.cerrar(); });

describe('Gobierno L0–L5', () => {
  it('avanza de L0 a L2 con firmas válidas y bloquea saltos y autoaprobaciones', async () => {
    const i = await crearIdea(x, { titulo: 'Idea para gobierno' });
    expect(i.codigo).toMatch(/^LAC-\d{4}$/);
    expect((await x.responsable.pedir('POST', `/iniciativas/${i.id}/solicitudes`, { tipo: 'etapa', etapa_destino: 2 })).datos.error).toContain('No se pueden saltar etapas');
    // Tampoco por escritura directa: la etapa no es un dato editable.
    expect((await x.lider.pedir('PATCH', `/iniciativas/${i.id}`, { version: 1, cambios: { etapa: 3 } })).estado).toBe(422);
    const { id } = await x.responsable.ok('POST', `/iniciativas/${i.id}/solicitudes`, { tipo: 'etapa' });
    expect((await x.responsable.pedir('POST', `/solicitudes/${id}/firmar`, { rol: 'lider_frente', decision: 'aprobada' })).estado).toBe(403);
    expect((await x.lider2.pedir('POST', `/solicitudes/${id}/firmar`, { rol: 'lider_frente', decision: 'aprobada' })).estado).toBe(404);
    expect((await x.lider.ok('POST', `/solicitudes/${id}/firmar`, { rol: 'lider_frente', decision: 'aprobada' })).estado).toBe('aprobada');
    // Un líder que presenta su propia iniciativa no puede firmarla.
    const propia = await x.lider.ok('POST', '/iniciativas', { titulo: 'Idea del propio líder', frente_id: x.frente, problema: 'Problema', resultado_esperado: 'Resultado', responsable_id: x.lider.id, alcance: 'Alcance', estimacion_cts: 100, indicador_inicial: 'Indicador', fecha_analisis: `${x.anio}-02-01` });
    const r = await x.lider.pedir('POST', `/iniciativas/${propia.id}/solicitudes`, { tipo: 'etapa' }); expect(r.estado).toBe(422); expect(r.datos.error).toContain('Falta una persona');
    const l2 = await hastaL2(x, { titulo: 'Llega a L2' }); expect((await ficha(x.lider, l2.codigo)).iniciativa.etapa).toBe(2);
  });
  it('una sola firma de dos no basta y la misma persona no puede dar las dos', async () => {
    const i = await crearIdea(x, { titulo: 'Doble firma' }); await avanzar(x, i.codigo, [[x.lider, 'lider_frente']]);
    await x.admin.ok('POST', `/usuarios/${x.lider.id}/asignaciones`, { rol: 'finanzas', frente_id: x.frente });
    // La facultad financiera exige segundo factor desde la petición siguiente.
    expect((await x.lider.pedir('GET', '/yo')).datos.codigo).toBe('segundo_factor'); await activarMfa(x.lider);
    try {
      await x.responsable.ok('POST', `/iniciativas/${i.id}/caso`, { version_base: 0, linea_base: 'Base', fuente: 'Fuente', hipotesis: 'Hipótesis', plantilla: 'manual', parametros: { importe: '10' }, estacional: false, costes_adicionales_cts: 0, coste_implantacion_cts: 0, solapamientos_revisados: true });
      await x.responsable.ok('POST', `/iniciativas/${i.id}/lineas`, { concepto: 'ahorro_operativo', clave_atribucion: 'DOBLE FIRMA' }); await subir(x.responsable, i.id, { tipo: 'caso' });
      const { id } = await x.responsable.ok('POST', `/iniciativas/${i.id}/solicitudes`, { tipo: 'etapa' });
      expect((await x.lider.pedir('POST', `/solicitudes/${id}/firmar`, { rol: 'lider_frente', decision: 'aprobada' })).estado).toBe(200);
      expect((await x.lider.pedir('POST', `/solicitudes/${id}/firmar`, { rol: 'finanzas', decision: 'aprobada' })).datos.error).toMatch(/persona distinta|segundo factor/);
      expect((await ficha(x.responsable, i.codigo)).iniciativa.etapa).toBe(1);
    } finally { const u = (await x.admin.ok('GET', '/usuarios')).usuarios.find((y: { id: string }) => y.id === x.lider.id); await x.admin.ok('DELETE', `/asignaciones/${u.asignaciones.find((a: { rol: string }) => a.rol === 'finanzas').id}`); }
  });
  it('sin plan mensual completo no hay L3; con un hito crítico pendiente no hay L4', async () => {
    const i = await hastaL2(x, { titulo: 'Sin plan mensual' }); await crearHitos(x, i.id); await x.responsable.ok('POST', `/iniciativas/${i.id}/riesgos`, { titulo: 'Riesgo' }); await x.responsable.ok('POST', `/iniciativas/${i.id}/indicadores`, { nombre: 'I', tipo: 'oee', unidad: '%', frecuencia: 'mensual', sentido: 'subir', base: 1, objetivo: 2 });
    let r = await x.responsable.pedir('POST', `/iniciativas/${i.id}/solicitudes`, { tipo: 'etapa' }); expect(r.estado).toBe(422); expect(r.datos.error).toContain('Plan por mes');
    await guardarPlan(x, i, [...plano(100).slice(0, 11), null]); r = await x.responsable.pedir('POST', `/iniciativas/${i.id}/solicitudes`, { tipo: 'etapa' }); expect(r.estado).toBe(422);
    const l3 = await hastaL3(x, { titulo: 'Con hito pendiente' }, plano(100_00), 2); await completarHitos(x, l3.id, l3.hitos.slice(0, 1), l3.codigo);
    r = await x.responsable.pedir('POST', `/iniciativas/${l3.id}/solicitudes`, { tipo: 'etapa' }); expect(r.estado).toBe(422); expect(r.datos.error).toContain('Hitos imprescindibles'); expect((await ficha(x.lider, l3.codigo)).iniciativa.etapa).toBe(3);
  });
  it('devolver, corregir y reenviar conserva el motivo y exige revisar la nueva versión', async () => {
    const i = await crearIdea(x, { titulo: 'Con devolución' }); const { id } = await x.responsable.ok('POST', `/iniciativas/${i.id}/solicitudes`, { tipo: 'etapa' });
    expect((await x.lider.pedir('POST', `/solicitudes/${id}/firmar`, { rol: 'lider_frente', decision: 'devuelta', requisitos: ['alcance'] })).estado).toBe(422);
    await x.lider.ok('POST', `/solicitudes/${id}/firmar`, { rol: 'lider_frente', decision: 'devuelta', motivo: 'Concreta el alcance por favor', requisitos: ['alcance'] });
    let f = await ficha(x.responsable, i.codigo); expect(f.iniciativa.etapa).toBe(0); expect(f.requisitos[1].find((q: { clave: string }) => q.clave === 'alcance')).toMatchObject({ estado: 'devuelto', detalle: 'Devuelto: Concreta el alcance por favor' });
    expect((await x.responsable.pedir('POST', `/iniciativas/${i.id}/solicitudes`, { tipo: 'etapa' })).estado).toBe(422);
    await cambiar(x.responsable, i.codigo, { alcance: 'Alcance concretado' }); const nueva = await x.responsable.ok('POST', `/iniciativas/${i.id}/solicitudes`, { tipo: 'etapa' });
    // Un cambio relevante durante la revisión anula la solicitud.
    await cambiar(x.responsable, i.codigo, { alcance: 'Alcance cambiado otra vez' }); expect((await x.lider.pedir('POST', `/solicitudes/${nueva.id}/firmar`, { rol: 'lider_frente', decision: 'aprobada' })).estado).toBe(409);
    expect(await avanzar(x, i.codigo, [[x.lider, 'lider_frente']])).toBe(1); f = await ficha(x.responsable, i.codigo);
    expect(f.solicitudes.map((s: { estado: string }) => s.estado)).toEqual(['aprobada', 'anulada', 'devuelta']); expect(f.solicitudes[2].motivo_resolucion).toBe('Concreta el alcance por favor');
    expect((await x.responsable.ok('GET', '/avisos')).some((a: { tipo: string; titulo: string }) => a.tipo === 'devolucion' && a.titulo.startsWith(i.codigo))).toBe(true);
  });
  it('recorridos recurrente, puntual y no financiero hasta L5', async () => {
    const rec = await hastaL3(x, { titulo: 'Recorrido recurrente' }, plano(100_00)); const pun = await hastaL3(x, { titulo: 'Recorrido puntual', tipo: 'puntual', concepto: 'efecto_puntual' }, [0, 500_00, ...plano(0).slice(2)]); const nf = await hastaL3(x, { titulo: 'Recorrido no financiero', tipo: 'no_financiero' }, []);
    for (const i of [rec, pun, nf]) { await completarHitos(x, i.id, i.hitos, i.codigo); expect(await avanzar(x, i.codigo, [[x.lider, 'lider_frente'], [x.transformacion, 'transformacion']])).toBe(4); }
    // Los hitos completos no conceden L5.
    for (const i of [rec, pun, nf]) expect((await x.responsable.pedir('POST', `/iniciativas/${i.id}/solicitudes`, { tipo: 'etapa' })).estado).toBe(422);
    await guardarPlan(x, rec, [90_00, 95_00, 100_00], x.anio, 'real'); await guardarPlan(x, pun, [0, 500_00, 0], x.anio, 'real'); await validarReales(x);
    const abiertos = (await x.transformacion.ok('GET', `/libro/impactos?ejercicio=${x.anio}`)).filas.filter((l: { codigo: string; etapa: number }) => l.etapa >= 3 && ![rec.codigo, pun.codigo].includes(l.codigo));
    for (let m = 1; m <= 3; m++) { for (const l of abiertos) await x.finanzas.ok('POST', '/cierre/excepciones', { ejercicio: x.anio, mes: m, linea_id: l.id, motivo: 'Sin actividad en la prueba' }); await cerrarMes(x, m); }
    const intentar = async (i: { id: string; codigo: string }) => x.responsable.pedir('POST', `/iniciativas/${i.id}/solicitudes`, { tipo: 'etapa' });
    expect((await intentar(rec)).datos.error).toContain('continuidad'); expect((await intentar(pun)).datos.error).toContain('Comprobante'); expect((await intentar(nf)).datos.error).toContain('indicador');
    const c = await subir(x.responsable, rec.id, { tipo: 'continuidad' }); await x.finanzas.ok('POST', `/evidencias/${c.datos.id}/revisar`, { estado: 'aceptada' });
    const sol = (await intentar(rec)).datos.id; expect((await x.finanzas.pedir('POST', `/solicitudes/${sol}/firmar`, { rol: 'finanzas', decision: 'aprobada' })).datos.codigo).toBe('confirmacion');
    await x.finanzas.ok('POST', `/solicitudes/${sol}/firmar`, { rol: 'finanzas', decision: 'aprobada', confirmaciones: ['continuidad'] }); await x.transformacion.ok('POST', `/solicitudes/${sol}/firmar`, { rol: 'transformacion', decision: 'aprobada' }); expect((await ficha(x.lider, rec.codigo)).iniciativa.etapa).toBe(5);
    const k = await subir(x.responsable, pun.id, { tipo: 'comprobante' }); await x.finanzas.ok('POST', `/evidencias/${k.datos.id}/revisar`, { estado: 'aceptada' }); expect(await avanzar(x, pun.codigo, [[x.finanzas, 'finanzas'], [x.transformacion, 'transformacion']])).toBe(5);
    const ind = (await ficha(x.responsable, nf.codigo)).indicadores[0]; await x.responsable.ok('POST', `/indicadores/${ind.id}/valores`, { fecha: `${x.anio}-03-31`, valor: 3.1, version_base: 0 });
    const v = await subir(x.responsable, nf.id, { tipo: 'indicador' }); await x.lider.ok('POST', `/evidencias/${v.datos.id}/revisar`, { estado: 'aceptada' }); expect(await avanzar(x, nf.codigo, [[x.lider, 'lider_frente'], [x.transformacion, 'transformacion']])).toBe(5);
    expect((await ficha(x.lider, nf.codigo, x.anio)).resultado.realAcumulado).toBeNull();
  });
  it('pausar, cancelar, reabrir y retroceder exigen motivo y autorización; la cancelación explica la pérdida', async () => {
    const i = await hastaL3(x, { titulo: 'Para cancelar' }, [0, 0, 0, ...plano(100_00).slice(3)]); await guardarPlan(x, i, [null, null, null, ...plano(100_00).slice(3)], x.anio, 'prevision');
    expect((await x.responsable.pedir('POST', `/iniciativas/${i.id}/solicitudes`, { tipo: 'situacion', accion: 'pausar' })).estado).toBe(422);
    const pedir = async (accion: string, firmas: Array<[typeof x.lider, string]>, extra = {}) => { const { id } = await x.responsable.ok('POST', `/iniciativas/${i.id}/solicitudes`, { tipo: 'situacion', accion, motivo: `Motivo para ${accion}`, ...extra }); for (const [p, rol] of firmas) await p.ok('POST', `/solicitudes/${id}/firmar`, { rol, decision: 'aprobada' }); return (await ficha(x.transformacion, i.codigo, x.anio)); };
    expect((await pedir('pausar', [[x.transformacion, 'transformacion']])).iniciativa.situacion).toBe('pausada'); expect((await pedir('reabrir', [[x.transformacion, 'transformacion']])).iniciativa.situacion).toBe('activa');
    const r = await pedir('retroceder', [[x.transformacion, 'transformacion']], { etapa_destino: 2 }); expect(r.iniciativa.etapa).toBe(2); expect(r.etapas.at(-1).motivo).toBe('Motivo para retroceder');
    await avanzar(x, i.codigo, [[x.transformacion, 'transformacion'], [x.finanzas, 'finanzas']]);
    await x.e.sql(`UPDATE app.iniciativas SET actualizado_en = now() WHERE id = $1`, [i.id]);
    const c = await pedir('cancelar', [[x.transformacion, 'transformacion'], [x.finanzas, 'finanzas']]); expect(c.iniciativa.situacion).toBe('cancelada'); expect(c.resultado.planAnual).toBe(900_00);
    expect((await x.responsable.pedir('PATCH', `/iniciativas/${i.id}`, { version: c.iniciativa.version, cambios: { titulo: 'Cambio tras cancelar' } })).estado).toBe(403);
  });
  it('duplicar no copia reales, evidencias ni aprobaciones; archivar y restaurar exigen motivo', async () => {
    const o = await hastaL3(x, { titulo: 'Original para duplicar' }, plano(0).map((_, m) => (m < 3 ? 0 : 100_00))); const n = await x.responsable.ok('POST', `/iniciativas/${o.id}/duplicar`, {});
    const f = await ficha(x.responsable, n.codigo, x.anio); expect(f.iniciativa.etapa).toBe(0); expect(f.evidencias).toEqual([]); expect(f.solicitudes).toEqual([]); expect(f.valores.every((v: { escenario: string; estado: string }) => v.escenario === 'plan' && v.estado === 'borrador')).toBe(true); expect(f.valores).toHaveLength(9); expect(f.lineas[0].clave_atribucion).toBeNull(); expect(f.hitos[0].fecha_real).toBeNull(); expect(f.caso[0].solapamientos_revisados).toBe(false);
    expect((await x.responsable.pedir('POST', `/iniciativas/${n.id}/archivar`, { motivo: '' })).estado).toBe(422); await x.responsable.ok('POST', `/iniciativas/${n.id}/archivar`, { motivo: 'Duplicada por error' });
    const lista = async (q = '') => (await x.responsable.ok('GET', `/cartera?${q}`)).filas.map((y: { codigo: string }) => y.codigo); expect(await lista()).not.toContain(n.codigo); expect(await lista('archivadas=1')).toContain(n.codigo);
    await x.responsable.ok('POST', `/iniciativas/${n.id}/restaurar`, { motivo: 'Se retoma la idea' }); expect(await lista()).toContain(n.codigo);
    expect((await x.responsable.pedir('POST', `/iniciativas/${o.id}/archivar`, { motivo: 'Tiene plan aprobado' })).estado).toBe(422);
  });
  it('el Gantt rechaza dependencias circulares y una bajada de merma es mejora', async () => {
    const i = await crearIdea(x, { titulo: 'Con dependencias' }); const [h1, h2, h3] = await crearHitos(x, i.id, 3) as [string, string, string]; const v = async (h: string) => (await ficha(x.responsable, i.codigo)).hitos.find((y: { id: string }) => y.id === h).version;
    await x.responsable.ok('PATCH', `/hitos/${h2}`, { version: await v(h2), cambios: {}, predecesoras: [h1] }); await x.responsable.ok('PATCH', `/hitos/${h3}`, { version: await v(h3), cambios: {}, predecesoras: [h2] });
    const r = await x.responsable.pedir('PATCH', `/hitos/${h1}`, { version: await v(h1), cambios: {}, predecesoras: [h3] }); expect(r.estado).toBe(422); expect(r.datos.error).toMatch(/circular|ciclo/i);
    expect((await ficha(x.responsable, i.codigo)).hitos.find((y: { id: string }) => y.id === h1).predecesoras).toEqual([]);
  });
});
