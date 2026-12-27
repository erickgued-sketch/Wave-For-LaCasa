// Series exclusivas del entorno efímero de pruebas. No se importan desde src/.
export const SERIES = {
  A: {
    plan: [60, 80, 90, 110, 120, 140, 80, 75, 80, 95, 120, 150],
    real: [40, 55, 70, 85, 90, 110],
    prevision: [null, null, null, null, null, null, 70, 75, 85, 90, 105, 125],
  },
  B: {
    plan: Array.from({ length: 12 }, () => 25),
    real: [25, 26, 27, 28, 29, 30],
    prevision: [null, null, null, null, null, null, 25, 26, 27, 28, 29, 30],
  },
} as const;
/** Miles de euros a céntimos. Única conversión de las series. */
export const milesACentimos = (v: number) => v * 100_000;
export const suma = (l: ReadonlyArray<number | null>) => l.reduce<number>((s, v) => s + (v ?? 0), 0);
