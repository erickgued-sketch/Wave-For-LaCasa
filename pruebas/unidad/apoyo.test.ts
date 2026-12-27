import { describe, expect, it } from 'vitest';
import { aCentimos, euros, eurosEditables, ErrorImporte } from '../../src/shared/dinero';
import { calcularCaso } from '../../src/shared/caso';
import { creaCiclo, efectoRetraso } from '../../src/shared/hitos';
import { evaluarEtapa, firmasPara, listaParaSolicitar, type DatosEtapa } from '../../src/shared/etapas';
import { REGLAS_INICIALES } from '../../src/shared/motor';
import { fechaMadrid, lunesDe } from '../../src/shared/dominio';

describe('importes', () => {
  it('lee importes en formato español', () => {
    expect(['1.234,56', '1234,5', '1.234', '1234.56', '-0,01', '(100)', '12.345.678,9 €'].map(aCentimos)).toEqual([123456, 123450, 123400, 123456, -1, -10000, 1234567890]);
  });
  it('rechaza textos ambiguos', () => { for (const t of ['', '1.23,4', 'abc', '1,2,3', '12.34.5']) expect(() => aCentimos(t)).toThrow(ErrorImporte); });
  it('presenta unidades sin perder precisión y distingue el dato ausente', () => {
    expect(euros(123456789)).toBe('1.234.568\u00a0€'); expect(euros(123456789, 'miles')).toBe('1.235\u00a0miles €'); expect(euros(123456789, 'millones')).toBe('1,23\u00a0M€');
    expect(euros(null)).toBe('Sin dato'); expect(euros(0)).toBe('0\u00a0€'); expect(eurosEditables(-1050)).toBe('-10,50');
  });
});
describe('caso de negocio', () => {
  it('calcula las plantillas con decimales exactos', () => {
    expect(calcularCaso('volumen_margen', { volumen: '100.000', margen: '0,35' }, 500_000, 0).netoCts).toBe(3_000_000);
    expect(calcularCaso('merma', { kilos: '1.000.000', merma_base: '4,2', merma_objetivo: '3,1', coste: '2,45' }, null, null).brutoCts).toBe(2_695_000);
    expect(calcularCaso('compras', { precio_base: '3,10', precio_nuevo: '2,95', volumen: '200000' }, null, 100_000).netoCts).toBe(2_900_000);
    expect(calcularCaso('precio_neto', { precio_nuevo: '1,05', precio_base: '1,00', unidades: '1.000.000' }, null, null).brutoCts).toBe(5_000_000);
    expect(calcularCaso('manual', { importe: '' }, null, null).error).toContain('Falta');
  });
});
describe('hitos', () => {
  const deps = [{ hitoId: 'b', predecesoraId: 'a' }, { hitoId: 'c', predecesoraId: 'b' }];
  it('detecta ciclos', () => { expect(creaCiclo(deps, 'a', 'c')).toBe(true); expect(creaCiclo(deps, 'c', 'a')).toBe(false); expect(creaCiclo([], 'a', 'a')).toBe(true); });
  it('propaga el retraso y respeta la holgura', () => {
    const h = (id: string, i: string, f: string) => ({ id, fechaInicio: i, fechaComprometida: f, fechaPrevista: f, fechaReal: null });
    const e = efectoRetraso([h('a', '2026-01-01', '2026-01-10'), h('b', '2026-01-10', '2026-01-20'), h('c', '2026-01-25', '2026-01-30')], deps, 'a', '2026-01-13');
    expect(e).toEqual([{ id: 'a', antes: '2026-01-10', despues: '2026-01-13', dias: 3 }, { id: 'b', antes: '2026-01-20', despues: '2026-01-23', dias: 3 }]);
  });
});
describe('requisitos de etapa', () => {
  const base: DatosEtapa = { titulo: 'T', problema: 'Problema', resultadoEsperado: 'Resultado', alcance: 'Alcance', indicadorInicial: 'Indicador', dependencias: 'Sin dependencias', frenteId: 'f', responsableId: 'u', sostenimientoId: null, fechaAnalisis: '2026-01-01', estimacionCts: 0, tipoBeneficio: 'recurrente', caso: null, lineas: [], hitos: [], riesgos: 1, indicadores: [], evidencias: [], cierres: [] };
  const claves = (d: DatosEtapa, n: 0 | 1 | 2 | 3 | 4 | 5) => evaluarEtapa(d, n, REGLAS_INICIALES, null).filter((q) => q.estado === 'pendiente').map((q) => q.clave);
  it('acepta una estimación de cero, porque es un dato', () => { expect(claves(base, 1)).toEqual([]); expect(claves({ ...base, estimacionCts: null }, 1)).toEqual(['estimacion']); });
  it('sin plan mensual completo no hay L3', () => {
    const linea = { id: 'l', concepto: 'ahorro_operativo' as const, enEbitda: true, clave: 'X', propia: true, planes: { 2026: [1, 2, 3] } };
    expect(claves({ ...base, lineas: [linea] }, 3)).toContain('plan_mensual');
    expect(claves({ ...base, lineas: [{ ...linea, planes: { 2026: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] } }] }, 3)).not.toContain('plan_mensual');
  });
  it('un hito crítico pendiente impide L4 aunque no sea imprescindible', () => {
    const h = { id: 'h', titulo: 'H', critico: true, imprescindible: false, avance: 50, peso: 1, fechaInicio: null, fechaComprometida: null, fechaPrevista: null, fechaReal: null, responsableId: 'u' };
    expect(claves({ ...base, hitos: [h] }, 4)).toContain('hitos_completos');
  });
  it('L5 exige cierres consecutivos y evidencia, no solo hitos', () => {
    const c = (mes: number, v: number | null) => ({ ejercicio: 2026, mes, recurrenteCts: v, puntualCts: null });
    expect(claves({ ...base, sostenimientoId: 'u', cierres: [c(3, 10), c(2, null), c(1, 10)] }, 5)).toEqual(['cierres', 'continuidad']);
    const ok = { ...base, sostenimientoId: 'u', cierres: [c(3, 10), c(2, 10), c(1, 10)], evidencias: [{ tipo: 'continuidad' as const, estado: 'aceptada' as const, hitoId: null }] };
    expect(listaParaSolicitar(evaluarEtapa(ok, 5, REGLAS_INICIALES, null))).toBe(true);
    expect(claves({ ...ok, tipoBeneficio: 'puntual' }, 5)).toContain('comprobante'); expect(claves({ ...ok, tipoBeneficio: 'no_financiero' }, 5)).toContain('evidencia_indicador');
  });
  it('un requisito devuelto bloquea la solicitud y uno fijo no se desactiva', () => {
    const l = evaluarEtapa(base, 1, REGLAS_INICIALES, { claves: ['alcance'], motivo: 'Impreciso' });
    expect(l.find((q) => q.clave === 'alcance')).toMatchObject({ estado: 'devuelto', detalle: 'Devuelto: Impreciso' }); expect(listaParaSolicitar(l)).toBe(false);
    const op = evaluarEtapa({ ...base, alcance: null, responsableId: null }, 1, { ...REGLAS_INICIALES, requisitosOpcionales: ['alcance', 'responsable'] }, null).map((q) => q.clave);
    expect(op).not.toContain('alcance'); expect(op).toContain('responsable');
  });
  it('las firmas dependen del tipo de beneficio', () => {
    expect(firmasPara('etapa', 5, 'no_financiero', REGLAS_INICIALES, 4)).toEqual(['lider_frente', 'transformacion']);
    expect(firmasPara('situacion', null, 'recurrente', REGLAS_INICIALES, 3, 'cancelar')).toEqual(['transformacion', 'finanzas']);
  });
});
describe('fechas de Madrid', () => {
  it('usa la fecha local y semanas de lunes a domingo', () => {
    expect(fechaMadrid(new Date('2026-06-30T22:30:00Z'))).toBe('2026-07-01'); expect(lunesDe('2026-12-27')).toBe('2026-12-21'); expect(lunesDe('2026-12-28')).toBe('2026-12-28');
  });
});
