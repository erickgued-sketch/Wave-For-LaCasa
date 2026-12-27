// Recuento de errores no controlados. Solo guarda la ruta registrada y el código, nunca datos de la petición.
const cuenta = new Map<string, number>();
export const anotarError = (ruta: string, codigo?: string) => { const k = `${ruta} (${codigo ?? 'sin código'})`; cuenta.set(k, (cuenta.get(k) ?? 0) + 1); };
/** Resumen de los errores desde la última recogida, o null si no hubo ninguno. */
export function recogerErrores(): string | null {
  if (!cuenta.size) return null;
  const l = [...cuenta].sort((a, b) => b[1] - a[1]); const total = l.reduce((s, x) => s + x[1], 0); cuenta.clear();
  return `${total} ${total === 1 ? 'error' : 'errores'}: ${l.slice(0, 5).map(([k, n]) => `${k} ×${n}`).join(', ')}`;
}
