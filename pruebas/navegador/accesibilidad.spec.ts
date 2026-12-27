import { readFileSync } from 'node:fs';
import { estado, expect, ficha, test } from './base';

const axe = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
const RUTAS = (d: ReturnType<typeof estado>['datos']) => ['/inicio', '/paneles/mi-trabajo', '/paneles/comite', '/paneles/oficina', '/paneles/impacto-financiero', '/paneles/plan', '/paneles/aprobaciones', '/libro/iniciativas', '/libro/hitos', '/libro/indicadores', '/libro/impactos', '/libro/riesgos', '/libro/acciones', '/reuniones', `/reuniones/${d.reunion}`, '/reuniones/cortes', '/importar', '/cuenta', '/ayuda', '/administracion/objetivos', '/administracion/reglas'];
const FICHA = (d: ReturnType<typeof estado>['datos']) => ['resumen', 'requisitos', 'semanal', 'cronograma', 'impactos', 'caso', 'hitos', 'indicadores', 'riesgos', 'evidencias', 'historial'].map((s) => `/libro/iniciativas?ficha=${d.a}&seccion=${s}`);
const ADMIN = ['puesta-en-marcha', 'organizacion', 'estructura', 'equipo', 'auditoria', 'supervision'].map((s) => `/administracion/${s}`);

for (const [nombre, ancho, alto, movil] of [['escritorio', 1440, 900, false], ['portátil', 1280, 800, false], ['móvil', 390, 844, true]] as const) {
  for (const parte of ['vistas', 'ficha y administración'] as const) test(`${nombre} (${ancho} px), ${parte}: nada desborda ni se corta y se cumple WCAG A y AA`, async ({ como }) => {
    test.setTimeout(60_000); const d = estado().datos; const abrir = (quien: string) => como(quien, { ancho, alto, movil });
    const reglas = new Map<string, string[]>(); const anotar = (que: string, ruta: string) => reglas.set(que, [...(reglas.get(que) ?? []), ruta]); const recorrer = async (p: import('@playwright/test').Page, rutas: string[]) => { for (const ruta of rutas) {
      await p.goto(ruta); await expect(p.locator('.cargando')).toHaveCount(0); await expect(p.locator('h1').first(), `${ruta} sin título`).toBeAttached(); await p.evaluate(axe);
      const r = await p.evaluate(async () => {
        const nombre = (e: Element) => `${e.tagName.toLowerCase()}.${e.className} «${(e.textContent ?? '').trim().slice(0, 40)}»`; const visible = (e: HTMLElement) => e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden';
        const cortados = [...document.querySelectorAll<HTMLElement>('main button, .ficha button, main h1:not(.solo-lector), main h2, .cifra-clave .valor, .cifra-clave .etiqueta, nav a')].filter((e) => visible(e) && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX !== 'visible' && (getComputedStyle(e).textOverflow !== 'ellipsis' || getComputedStyle(e).display.includes('flex'))).map(nombre);
        const { violations } = await (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: string[]; failureSummary: string }> }> }> } }).axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], resultTypes: ['violations'] });
        return { desborda: document.documentElement.scrollWidth - innerWidth, cortados, axe: violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} (${n.failureSummary.split('\n')[1]?.trim().slice(0, 140)})`).join(' | ')}`) };
      });
      if (r.desborda > 0) anotar(`desborda ${r.desborda} px`, ruta); for (const x of new Set(r.cortados)) anotar(`texto cortado en ${x}`, ruta); for (const x of r.axe) anotar(x, ruta);
    } };
    if (parte === 'vistas') await recorrer(await abrir('transformacion'), RUTAS(d)); else await Promise.all([abrir('transformacion').then((p) => recorrer(p, FICHA(d))), abrir('admin').then((p) => recorrer(p, ADMIN))]); expect([...reglas].map(([que, rutas]) => `${que} → ${rutas.length} vistas: ${rutas.slice(0, 3).join(', ')}`)).toEqual([]);
  });
}

test('la aplicación se maneja con el teclado y devuelve el foco al cerrar', async ({ como }) => {
  const { c } = estado().datos; const p = await como('responsable'); await p.goto(`/libro/iniciativas?codigo=${c}`); await expect(p.getByRole('row', { name: new RegExp(c) })).toBeVisible();
  const foco = () => p.evaluate(() => { const e = document.activeElement; return `${e?.tagName.toLowerCase()} «${(e?.getAttribute('aria-label') ?? e?.textContent ?? '').trim().slice(0, 40)}»${document.hasFocus() ? '' : ' (ventana sin foco)'}`; });
  await p.keyboard.press('Tab'); await expect.poll(foco).toBe('a «Ir al contenido»'); await p.keyboard.press('Enter'); await expect(p.locator('#contenido')).toBeFocused();
  const enlace = p.getByRole('link', { name: c, exact: true }); await enlace.focus(); await p.keyboard.press('Enter'); await expect(ficha(p)).toBeVisible(); expect(await p.evaluate(() => Boolean(document.activeElement?.closest('.ficha')))).toBe(true); await p.keyboard.press('Escape'); await expect(ficha(p)).toHaveCount(0); await expect(enlace).toBeFocused();
  await p.getByRole('button', { name: /^Editar iniciativa/ }).focus(); await p.keyboard.press('Enter'); await expect(p.getByLabel(`Iniciativa de ${c}`)).toBeFocused(); await p.keyboard.press('Escape'); await expect(p.getByRole('button', { name: /^Editar iniciativa/ })).toBeFocused();
  const menu = p.getByRole('banner').getByRole('button', { name: 'Crear', exact: true }); await menu.focus(); await p.keyboard.press('Enter'); await expect(p.locator('.menu')).toBeVisible(); await p.keyboard.press('Tab'); await p.keyboard.press('Escape'); await expect(p.locator('.menu')).toHaveCount(0); await expect(menu).toBeFocused();
});

test('los cambios de otra persona llegan sin quitar el foco del teclado', async ({ como }) => {
  const { c } = estado().datos; const [p, q] = await Promise.all([como('transformacion'), como('responsable')]);
  await p.goto(`/libro/iniciativas?codigo=${c}`); const enlace = p.getByRole('link', { name: c, exact: true }); await expect(enlace).toBeVisible(); await enlace.focus(); await p.waitForResponse((r) => r.url().endsWith('/api/cambios'));
  const texto = `Comentario de foco ${Date.now()}`; await q.goto(`/libro/iniciativas?ficha=${c}&seccion=historial`);
  await q.getByLabel('Nuevo comentario').fill(texto); const cartera = p.waitForResponse((r) => r.url().includes('/api/cartera'), { timeout: 12_000 }); await q.getByRole('button', { name: /^(Comentar|Publicar|Enviar)/ }).click(); await cartera; await expect(enlace).toBeFocused();
});
