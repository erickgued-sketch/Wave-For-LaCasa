import type { Page } from '@playwright/test';
import { cifra, dialogo, estado, expect, ficha, test } from './base';

test.describe.configure({ mode: 'serial' });
const JULIO = `cierre=${new Date().getFullYear() - 1}-7`;
const panel = async (p: Page, valores: Record<string, string>) => { const { a, b } = estado().datos; await p.goto(`/paneles/comite?codigo=${a},${b}`); for (const [k, v] of Object.entries(valores)) await expect(cifra(p, k), k).toHaveText(v); };
const escribirJulio = async (p: Page, codigo: string, vista: 'Previsión' | 'Real', importe: string) => { await p.goto(`/libro/iniciativas?ficha=${codigo}&seccion=impactos`); await ficha(p).getByRole('button', { name: vista, exact: true }).click(); const celda = ficha(p).getByRole('textbox', { name: /, julio$/i }).first(); await celda.fill(importe); await celda.press('Tab'); await ficha(p).getByRole('button', { name: `Guardar ${vista.toLowerCase()}` }).click(); };
const declarar = async (p: Page, motivo?: string) => { const d = dialogo(p); await d.getByLabel(/Archivo de evidencia/).setInputFiles({ name: 'extracto-julio.txt', mimeType: 'text/plain', buffer: Buffer.from('Extracto contable de prueba') }); await d.getByLabel('Referencia de origen').fill('Asiento de prueba 7'); if (motivo) await d.getByLabel('Justificación de la rectificación').fill(motivo); await d.getByRole('button', { name: 'Declarar' }).click(); await expect(p.getByText('Reales declarados. Finanzas debe validarlos.')).toBeVisible(); };

test('cambiar la previsión de julio actualiza el año y la exposición sin tocar el histórico', async ({ como }) => {
  const { a } = estado().datos; const [d, r] = await Promise.all([como('direccion'), como('responsable')]); await panel(d, { 'Previsión anual': '1.330 miles €', Captura: '82 %', 'Valor en riesgo': '200 miles €' });
  await escribirJulio(r, a, 'Previsión', '90000'); await dialogo(r).getByRole('textbox').fill('Entrada anticipada del nuevo formato'); await dialogo(r).getByRole('button', { name: 'Guardar' }).click(); await expect(r.getByText('Previsión guardada')).toBeVisible();
  // La pantalla ya abierta de Dirección se pone al día sola.
  await expect(cifra(d, 'Previsión anual')).toHaveText('1.350 miles €', { timeout: 15_000 }); await expect(cifra(d, 'Valor en riesgo')).toHaveText('180 miles €'); await expect(cifra(d, 'Captura')).toHaveText('82 %'); await expect(cifra(d, 'Real validado')).toHaveText('615 miles €'); await expect(cifra(d, 'Plan acumulado')).toHaveText('750 miles €');
  await d.goto(`/paneles/comite?codigo=${a}`); await expect(cifra(d, 'Previsión anual')).toHaveText('1.020 miles €'); await ficha(r).getByRole('button', { name: 'Comparar versiones' }).click(); await expect(ficha(r)).toContainText('Entrada anticipada del nuevo formato');
});

test('julio se declara, se valida, se concilia, se cierra y se rectifica conservando el cierre original', async ({ como }) => {
  test.setTimeout(60_000); const { a, b, c } = estado().datos; const [r, f, d] = await Promise.all([como('responsable'), como('finanzas'), como('direccion')]);
  await test.step('lo declarado no cuenta hasta que Finanzas lo valida', async () => {
    await escribirJulio(r, a, 'Real', '85000'); await declarar(r); await escribirJulio(r, b, 'Real', '35.000,50'); await declarar(r); await panel(d, { 'Real validado': '615 miles €' });
    await f.goto(`/paneles/impacto-financiero?${JULIO}`); await expect(f.getByRole('button', { name: 'Cerrar julio' })).toBeDisabled(); await expect(f.getByText('Real por validar')).toHaveCount(2); await f.getByRole('button', { name: 'Conciliar', exact: true }).first().waitFor({ state: 'visible' });
    await f.getByLabel('Seleccionar todos los importes por validar').check(); await f.getByRole('button', { name: 'Validar selección' }).click(); await expect(f.getByText('Real por validar')).toHaveCount(0); await panel(d, { 'Real validado': '615 miles €', Captura: '82 %' });
  });
  await test.step('las líneas sin real se documentan y las validadas se concilian', async () => {
    const pendientes = f.locator('.tarjeta', { hasText: 'Pendiente para cerrar' }); await pendientes.getByRole('row', { name: new RegExp(`Falta el real.*${c}`) }).getByRole('button', { name: 'Registrar excepción' }).click(); await dialogo(f).getByRole('textbox').fill('El proveedor factura en agosto'); await dialogo(f).getByRole('button', { name: 'Registrar excepción' }).click(); await expect(pendientes.getByRole('row', { name: new RegExp(`Falta el real.*${c}`) })).toHaveCount(0);
    const conciliar = f.locator('.tarjeta', { hasText: 'Conciliación con la fuente' }).getByRole('button', { name: 'Conciliar', exact: true }); for (let n = await conciliar.count(); n > 0; n--) { await conciliar.first().click(); await dialogo(f).getByLabel('Referencia de la fuente').fill('Balance de julio de prueba'); await dialogo(f).getByRole('button', { name: /Guardar|Conciliar/ }).click(); await expect(conciliar).toHaveCount(n - 1); }
  });
  await test.step('el cierre incorpora julio y bloquea el mes', async () => {
    await f.getByRole('button', { name: 'Cerrar julio' }).click(); await dialogo(f).getByRole('button', { name: /Cerrar/ }).last().click(); await expect(f.getByRole('main')).toContainText('v1 · original'); await panel(d, { 'Real validado': '735 miles €' });
    await r.goto(`/libro/iniciativas?ficha=${a}&seccion=impactos`); await ficha(r).getByRole('button', { name: 'Previsión', exact: true }).click(); await expect(ficha(r).getByRole('textbox', { name: /, agosto$/i }).first()).toBeVisible(); await expect(ficha(r).getByRole('textbox', { name: /, julio$/i })).toHaveCount(0);
  });
  await test.step('una rectificación crea la versión 2 y la 1 queda igual', async () => {
    await escribirJulio(r, a, 'Real', '80000'); await expect(dialogo(r)).toContainText('Rectificar un mes cerrado'); await declarar(r, 'Abono posterior del proveedor'); await panel(d, { 'Real validado': '735 miles €' });
    await f.goto('/paneles/aprobaciones'); await f.getByRole('row', { name: /Abono posterior/ }).getByRole('button', { name: 'Validar' }).click(); await expect(f.getByRole('row', { name: /Abono posterior/ })).toHaveCount(0); await panel(d, { 'Real validado': '730 miles €' });
    await f.goto(`/paneles/impacto-financiero?${JULIO}`); const v = f.locator('.tarjeta', { hasText: 'Versiones del cierre' }); await expect(v.getByRole('row', { name: /^v2/ })).toContainText('Abono posterior del proveedor');
    for (const [version, importe] of [['v1', '85'], ['v2', '80']] as const) { await v.getByRole('row', { name: new RegExp(`^${version}`) }).getByRole('button', { name: 'Ver detalle' }).click(); await expect(dialogo(f).getByRole('row', { name: new RegExp(a) })).toContainText(importe); await dialogo(f).getByRole('button', { name: /Cerrar/ }).first().click(); }
  });
});
