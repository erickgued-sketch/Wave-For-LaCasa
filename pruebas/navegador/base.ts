import { readFileSync } from 'node:fs';
import { expect, test as base, type Browser, type Page } from '@playwright/test';
import { codigoTotp, pasoTotp } from '../../src/server/seguridad';

export interface Estado { urls: { vacia: string; cartera: string }; invitacion: string; personas: Record<string, { id: string; correo: string; nombre: string; clave: string; cookie: string; secreto?: string }>; datos: Record<'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'solicitud' | 'reunion', string> & { anio: number } }
export const estado = (): Estado => JSON.parse(readFileSync('test-results/estado-navegador.json', 'utf8')) as Estado;
export const totp = (secreto: string, desfase = 0) => codigoTotp(secreto, pasoTotp() + desfase);

/** Abre páginas como cada persona y falla si la aplicación deja errores en la consola. */
export const test = base.extend<{ como: (persona: string, o?: { ancho?: number; alto?: number; movil?: boolean }) => Promise<Page>; vigilar: (p: Page) => void }>({
  vigilar: async ({}, usar) => { const errores: string[] = []; await usar((p) => { p.on('pageerror', (e) => errores.push(`excepción: ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/status of (401|403|404|409|410|422)/.test(m.text())) errores.push(m.text()); }); }); expect(errores, 'errores en la consola del navegador').toEqual([]); },
  como: async ({ browser, vigilar }: { browser: Browser; vigilar: (p: Page) => void }, usar) => {
    const cerrar: Array<() => Promise<void>> = [];
    await usar(async (persona, o = {}) => {
      const e = estado(); const p = e.personas[persona]!; const [name, value] = p.cookie.split('=') as [string, string];
      const c = await browser.newContext({ baseURL: e.urls.cartera, locale: 'es-ES', timezoneId: 'Europe/Madrid', viewport: { width: o.ancho ?? 1440, height: o.alto ?? 900 }, hasTouch: o.movil, isMobile: o.movil }); await c.addCookies([{ name, value, url: e.urls.cartera }]); cerrar.push(() => c.close());
      const pagina = await c.newPage(); vigilar(pagina); return pagina;
    }); for (const f of cerrar) await f();
  },
});
export { expect };
export const dialogo = (p: Page) => p.getByRole('dialog').last();
/** Cuadro lateral de la ficha abierta. */
export const ficha = (p: Page) => p.locator('.ficha');
/** Importe mostrado por un indicador del panel. */
export const cifra = (p: Page, nombre: string) => p.locator('.cifra-clave', { hasText: nombre }).locator('.valor');
