import { dialogo, estado, expect, ficha, test } from './base';

test('el libro crea, edita, duplica sin reales, archiva y restaura, y todo se conserva al recargar', async ({ como }) => {
  const p = await como('transformacion'); const titulo = 'Idea de prueba del libro'; await p.goto('/libro/iniciativas');
  await p.getByRole('main').getByRole('button', { name: 'Nueva iniciativa' }).click(); await dialogo(p).getByLabel('Título').fill(titulo); await dialogo(p).getByLabel('Frente contable principal').selectOption({ index: 1 }); await dialogo(p).getByRole('button', { name: 'Crear iniciativa' }).click();
  const aviso = p.locator('.nota', { hasText: 'creada' }); await expect(aviso).toBeVisible(); const codigo = (await aviso.innerText()).match(/LAC-\d+/)![0]; await expect(ficha(p)).toContainText('L0'); await ficha(p).getByRole('button', { name: /Cerrar/ }).first().click();
  const fila = (c: string) => p.locator('tbody tr', { has: p.getByRole('link', { name: c, exact: true }) });
  await test.step('edición en la celda', async () => {
    await p.goto(`/libro/iniciativas?codigo=${codigo}`); await fila(codigo).getByRole('button', { name: /^Editar iniciativa/ }).click(); const campo = p.getByLabel(`Iniciativa de ${codigo}`); await campo.fill(`${titulo} corregida`); await campo.press('Enter'); await expect(p.getByText('Cambio guardado')).toBeVisible();
    await fila(codigo).getByRole('button', { name: /^Editar responsable/ }).click(); await p.getByLabel(`Responsable de ${codigo}`).selectOption({ label: 'Persona responsable' }); await expect(fila(codigo)).toContainText('Persona responsable');
    await p.reload(); await expect(fila(codigo)).toContainText(`${titulo} corregida`); await expect(fila(codigo)).toContainText('Persona responsable');
  });
  await test.step('una iniciativa con reales se duplica sin plan, previsión ni reales', async () => {
    const { a } = estado().datos; await p.goto(`/libro/iniciativas?codigo=${a}`); await p.getByRole('checkbox', { name: `Seleccionar ${a}` }).check(); await p.getByRole('button', { name: 'Duplicar' }).click(); const n = p.locator('.nota', { hasText: 'creada como borrador' }); await expect(n).toBeVisible(); const copia = (await n.innerText()).match(/LAC-\d+/)![0];
    const d = await (await p.request.get(`/api/iniciativas/por-codigo/${copia}`)).json(); expect(d.iniciativa.etapa).toBe(0); expect(d.valores.filter((v: { escenario: string; estado: string }) => v.escenario !== 'plan' || v.estado !== 'borrador')).toEqual([]); expect(d.lineas.length).toBeGreaterThan(0); expect(d.evidencias).toEqual([]);
    await p.goto(`/libro/iniciativas?codigo=${copia}`); await archivar(copia);
  });
  async function archivar(c: string) { await p.getByRole('checkbox', { name: `Seleccionar ${c}` }).check(); await p.getByRole('button', { name: 'Archivar', exact: true }).click(); await dialogo(p).getByRole('textbox').fill('Prueba de archivo'); await dialogo(p).getByRole('button', { name: 'Archivar' }).click(); await expect(p.getByText('1 archivadas').or(p.getByText('1 archivada'))).toBeVisible(); await expect(fila(c)).toHaveCount(0); }
  await test.step('archivar y restaurar', async () => {
    await p.goto(`/libro/iniciativas?codigo=${codigo}`); await archivar(codigo); await p.getByLabel('Incluir archivadas').check(); await expect(fila(codigo)).toHaveCount(1); await p.getByRole('checkbox', { name: `Seleccionar ${codigo}` }).check(); await p.getByRole('button', { name: 'Restaurar' }).click(); await dialogo(p).getByRole('textbox').fill('Prueba de restauración'); await dialogo(p).getByRole('button', { name: 'Restaurar' }).click(); await expect(p.getByText(/1 restaurada/)).toBeVisible();
    await p.getByLabel('Incluir archivadas').uncheck(); await expect(fila(codigo)).toHaveCount(1); await p.reload(); await expect(fila(codigo)).toContainText(`${titulo} corregida`); await archivar(codigo);
  });
});

test('dos sesiones comparten cambios y una edición concurrente se resuelve sin perder datos', async ({ como }) => {
  const { e } = estado().datos; const [uno, dos] = await Promise.all([como('responsable'), como('lider')]); const url = `/libro/iniciativas?codigo=${e}`; await Promise.all([uno.goto(url), dos.goto(url)]);
  const editar = async (p: typeof uno, t: string) => { await p.getByRole('button', { name: /^Editar iniciativa/ }).click(); await p.getByLabel(`Iniciativa de ${e}`).fill(t); };
  await editar(uno, 'Versión de la sesión uno'); await editar(dos, 'Versión de la sesión dos'); await uno.keyboard.press('Enter'); await expect(uno.getByText('Cambio guardado')).toBeVisible(); await dos.getByLabel(`Iniciativa de ${e}`).press('Enter');
  await expect(dialogo(dos)).toContainText('Versión de la sesión uno'); await expect(dialogo(dos)).toContainText('Versión de la sesión dos'); await dialogo(dos).getByRole('button', { name: 'Guardar mi versión' }).click(); await expect(dos.getByRole('row', { name: new RegExp(e) })).toContainText('Versión de la sesión dos');
  // El cambio de la otra persona llega sin recargar la página.
  await expect(uno.getByRole('row', { name: new RegExp(e) })).toContainText('Versión de la sesión dos', { timeout: 20_000 });
  await uno.goto(`/libro/iniciativas?ficha=${e}&seccion=historial`); await expect(ficha(uno)).toContainText('Versión de la sesión uno'); await expect(ficha(uno)).toContainText('Versión de la sesión dos'); await expect(ficha(uno)).toContainText('Persona responsable');
});
