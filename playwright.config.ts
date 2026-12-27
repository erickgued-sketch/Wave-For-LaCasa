import { defineConfig } from '@playwright/test';

// Las pruebas de navegador usan instalaciones desechables que crea pruebas/navegador/servidor.ts.
export default defineConfig({
  testDir: 'pruebas/navegador', outputDir: 'test-results/navegador', fullyParallel: true, workers: process.env.CI ? 2 : 4, forbidOnly: Boolean(process.env.CI), retries: 0, timeout: 30_000, expect: { timeout: 6_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]] : [['list']],
  use: { locale: 'es-ES', timezoneId: 'Europe/Madrid', viewport: { width: 1440, height: 900 }, trace: 'off', screenshot: 'only-on-failure', actionTimeout: 8_000 },
  webServer: { command: 'node --import tsx pruebas/navegador/servidor.ts', url: 'http://127.0.0.1:4572/salud', timeout: 90_000, reuseExistingServer: false, gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 }, stdout: 'ignore' },
  projects: [
    { name: 'instalacion', testMatch: 'instalacion.spec.ts' },
    { name: 'cartera', testIgnore: ['instalacion.spec.ts', 'cierre.spec.ts'] },
    // Cambia previsiones y cierra un mes: se ejecuta cuando las demás han terminado de comprobar cifras.
    { name: 'cierre', testMatch: 'cierre.spec.ts', dependencies: ['cartera'] },
  ],
});
