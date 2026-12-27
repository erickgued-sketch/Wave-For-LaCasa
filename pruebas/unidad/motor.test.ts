import { describe, expect, it } from 'vitest';
import { agregar, avancePonderado, calcularIniciativa, cascada, leerIndicador, objetivoDelAmbito, REGLAS_INICIALES, ritmoAnualizado, semaforoEjecucion, semaforoFinanciero, type Contexto, type IniciativaMotor, type Medida, type Objetivo, type Valor } from '../../src/shared/motor';
import type { Concepto } from '../../src/shared/dominio';
import { milesACentimos, SERIES, suma } from '../series';

const EUR = 100;
const valor = (o: Partial<Valor> & { iniciativaId: string; mes: number; medida: Medida; importeCts: number }): Valor => ({
  origenId: o.iniciativaId, lineaId: `l-${o.iniciativaId}`, valorId: 'v', concepto: 'margen_incremental', enEbitda: true, desdePb: 0, hastaPb: 10000, centroId: null, evidenciaId: null, origenCancelada: null, ...o,
});
function serie(id: string, s: { plan: readonly number[]; real: readonly number[]; prevision: readonly (number | null)[] }): Valor[] {
  const v: Valor[] = [];
  s.plan.forEach((x, i) => v.push(valor({ iniciativaId: id, mes: i + 1, medida: 'plan', importeCts: milesACentimos(x) })));
  s.real.forEach((x, i) => v.push(valor({ iniciativaId: id, mes: i + 1, medida: 'real', importeCts: milesACentimos(x) })));
  s.prevision.forEach((x, i) => { if (x !== null) v.push(valor({ iniciativaId: id, mes: i + 1, medida: 'prevision', importeCts: milesACentimos(x) })); });
  return v;
}
const ini = (id: string, objetivoCts: number | null = null, o: Partial<IniciativaMotor> = {}): IniciativaMotor => ({ id, situacion: 'activa', canceladaEn: null, objetivoCts, ...o });
const junio: Contexto = { ejercicio: 2026, ultimoCerrado: 6 };
const A = calcularIniciativa(ini('A', milesACentimos(suma(SERIES.A.plan))), serie('A', SERIES.A), junio);
const B = calcularIniciativa(ini('B', milesACentimos(suma(SERIES.B.plan))), serie('B', SERIES.B), junio);

describe('caso de referencia', () => {
  it('reproduce todas las cifras de la primera iniciativa', () => {
    expect(A.planAcumulado).toBe(600_000 * EUR);
    expect(A.realAcumulado).toBe(450_000 * EUR);
    expect(A.captura).toBe(75);
    expect(A.desviacionAcumulada).toBe(-150_000 * EUR);
    expect(A.objetivo).toBe(1_200_000 * EUR);
    expect(A.prevision).toBe(1_000_000 * EUR);
    expect(A.prevision! - A.objetivo!).toBe(-200_000 * EUR);
    expect(A.previsionProvisional).toBe(false);
    expect(semaforoFinanciero(A, REGLAS_INICIALES).color).toBe('rojo');
  });
  it('agrega las dos iniciativas sin compensar el valor en riesgo', () => {
    const t = agregar([A, B]);
    expect([t.planAcumulado, t.realAcumulado, t.captura, t.prevision, t.valorEnRiesgo]).toEqual([750_000 * EUR, 615_000 * EUR, 82, 1_330_000 * EUR, 200_000 * EUR]);
    expect(t.prevision! - (A.objetivo! + B.objetivo!)).toBe(-170_000 * EUR);
  });
  it('explica la cascada del objetivo a la previsión', () => {
    const t = agregar([A, B]);
    const pasos = cascada({ importe: 1_500_000 * EUR, origen: 'iniciativa', descripcion: '' }, t.planAnual, [
      { clave: 'a', nombre: 'A', plan: A.planAnual, prevision: A.prevision }, { clave: 'b', nombre: 'B', plan: B.planAnual, prevision: B.prevision }]);
    expect(pasos.map((p) => p.importe / EUR)).toEqual([1_500_000, -200_000, 30_000, 1_330_000]);
  });
  it('cambia la previsión de julio sin tocar la captura', () => {
    const v = serie('A', SERIES.A).map((x) => (x.medida === 'prevision' && x.mes === 7 ? { ...x, importeCts: 90_000 * EUR } : x));
    const A2 = calcularIniciativa(ini('A'), v, junio); const t = agregar([A2, B]);
    expect([A2.prevision, t.prevision, t.valorEnRiesgo, t.captura]).toEqual([1_020_000 * EUR, 1_350_000 * EUR, 180_000 * EUR, 82]);
  });
  it('acumula hasta un mes anterior al último cierre sin cambiar la previsión anual', () => {
    const r = calcularIniciativa(ini('A'), serie('A', SERIES.A), { ...junio, hasta: 3 });
    expect([r.planAcumulado, r.realAcumulado, r.prevision]).toEqual([230_000 * EUR, 165_000 * EUR, 1_000_000 * EUR]);
  });
});

describe('casos límite', () => {
  const uno = (v: Array<Partial<Valor> & { mes: number; medida: Medida; importeCts: number }>, c = junio, i = ini('X')) => calcularIniciativa(i, v.map((x) => valor({ iniciativaId: 'X', ...x })), c);
  it('plan cero: la captura no aplica y se informa la desviación', () => {
    const r = uno([{ mes: 1, medida: 'plan', importeCts: 0 }, { mes: 1, medida: 'real', importeCts: 500 }], { ejercicio: 2026, ultimoCerrado: 1 });
    expect(r.captura).toBeNull(); expect(r.desviacionAcumulada).toBe(500);
    expect(semaforoFinanciero(r, REGLAS_INICIALES).color).toBe('gris');
  });
  it('distingue cero de dato ausente', () => {
    const cero = uno([{ mes: 1, medida: 'plan', importeCts: 100 }, { mes: 1, medida: 'real', importeCts: 0 }], { ejercicio: 2026, ultimoCerrado: 1 });
    const nada = uno([{ mes: 1, medida: 'plan', importeCts: 100 }], { ejercicio: 2026, ultimoCerrado: 1 });
    expect(cero.realAcumulado).toBe(0); expect(cero.captura).toBe(0); expect(cero.faltantes).toHaveLength(0);
    expect(nada.realAcumulado).toBeNull(); expect(nada.captura).toBeNull(); expect(nada.faltantes[0]).toMatchObject({ mes: 1, falta: 'real' });
  });
  it('admite planes negativos y no calcula captura sobre ellos', () => {
    const r = uno([{ mes: 1, medida: 'plan', importeCts: -1000 }, { mes: 1, medida: 'real', importeCts: -400 }], { ejercicio: 2026, ultimoCerrado: 1 });
    expect(r.captura).toBeNull(); expect(r.desviacionAcumulada).toBe(600);
  });
  it('marca provisional una previsión incompleta e identifica la línea', () => {
    const r = uno([{ mes: 7, medida: 'plan', importeCts: 100 }, { mes: 8, medida: 'plan', importeCts: 100 }, { mes: 7, medida: 'prevision', importeCts: 90 }]);
    expect(r.previsionProvisional).toBe(true); expect(r.faltantes).toEqual([{ lineaId: 'l-X', concepto: 'margen_incremental', mes: 8, falta: 'prevision' }]);
  });
  it('cada mes entra una sola vez aunque un mes cerrado conserve su previsión', () => {
    const r = uno([{ mes: 6, medida: 'prevision', importeCts: 999 }, { mes: 6, medida: 'real', importeCts: 100 }, { mes: 7, medida: 'prevision', importeCts: 50 }]);
    expect(r.prevision).toBe(150);
  });
  it('un real validado en un mes sin cerrar y un real declarado quedan fuera del acumulado', () => {
    const r = uno([{ mes: 7, medida: 'plan', importeCts: 10 }, { mes: 7, medida: 'real', importeCts: 100 }, { mes: 6, medida: 'declarado', importeCts: 70 }, { mes: 7, medida: 'prevision', importeCts: 5 }]);
    expect(r.realAcumulado).toBeNull(); expect(r.declaradoPendiente).toBe(70); expect(r.prevision).toBe(5);
  });
  it('una cancelación conserva lo validado y explica la pérdida futura', () => {
    const r = calcularIniciativa(ini('A', null, { situacion: 'cancelada', canceladaEn: '2026-08-10' }), serie('A', SERIES.A), junio);
    expect(r.realAcumulado).toBe(450_000 * EUR); expect(r.prevision).toBe((450 + 70 + 75) * 1000 * EUR);
    expect(r.perdidaCancelacion).toBe((80 + 95 + 120 + 150) * 1000 * EUR); expect(r.previsionProvisional).toBe(false);
  });
  it('el cambio de ejercicio empieza sin meses cerrados', () => {
    const r = uno([{ mes: 1, medida: 'plan', importeCts: 100 }, { mes: 1, medida: 'prevision', importeCts: 100 }], { ejercicio: 2027, ultimoCerrado: 0 });
    expect(r.planAcumulado).toBeNull(); expect(r.prevision).toBe(100);
  });
});

describe('atribución y destino de los conceptos', () => {
  const c: Contexto = { ejercicio: 2026, ultimoCerrado: 1 };
  const linea = (concepto: Concepto, importeCts: number, enEbitda: boolean | null) => valor({ iniciativaId: 'X', lineaId: concepto, mes: 1, medida: 'real', concepto, importeCts, enEbitda });
  it('ventas, inversión e inventario no inflan el EBITDA y los costes restan', () => {
    const r = calcularIniciativa(ini('X'), [linea('ventas_netas', 9000, false), linea('margen_incremental', 1000, true), linea('coste_operativo', 200, true), linea('capital_circulante', 5000, false), linea('inversion', 700, false), linea('efecto_puntual', 300, null)], c);
    expect(r.realAcumulado).toBe(800);
  });
  it('un efecto puntual solo entra si Finanzas lo clasifica y se separa del recurrente', () => {
    const r = calcularIniciativa(ini('X'), [linea('margen_incremental', 1000, true), linea('efecto_puntual', 300, true), linea('coste_implantacion', 100, true)], c);
    expect([r.realAcumulado, r.recurrenteAnual, r.puntualAnual]).toEqual([1200, 1000, 200]);
  });
  it('un reparto suma una sola vez, también con céntimos indivisibles', () => {
    for (const importe of [100_001, 1, -333, 10_000_000]) {
      const v = [valor({ iniciativaId: 'P', mes: 1, medida: 'real', importeCts: importe, desdePb: 0, hastaPb: 6000 }), valor({ iniciativaId: 'Q', mes: 1, medida: 'real', importeCts: importe, desdePb: 6000, hastaPb: 10000 })];
      const t = agregar([calcularIniciativa(ini('P'), v, c), calcularIniciativa(ini('Q'), v, c)]);
      expect(t.realAcumulado).toBe(importe);
    }
  });
});

describe('objetivos', () => {
  const o = (ambito: Objetivo['ambito'], id: string | null, importeCts: number): Objetivo => ({ ambito, programaId: ambito === 'programa' ? id : null, frenteId: ambito === 'frente' ? id : null, iniciativaId: ambito === 'iniciativa' ? id : null, importeCts });
  const objetivos = [o('grupo', null, 1000), o('programa', 'p', 700), o('frente', 'f1', 300), o('frente', 'f2', 350), o('iniciativa', 'i1', 90)];
  const pedir = (x: Partial<Parameters<typeof objetivoDelAmbito>[0]>) => objetivoDelAmbito({ objetivos, iniciativas: [], plan: 555, total: false, programas: [], frentes: [], soloEstructura: true, ...x });
  it('no suma un padre con sus hijos', () => {
    expect(pedir({ total: true, programas: ['p'], frentes: ['f1', 'f2'] })).toMatchObject({ importe: 1000, origen: 'grupo' });
    expect(pedir({ programas: ['p'], frentes: ['f1', 'f2'] })).toMatchObject({ importe: 700, origen: 'programa' });
    expect(pedir({ frentes: ['f1', 'f2'] })).toMatchObject({ importe: 650, origen: 'frente' });
  });
  it('usa el plan como referencia y lo dice cuando no hay objetivo', () => {
    expect(pedir({ iniciativas: ['i1', 'i2'], soloEstructura: false })).toMatchObject({ importe: 555, origen: 'plan' });
    expect(pedir({ iniciativas: ['i1'], soloEstructura: false })).toMatchObject({ importe: 90, origen: 'iniciativa' });
  });
  it('la cascada empieza por la diferencia entre objetivo y plan asignado', () => {
    const p = cascada({ importe: 1000, origen: 'grupo', descripcion: '' }, 800, [{ clave: 'x', nombre: 'X', plan: 800, prevision: 750 }]);
    expect(p.map((x) => [x.clave, x.importe])).toEqual([['objetivo', 1000], ['asignacion', -200], ['x', -50], ['prevision', 750]]);
  });
});

describe('estados e indicadores', () => {
  const h = (o: object) => ({ id: '1', titulo: 'Hito', critico: false, imprescindible: true, avance: 0, peso: 1, fechaInicio: null, fechaComprometida: '2026-06-01', fechaPrevista: null, fechaReal: null, ...o });
  it('aplica los umbrales de captura', () => {
    const s = (cap: number) => semaforoFinanciero({ captura: cap, planAcumulado: 1, realAcumulado: 1, desviacionAcumulada: 0, faltantes: [] }, REGLAS_INICIALES).color;
    expect([s(95), s(94.99), s(85), s(84.99)]).toEqual(['verde', 'ambar', 'ambar', 'rojo']);
  });
  it('clasifica la ejecución', () => {
    expect(semaforoEjecucion([h({ critico: true })], [], '2026-06-02').color).toBe('rojo');
    expect(semaforoEjecucion([h({})], [], '2026-06-02').color).toBe('ambar');
    expect(semaforoEjecucion([h({})], [], '2026-06-01').color).toBe('verde');
    expect(semaforoEjecucion([h({})], ['Proveedor'], '2026-05-01').color).toBe('ambar');
    expect(semaforoEjecucion([h({ fechaReal: '2026-07-01', avance: 100, critico: true })], [], '2026-08-01').color).toBe('verde');
  });
  it('calcula el avance ponderado o indica que falta plan', () => {
    expect(avancePonderado([{ avance: 100, peso: 3 }, { avance: 0, peso: 1 }])).toBe(75);
    expect(avancePonderado([{ avance: 100, peso: null }])).toBeNull(); expect(avancePonderado([{ avance: 100, peso: 0 }])).toBeNull();
  });
  it('interpreta una bajada de la merma como mejora', () => {
    expect(leerIndicador({ sentido: 'bajar', base: 4, objetivo: 3 }, [3.8, 3.5])).toMatchObject({ estado: 'mejora', avance: 50 });
    expect(leerIndicador({ sentido: 'subir', base: 80, objetivo: 90 }, [82, 81]).estado).toBe('empeora');
  });
  it('solo anualiza un ritmo representativo', () => {
    const rec = A.meses.map((m) => m.real);
    expect(ritmoAnualizado(A.meses, rec, true).importe).toBeNull();
    expect(ritmoAnualizado(A.meses, rec, false).importe).toBe(95_000 * EUR * 12);
  });
});
