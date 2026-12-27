import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unidad', include: ['pruebas/unidad/**/*.test.ts'] } },
      { test: { name: 'integracion', include: ['pruebas/integracion/**/*.test.ts'], globalSetup: ['pruebas/integracion/preparar.ts'], testTimeout: 60_000, hookTimeout: 120_000 } },
    ],
  },
});
