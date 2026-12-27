import { cifra, dialogo, estado, expect, ficha, test } from './base';

test('la navegación, las pestañas y los filtros conservan el contexto al volver de una ficha', async ({ como }) => {
  const p = await como('direccion'); await p.goto('/libro/iniciativas'); await expect(p.getByRole('row', { name: /LAC-/ }).nth(7)).toBeVisible();
  await p.getByRole('button', { name: 'Etapa' }).first().click(); await p.getByRole('checkbox', { name: /L3/ }).check(); await p.keyboard.press('Escape'); await expect(p.getByRole('row', { name: /LAC-/ })).toHaveCount(3); const filtrada = p.url(); expect(filtrada).toContain('etapa=3');
  await p.getByRole('link', { name: estado().datos.c, exact: true }).click(); await expect(ficha(p)).toBeVisible(); await ficha(p).getByRole('link', { name: 'Hitos', exact: true }).click(); await expect(ficha(p).getByRole('heading', { name: 'Hitos', level: 2 })).toBeVisible();
  await ficha(p).getByRole('button', { name: /Cerrar/ }).first().click(); await expect(ficha(p)).toHaveCount(0); expect(new URL(p.url()).searchParams.get('etapa')).toBe('3'); await expect(p.getByRole('row', { name: /LAC-/ })).toHaveCount(3);
  await p.getByRole('link', { name: 'Hitos', exact: true }).click(); await expect(p).toHaveURL(/\/libro\/hitos.*etapa=3/); await p.getByRole('link', { name: 'Paneles', exact: true }).click(); await expect(p).toHaveURL(/etapa=3/);
  await p.goBack(); await expect(p).toHaveURL(/\/libro\/hitos/); await p.reload(); await expect(p).toHaveURL(/etapa=3/);
});

test('un indicador abre la lista filtrada y desde ella se llega al importe mensual y su evidencia', async ({ como }) => {
  const { a } = estado().datos; const p = await como('finanzas'); await p.goto('/paneles/comite'); await p.locator('a.cifra-clave', { hasText: 'Real validado' }).click(); await expect(p).toHaveURL(/\/libro\/(iniciativas|impactos)/);
  if (!p.url().includes('impactos')) await p.getByRole('link', { name: 'Impactos', exact: true }).click(); await p.getByRole('link', { name: a, exact: true }).first().click(); await expect(ficha(p).getByRole('heading', { name: 'Impactos', level: 2 })).toBeVisible();
  await ficha(p).getByRole('button', { name: 'Real', exact: true }).click(); await expect(ficha(p).getByRole('row', { name: /^enero/ }).first()).toContainText('40'); const enlace = ficha(p).getByRole('row', { name: /^enero/ }).first().getByRole('link').or(ficha(p).getByRole('row', { name: /^enero/ }).first().getByRole('button')); await expect(enlace.first()).toBeVisible();
  const [descarga] = await Promise.all([p.waitForEvent('download'), enlace.first().click()]); expect(descarga.suggestedFilename()).toMatch(/\.\w+$/); expect(descarga.url()).toContain('firma=');
});

test('una vista guardada recupera filtros, columnas, agrupación y orden, y los subtotales cuadran', async ({ como }) => {
  const p = await como('transformacion'); await p.goto('/libro/iniciativas?agrupa=&etapa=3,4&grupo=etapa'); await p.getByRole('button', { name: 'Plan anual', exact: true }).click(); await p.getByRole('button', { name: 'Personalizar' }).click(); await dialogo(p).getByRole('checkbox', { name: 'Programa' }).check(); await dialogo(p).getByRole('button', { name: /Aplicar|Guardar/ }).click(); await expect(p.getByRole('columnheader', { name: 'Programa' })).toBeVisible();
  await p.getByRole('button', { name: 'Guardar vista' }).click(); await dialogo(p).getByLabel('Nombre de la vista').fill('Etapas avanzadas'); await dialogo(p).getByRole('button', { name: 'Guardar', exact: true }).click(); await expect(p.getByRole('link', { name: 'Etapas avanzadas' })).toBeVisible();
  await p.goto('/libro/iniciativas'); await p.getByRole('link', { name: 'Etapas avanzadas' }).click(); await expect(p.getByRole('columnheader', { name: 'Programa' })).toBeVisible(); await expect(p.locator('.fila-grupo')).toHaveCount(2); await expect(p.getByLabel('Agrupar por')).toHaveValue('etapa'); await expect(p.getByRole('columnheader', { name: 'Plan anual' })).toHaveAttribute('aria-sort', /ascending|descending/); await expect(p.getByRole('row', { name: /LAC-/ })).toHaveCount(4);
  const numeros = async (l: import('@playwright/test').Locator) => (await l.allInnerTexts()).map((t) => Number(t.replace(/[^\d,−-]/g, '').replace('−', '-').replace(',', '.')) || 0); const col = (await p.getByRole('columnheader').allInnerTexts()).findIndex((t) => t.trim() === 'Plan anual') + 1; const celda = `:scope > :nth-child(${col})`;
  const filas = (await numeros(p.locator('tbody tr:not(.fila-grupo)').locator(celda))).reduce((s, x) => s + x, 0); const grupos = (await numeros(p.locator('.fila-grupo').locator(celda))).reduce((s, x) => s + x, 0); const [total] = await numeros(p.locator('tfoot tr').locator(celda)); expect(filas).toBe(1572); expect(grupos).toBe(filas); expect(total).toBe(filas);
});

test('cascada, serie, matriz y tabla usan los mismos filtros y concilian con el libro', async ({ como }) => {
  const { a, b } = estado().datos; const p = await como('direccion'); const filtro = `codigo=${a},${b}`; await p.goto(`/paneles/comite?${filtro}`);
  await expect(cifra(p, 'Objetivo anual')).toHaveText('1.500 miles €'); await expect(cifra(p, 'Plan acumulado')).toHaveText('750 miles €'); await expect(cifra(p, 'Real validado')).toHaveText('615 miles €'); await expect(cifra(p, 'Captura')).toHaveText('82 %'); await expect(cifra(p, 'Previsión anual')).toHaveText('1.330 miles €'); await expect(cifra(p, 'Desviación anual')).toHaveText('−170 miles €'); await expect(cifra(p, 'Valor en riesgo')).toHaveText('200 miles €');
  await p.locator('.tarjeta', { hasText: 'Del objetivo a la previsión' }).getByRole('button', { name: 'Tabla' }).click(); const cascada = p.locator('.tarjeta', { hasText: 'Del objetivo a la previsión' }).getByRole('table'); await expect(cascada).toContainText('1.500'); await expect(cascada).toContainText('−200'); await expect(cascada).toContainText('+30'); await expect(cascada).toContainText('1.330');
  await p.locator('.tarjeta', { hasText: 'Plan, real y previsión por mes' }).getByRole('button', { name: 'Tabla' }).click(); const serie = p.locator('.tarjeta', { hasText: 'Plan, real y previsión por mes' }).getByRole('table'); await expect(serie).toContainText('140'); await expect(serie).toContainText('155');
  await p.goto(`/paneles/oficina?${filtro}`); const matriz = p.locator('.tarjeta', { hasText: 'Iniciativas por etapa y estado semanal' }).getByRole('row', { name: /^Total/ }); await expect(matriz.getByRole('cell').last()).toHaveText('2');
  await p.goto(`/libro/iniciativas?${filtro}`); const total = p.locator('tfoot tr'); for (const x of ['1.500', '750', '615', '82 %', '1.330', '200']) await expect(total).toContainText(x);
});

test('la ayuda contextual identifica el requisito que falta y abre el campo preciso', async ({ como }) => {
  const { d } = estado().datos; const p = await como('responsable'); await p.goto(`/libro/iniciativas?ficha=${d}`); const panel = ficha(p).locator('.ficha-panel'); await expect(panel).toContainText('L3 · Planificada'); await panel.getByRole('link', { name: 'Hitos con fechas y responsables' }).click(); await expect(ficha(p).getByRole('heading', { name: 'Hitos', level: 2 })).toBeVisible(); expect(p.url()).toContain('seccion=hitos');
  await panel.getByRole('link', { name: 'Plan por mes completo', exact: true }).click(); await expect(ficha(p).getByRole('heading', { name: 'Impactos', level: 2 })).toBeVisible(); await expect(ficha(p).getByRole('button', { name: 'Plan', exact: true })).toHaveAttribute('aria-pressed', 'true'); await expect(ficha(p).locator('[data-celda]').first()).toBeVisible();
  // Cada requisito de cada etapa lleva a un campo que existe.
  const f = await (await p.request.get(`/api/iniciativas/por-codigo/${d}`)).json(); const destinos = new Map((Object.values(f.requisitos).flat() as Array<{ seccion: string; campo: string; titulo: string }>).map((r) => [`${r.seccion}/${r.campo}`, r.titulo])); expect(destinos.size).toBeGreaterThan(12);
  for (const [k, titulo] of destinos) { const [seccion, campo] = k.split('/'); await p.goto(`/libro/iniciativas?ficha=${d}&seccion=${seccion}&campo=${campo}`); await expect(ficha(p).locator('.destacado'), `${titulo} (${k})`).toBeVisible(); }
});
