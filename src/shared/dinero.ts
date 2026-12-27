// Importes en céntimos enteros. Solo se redondea al presentar.
export type Centimos = number;

const LIMITE = Number.MAX_SAFE_INTEGER;

export class ErrorImporte extends Error {}

/** Convierte un decimal escrito en español o con punto decimal en una fracción exacta. */
export function decimalExacto(texto: string | number): { entero: bigint; escala: number } {
  let t = String(texto).trim().replace(/[\s\u00a0€]/g, '').replace(/^[−–]/, '-');
  const negativo = /^\(.*\)$/.test(t);
  if (negativo) t = t.slice(1, -1);
  if (t.includes(',')) {
    if (!/^[+-]?(\d{1,3}(\.\d{3})+|\d+)?,\d+$/.test(t)) throw new ErrorImporte(`«${texto}» no es un número válido.`);
    t = t.replace(/\./g, '').replace(',', '.');
  } else if (/^[+-]?\d{1,3}(\.\d{3})+$/.test(t) && typeof texto !== 'number') {
    t = t.replace(/\./g, '');
  }
  const m = /^([+-]?)(\d*)(?:\.(\d+))?$/.exec(t);
  if (!m || (m[2] === '' && !m[3])) throw new ErrorImporte(`«${texto}» no es un número válido.`);
  const decimales = m[3] ?? '';
  let entero = BigInt((m[2] || '0') + decimales);
  if ((m[1] === '-') !== negativo) entero = -entero;
  return { entero, escala: decimales.length };
}

/** División redondeada al entero más próximo, con el medio alejándose de cero. */
export function dividirRedondeando(n: bigint, d: bigint): bigint {
  if (d < 0n) { n = -n; d = -d; }
  const signo = n < 0n ? -1n : 1n;
  const abs = n * signo;
  return signo * ((abs * 2n + d) / (d * 2n));
}

function aSeguro(n: bigint): Centimos {
  if (n > BigInt(LIMITE) || n < -BigInt(LIMITE)) throw new ErrorImporte('El importe supera el máximo admitido.');
  return Number(n);
}

export function aCentimos(euros: string | number): Centimos {
  const { entero, escala } = decimalExacto(euros);
  return aSeguro(dividirRedondeando(entero * 100n, 10n ** BigInt(escala)));
}

/** Producto exacto de decimales expresado en céntimos. */
export function productoEnCentimos(factores: Array<string | number>, divisor = 1n): Centimos {
  let n = 100n; let d = divisor;
  for (const f of factores) {
    const { entero, escala } = decimalExacto(f);
    n *= entero; d *= 10n ** BigInt(escala);
  }
  return aSeguro(dividirRedondeando(n, d));
}

export function restarDecimales(a: string, b: string): string {
  const x = decimalExacto(a); const y = decimalExacto(b);
  const escala = Math.max(x.escala, y.escala);
  const n = x.entero * 10n ** BigInt(escala - x.escala) - y.entero * 10n ** BigInt(escala - y.escala);
  const abs = (n < 0n ? -n : n).toString().padStart(escala + 1, '0');
  const t = escala ? `${abs.slice(0, -escala)}.${abs.slice(-escala)}` : abs;
  return n < 0n ? `-${t}` : t;
}

/**
 * Tramo de un importe repartido. Los límites van en puntos básicos acumulados,
 * de modo que la suma de los tramos coincide siempre con el importe completo.
 */
export function tramo(importe: Centimos, desdePb: number, hastaPb: number): Centimos {
  if (desdePb === 0 && hastaPb === 10000) return importe;
  const corte = (pb: number) => Number(dividirRedondeando(BigInt(importe) * BigInt(pb), 10000n));
  return corte(hastaPb) - corte(desdePb);
}

export type Unidad = 'eur' | 'miles' | 'millones';
export const UNIDADES: Record<Unidad, { nombre: string; corto: string; divisor: number; decimales: number }> = {
  eur: { nombre: 'Euros', corto: '€', divisor: 100, decimales: 0 },
  miles: { nombre: 'Miles de euros', corto: 'miles €', divisor: 100_000, decimales: 0 },
  millones: { nombre: 'Millones de euros', corto: 'M€', divisor: 100_000_000, decimales: 2 },
};

const formatos = new Map<string, Intl.NumberFormat>();
function formato(decimales: number, minimo = decimales, signo = false): Intl.NumberFormat {
  const k = `${decimales}|${minimo}|${signo}`;
  let f = formatos.get(k);
  if (!f) {
    f = new Intl.NumberFormat('es-ES', { maximumFractionDigits: decimales, minimumFractionDigits: minimo, useGrouping: 'always' as never, signDisplay: signo ? 'exceptZero' : 'auto' });
    formatos.set(k, f);
  }
  return f;
}

export function numero(v: number, decimales = 0, signo = false): string {
  return formato(decimales, decimales, signo).format(v).replace('-', '−');
}

/** Presenta céntimos. Un dato ausente se distingue siempre de 0 €. */
export function euros(cts: Centimos | null | undefined, unidad: Unidad = 'eur', o: { signo?: boolean; simbolo?: boolean; exacto?: boolean } = {}): string {
  if (cts === null || cts === undefined) return 'Sin dato';
  const u = UNIDADES[unidad];
  let decimales = u.decimales;
  if (o.exacto) decimales = unidad === 'eur' ? (cts % 100 === 0 ? 0 : 2) : unidad === 'miles' ? 1 : 3;
  else if (unidad === 'miles' && Math.abs(cts) < 1_000_000 && cts % 100_000 !== 0) decimales = 1;
  const texto = numero(cts / u.divisor, decimales, o.signo);
  return o.simbolo === false ? texto : `${texto}\u00a0${u.corto}`;
}

/** Texto editable de un importe: euros con coma decimal, sin separador de miles. */
export function eurosEditables(cts: Centimos | null | undefined): string {
  if (cts === null || cts === undefined) return '';
  const abs = Math.abs(cts); const resto = abs % 100;
  return `${cts < 0 ? '-' : ''}${Math.trunc(abs / 100)}${resto ? `,${String(resto).padStart(2, '0')}` : ''}`;
}

export function porcentaje(v: number | null | undefined, decimales = 0): string {
  return v === null || v === undefined ? 'No aplica' : `${numero(v, decimales)}\u00a0%`;
}
