import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { avanzar, cerrarMes, crearEscenario, crearHitos, ficha, guardarPlan, hastaL2, hastaL3, subir, validarReales, type Escenario } from './ayuda';

let x: Escenario; const plano = (v: number) => Array.from({ length: 12 }, () => v);
beforeAll(async () => { x = await crearEscenario(); });
afterAll(async () => { await x?.e.cerrar(); });
const cartera = (q: string) => x.transformacion.ok('GET', `/cartera?ejercicio=${x.anio}&${q}`);

describe('Beneficios, repartos y cierres', () => {
  it('bloquea un beneficio duplicado; el reparto 60/40 suma una vez; el inventario no infla el EBITDA', async () => {
    const a = await hastaL3(x, { titulo: 'Origen del ahorro', clave: 'CONTRATO CACAO' }, plano(1000_00)); const b = await hastaL2(x, { titulo: 'Comparte el ahorro', clave: 'OTRA CLAVE' });
    const dup = await x.responsable.pedir('POST', `/iniciativas/${b.id}/lineas`, { concepto: 'ahorro_operativo', clave_atribucion: ' contrato  cacao ' }); expect(dup.estado).toBe(422); expect(dup.datos.error).toContain(a.codigo);
    const rep = (p: number, q: number) => ({ linea_id: a.linea, desde_ejercicio: x.anio, desde_mes: 1, motivo: 'Participan los dos equipos', detalle: [{ codigo: a.codigo, porcentaje_pb: p }, { codigo: b.codigo, porcentaje_pb: q }] });
    expect((await x.responsable.pedir('POST', '/repartos', rep(6000, 3900))).estado).toBe(422);
    const antes = (await cartera('')).kpi.planAnual; const { id } = await x.responsable.ok('POST', '/repartos', rep(6000, 4000)); expect((await cartera(`codigo=${b.codigo}`)).kpi.planAnual).toBeNull();
    expect((await x.responsable.pedir('POST', `/repartos/${id}/resolver`, { decision: 'aprobado' })).estado).toBe(403); await x.finanzas.ok('POST', `/repartos/${id}/resolver`, { decision: 'aprobado' });
    expect((await cartera(`codigo=${a.codigo}`)).kpi.planAnual).toBe(7200_00); expect((await cartera(`codigo=${b.codigo}`)).kpi.planAnual).toBe(4800_00); expect((await cartera('')).kpi.planAnual).toBe(antes);
    // Capital circulante: se informa en caja, no en EBITDA.
    const inv = await x.responsable.ok('POST', `/iniciativas/${b.id}/lineas`, { concepto: 'capital_circulante', clave_atribucion: 'INVENTARIO' }); await guardarPlan(x, { id: b.id, linea: inv.id }, plano(9_000_00)); await x.finanzas.pedir('POST', `/lineas/${inv.id}/clasificar`, { version: 1, en_ebitda: true, motivo: 'No debe admitirse' });
    await crearHitos(x, b.id); await x.responsable.ok('POST', `/iniciativas/${b.id}/riesgos`, { titulo: 'R' }); await x.responsable.ok('POST', `/iniciativas/${b.id}/indicadores`, { nombre: 'Días', tipo: 'dias_inventario', unidad: 'días', frecuencia: 'mensual', sentido: 'bajar', base: 60, objetivo: 45 }); const otra = (await ficha(x.responsable, b.codigo)).lineas.find((l: { concepto: string }) => l.concepto === 'ahorro_operativo'); await guardarPlan(x, { id: b.id, linea: otra.id }, plano(10_00));
    await avanzar(x, b.codigo, [[x.transformacion, 'transformacion'], [x.finanzas, 'finanzas']]); expect((await cartera(`codigo=${b.codigo}`)).kpi.planAnual).toBe(4800_00 + 120_00); expect((await cartera(`codigo=${b.codigo}&tipo=capital_circulante`)).kpi.planAnual).toBe(108_000_00);
  });
  it('no cierra con pendientes; el cierre bloquea la edición y ordena los meses', async () => {
    const c = await x.finanzas.ok('GET', `/cierre?ejercicio=${x.anio}&mes=1`); expect(c.pendientes.length).toBeGreaterThan(0);
    expect((await x.finanzas.pedir('POST', '/cierre/cerrar', { ejercicio: x.anio, mes: 1 })).estado).toBe(422); expect((await x.transformacion.pedir('POST', '/cierre/cerrar', { ejercicio: x.anio, mes: 1 })).estado).toBe(403);
    const lineas = (await x.transformacion.ok('GET', `/libro/impactos?ejercicio=${x.anio}`)).filas as Array<{ id: string; iniciativa_id: string; codigo: string }>;
    const [l] = lineas; const i = { id: l!.iniciativa_id, linea: l!.id }; await guardarPlan(x, i, [950_00], x.anio, 'real');
    const real = (await x.finanzas.ok('GET', '/aprobaciones')).reales[0]; expect((await x.responsable.pedir('POST', '/valores/resolver', { ids: [real.id], decision: 'validado' })).estado).toBe(403);
    expect((await x.finanzas.pedir('POST', '/valores/resolver', { ids: [real.id], decision: 'devuelto' })).estado).toBe(422); await x.finanzas.ok('POST', '/valores/resolver', { ids: [real.id], decision: 'devuelto', motivo: 'Falta el detalle de la factura' });
    expect((await x.responsable.ok('GET', `/mi-trabajo?ejercicio=${x.anio}`)).reales_devueltos[0].motivo_resolucion).toBe('Falta el detalle de la factura');
    const ev = (await subir(x.responsable, i.id, { tipo: 'real' })).datos.id; await x.responsable.ok('POST', `/iniciativas/${i.id}/valores`, { valores: [{ linea_id: i.linea, ejercicio: x.anio, mes: 1, escenario: 'real', importe_cts: 940_00, version_base: 1 }], referencia: 'Factura 1', evidencia_id: ev }); await validarReales(x);
    for (const o of lineas.slice(1)) await x.finanzas.ok('POST', '/cierre/excepciones', { ejercicio: x.anio, mes: 1, linea_id: o.id, motivo: 'Sin datos en la prueba' });
    expect((await x.finanzas.pedir('POST', '/cierre/cerrar', { ejercicio: x.anio, mes: 1 })).estado).toBe(422); // falta conciliar
    const g = (await x.finanzas.ok('GET', `/cierre?ejercicio=${x.anio}&mes=1`)).grupos.find((y: { validado_cts: number | null }) => y.validado_cts); await x.finanzas.ok('POST', '/cierre/conciliaciones', { ejercicio: x.anio, mes: 1, sociedad_id: g.sociedad_id, centro_coste_id: null, cuenta_id: null, concepto: g.concepto, importe_fuente_cts: 939_00, referencia: 'Mayor' });
    expect((await x.finanzas.pedir('POST', '/cierre/cerrar', { ejercicio: x.anio, mes: 1 })).datos.error).toContain('1 puntos'); const k = (await x.finanzas.ok('GET', `/cierre?ejercicio=${x.anio}&mes=1`)).grupos.find((y: { conciliacion?: unknown }) => y.conciliacion); expect(k.diferencia_cts).toBe(1_00);
    await x.finanzas.ok('POST', '/cierre/conciliaciones', { ...{ ejercicio: x.anio, mes: 1, concepto: g.concepto, importe_fuente_cts: 939_00, referencia: 'Mayor', explicacion: 'Redondeo de la fuente' }, id: k.conciliacion.id, version: 1 });
    expect((await x.finanzas.pedir('POST', '/cierre/cerrar', { ejercicio: x.anio, mes: 2 })).datos.error).toContain('mes anterior'); await x.finanzas.ok('POST', '/cierre/cerrar', { ejercicio: x.anio, mes: 1 });
    const v = { linea_id: i.linea, ejercicio: x.anio, mes: 1, importe_cts: 1, version_base: 0 }; expect((await x.responsable.pedir('POST', `/iniciativas/${i.id}/valores`, { valores: [{ ...v, escenario: 'prevision' }] })).estado).toBe(422); expect((await x.responsable.pedir('POST', `/iniciativas/${i.id}/valores`, { valores: [{ ...v, escenario: 'plan', version_base: 1 }] })).estado).toBe(422);
  });
  it('distingue cero de ausente, admite negativos, plan cero y cambio de ejercicio', async () => {
    const i = await hastaL3(x, { titulo: 'Casos límite' }, plano(0)); let c = await cartera(`codigo=${i.codigo}`); expect(c.kpi.planAcumulado).toBe(0); expect(c.kpi.captura).toBeNull(); expect(c.kpi.previsionProvisional).toBe(true); expect(c.kpi.faltan).toBe(11);
    // Alta a mitad de ejercicio: enero, ya cerrado, queda en cero explícito y validado.
    expect(c.meses[0].real).toBe(0); expect(c.meses[1].real).toBeNull();
    await guardarPlan(x, i, [null, ...plano(-50_00).slice(1)], x.anio, 'prevision'); c = await cartera(`codigo=${i.codigo}`); expect(c.kpi.prevision).toBe(-550_00); expect(c.kpi.valorEnRiesgo).toBe(550_00); expect(c.kpi.previsionProvisional).toBe(false);
    const sig = await x.transformacion.ok('GET', `/cartera?ejercicio=${x.anio + 1}&codigo=${i.codigo}`); expect(sig.kpi.planAnual).toBeNull(); expect(sig.kpi.prevision).toBeNull(); expect(sig.ultimo_cerrado).toBe(0);
  });
  it('conserva el plan original tras una nueva versión aprobada', async () => {
    const i = await hastaL3(x, { titulo: 'Con replanificación' }, [0, ...plano(100_00).slice(1)]);
    await x.responsable.ok('POST', `/iniciativas/${i.id}/valores`, { valores: [{ linea_id: i.linea, ejercicio: x.anio, mes: 5, escenario: 'plan', importe_cts: 300_00, version_base: 1 }] }); expect((await cartera(`codigo=${i.codigo}`)).kpi.planAnual).toBe(1100_00);
    const { id } = await x.responsable.ok('POST', `/iniciativas/${i.id}/solicitudes`, { tipo: 'plan', motivo: 'Cambia el alcance' }); await x.finanzas.ok('POST', `/solicitudes/${id}/firmar`, { rol: 'finanzas', decision: 'aprobada' }); await x.transformacion.ok('POST', `/solicitudes/${id}/firmar`, { rol: 'transformacion', decision: 'aprobada' });
    const k = (await cartera(`codigo=${i.codigo}`)).kpi; expect(k.planAnual).toBe(1300_00); expect(k.planOriginalAnual).toBe(1100_00);
  });
  it('los objetivos de un padre y sus hijos no se suman', async () => {
    const o = (ambito: string, importe_cts: number, extra = {}) => x.transformacion.ok('POST', '/objetivos', { ejercicio: x.anio, ambito, importe_cts, version_base: 0, vigente_desde: `${x.anio}-01-01`, motivo: 'Objetivo de prueba', ...extra });
    await o('grupo', 100_000_00); await o('programa', 90_000_00, { programa_id: x.programa }); await o('frente', 50_000_00, { frente_id: x.frente }); await o('frente', 30_000_00, { frente_id: x.frente2 });
    expect((await cartera('')).objetivo).toMatchObject({ importe: 100_000_00, origen: 'grupo' }); expect((await cartera(`programa=${x.programa}`)).objetivo).toMatchObject({ importe: 90_000_00, origen: 'programa' }); expect((await cartera(`frente=${x.frente}`)).objetivo).toMatchObject({ importe: 50_000_00, origen: 'frente' });
    // Un líder no ve el objetivo del Grupo ni lo confunde con el suyo.
    expect((await x.lider.ok('GET', `/cartera?ejercicio=${x.anio}`)).objetivo).toMatchObject({ importe: 50_000_00, origen: 'frente' }); expect((await x.lider.ok('GET', `/objetivos?ejercicio=${x.anio}`)).map((y: { ambito: string }) => y.ambito)).toEqual(['frente']);
    void cerrarMes;
  });
});
