import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { milesACentimos, SERIES } from '../series';
import { avanzar, cerrarMes, completarHitos, crearEscenario, ficha, guardarPlan, hastaL3, subir, validarReales, type Escenario } from './ayuda';

let x: Escenario; let a: { id: string; codigo: string; linea: string | null; hitos: string[] }; let b: typeof a;
const cts = (l: ReadonlyArray<number | null>) => l.map((v) => (v === null ? null : milesACentimos(v)));
const miles = (n: number) => n * 100_000;
beforeAll(async () => {
  x = await crearEscenario();
  a = await hastaL3(x, { titulo: 'Serie A de prueba' }, cts(SERIES.A.plan), 4); b = await hastaL3(x, { titulo: 'Serie B de prueba' }, cts(SERIES.B.plan));
  for (const [i, serie] of [[a, SERIES.A], [b, SERIES.B]] as const) {
    await x.transformacion.ok('POST', '/objetivos', { ejercicio: x.anio, ambito: 'iniciativa', iniciativa_id: i.id, importe_cts: cts(serie.plan).reduce<number>((s, v) => s + v!, 0), version_base: 0, vigente_desde: `${x.anio}-01-01`, motivo: 'Objetivo igual al plan' });
    await guardarPlan(x, i, cts(serie.prevision), x.anio, 'prevision'); await guardarPlan(x, i, cts(serie.real), x.anio, 'real');
  }
  await completarHitos(x, a.id, a.hitos, a.codigo); await avanzar(x, a.codigo, [[x.lider, 'lider_frente'], [x.transformacion, 'transformacion']]);
});
afterAll(async () => { await x?.e.cerrar(); });

describe('Casos de referencia en el entorno efímero', () => {
  it('un real declarado no cuenta como validado hasta que Finanzas lo valida y el mes se cierra', async () => {
    const antes = await ficha(x.responsable, a.codigo, x.anio);
    expect(antes.resultado.realAcumulado).toBeNull(); expect(antes.resultado.declaradoPendiente).toBe(miles(450));
    expect(await validarReales(x)).toBe(12); for (let m = 1; m <= 6; m++) await cerrarMes(x, m);
  });
  it('serie A: cifras, semáforos y etapa', async () => {
    const f = await ficha(x.direccion, a.codigo, x.anio); const r = f.resultado;
    expect(f.iniciativa.etapa).toBe(4); expect(f.fila.avance).toBe(100); expect(f.hitos).toHaveLength(4);
    expect(r).toMatchObject({ planAcumulado: miles(600), realAcumulado: miles(450), captura: 75, desviacionAcumulada: miles(-150), objetivo: miles(1200), planAnual: miles(1200), prevision: miles(1000), desviacionPlan: miles(-200), previsionProvisional: false });
    expect(f.fila.ejecucion.color).toBe('verde'); expect(f.fila.financiero.color).toBe('rojo');
    const c = await x.direccion.ok('GET', `/cartera?ejercicio=${x.anio}&codigo=${a.codigo}`); expect(c.desviacion_anual).toBe(miles(-200));
    // L5 sigue pendiente: falta confirmar que el beneficio se mantendrá.
    expect(f.requisitos[5].find((q: { clave: string }) => q.clave === 'continuidad').estado).toBe('pendiente'); expect(f.requisitos[5].find((q: { clave: string }) => q.clave === 'cierres').estado).toBe('cumplido');
    const s = await x.responsable.pedir('POST', `/iniciativas/${a.id}/solicitudes`, { tipo: 'etapa' }); expect(s.estado).toBe(422); expect(s.datos.error).toContain('continuidad');
  });
  it('las dos series juntas: captura, previsión, riesgo y cascada', async () => {
    const c = await x.direccion.ok('GET', `/cartera?ejercicio=${x.anio}&codigo=${a.codigo},${b.codigo}`);
    expect(c.kpi).toMatchObject({ planAcumulado: miles(750), realAcumulado: miles(615), captura: 82, prevision: miles(1330), valorEnRiesgo: miles(200) });
    expect(c.objetivo.importe).toBe(miles(1500)); expect(c.desviacion_anual).toBe(miles(-170));
    expect(c.cascada.map((p: { importe: number }) => p.importe)).toEqual([miles(1500), miles(-200), miles(30), miles(1330)]);
    // La serie mensual y el libro concilian con los indicadores.
    const filas = c.filas as Array<{ r: { realAcumulado: number; prevision: number } }>; expect(filas.reduce((s, f) => s + f.r.realAcumulado, 0)).toBe(c.kpi.realAcumulado); expect(filas.reduce((s, f) => s + f.r.prevision, 0)).toBe(c.kpi.prevision);
    expect(c.meses.reduce((s: number, m: { cerrado: boolean; real: number; prevision: number }) => s + (m.cerrado ? m.real : m.prevision), 0)).toBe(c.kpi.prevision);
  });
  it('cambiar julio actualiza previsión y riesgo sin tocar el histórico', async () => {
    const valor = { linea_id: a.linea, ejercicio: x.anio, mes: 7, escenario: 'prevision', importe_cts: miles(90), version_base: 1 };
    const sinMotivo = await x.responsable.pedir('POST', `/iniciativas/${a.id}/valores`, { valores: [valor] }); expect(sinMotivo.estado).toBe(422);
    await x.responsable.ok('POST', `/iniciativas/${a.id}/valores`, { valores: [valor], motivo: 'Revisión de julio' });
    await x.e.reiniciar();
    const f = await ficha(x.responsable, a.codigo, x.anio); expect(f.resultado.prevision).toBe(miles(1020));
    const c = await x.direccion.ok('GET', `/cartera?ejercicio=${x.anio}&codigo=${a.codigo},${b.codigo}`);
    expect(c.kpi).toMatchObject({ prevision: miles(1350), valorEnRiesgo: miles(180), captura: 82, realAcumulado: miles(615) });
    const julio = f.valores.filter((v: { escenario: string; mes: number }) => v.escenario === 'prevision' && v.mes === 7).map((v: { importe_cts: number; version: number }) => [v.version, v.importe_cts]); expect(julio).toEqual([[1, miles(70)], [2, miles(90)]]);
    const h = await x.responsable.ok('GET', `/iniciativas/${a.id}/historial`); const cambio = h.find((l: { entidad: string; motivo: string }) => l.entidad === 'valores_impacto' && l.motivo === 'Revisión de julio');
    expect(cambio).toMatchObject({ usuario_id: x.responsable.id, anterior: { importe_cts: miles(70) }, nuevo: { importe_cts: miles(90) } });
    // Otra persona pisa la misma versión: se detecta el conflicto.
    expect((await x.transformacion.pedir('POST', `/iniciativas/${a.id}/valores`, { valores: [valor], motivo: 'Cambio simultáneo' })).estado).toBe(409);
  });
  it('una rectificación crea otra versión y conserva el cierre original', async () => {
    const [cierre] = (await x.finanzas.ok('GET', `/cierre?ejercicio=${x.anio}&mes=3`)).versiones; const antes = await x.finanzas.ok('GET', `/cierres/${cierre.id}`);
    const v = { linea_id: b.linea, ejercicio: x.anio, mes: 3, escenario: 'real', importe_cts: miles(24), version_base: 1 };
    expect((await x.responsable.pedir('POST', `/iniciativas/${b.id}/valores`, { valores: [v], referencia: 'Ajuste' })).estado).toBe(422);
    await x.responsable.ok('POST', `/iniciativas/${b.id}/valores`, { valores: [v], evidencia_id: (await subir(x.responsable, b.id, { tipo: 'real' })).datos.id, referencia: 'Ajuste de prueba', motivo: 'Factura duplicada en marzo' });
    expect((await ficha(x.finanzas, b.codigo, x.anio)).resultado.realAcumulado).toBe(miles(165)); await validarReales(x);
    expect((await ficha(x.finanzas, b.codigo, x.anio)).resultado.realAcumulado).toBe(miles(162));
    const c = await x.finanzas.ok('GET', `/cierre?ejercicio=${x.anio}&mes=3`); expect(c.versiones.map((y: { version: number }) => y.version)).toEqual([2, 1]);
    expect((await x.finanzas.ok('GET', `/cierres/${cierre.id}`)).detalle).toEqual(antes.detalle);
  });
});
