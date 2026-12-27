// Plantillas de cálculo del caso de negocio. Reproducibles a partir de sus parámetros.
import { productoEnCentimos, restarDecimales, aCentimos, type Centimos } from './dinero';

export type Plantilla = 'volumen_margen' | 'precio_neto' | 'merma' | 'compras' | 'manual';
export interface CampoPlantilla { clave: string; nombre: string; unidad: string }
export const PLANTILLAS: Record<Plantilla, { nombre: string; formula: string; campos: CampoPlantilla[]; concepto: string }> = {
  volumen_margen: {
    nombre: 'Volumen incremental por margen unitario', formula: 'Volumen incremental × margen unitario', concepto: 'margen_incremental',
    campos: [{ clave: 'volumen', nombre: 'Volumen incremental anual', unidad: 'unidades' }, { clave: 'margen', nombre: 'Margen unitario', unidad: '€/unidad' }],
  },
  precio_neto: {
    nombre: 'Cambio de precio neto por unidades comparables', formula: '(Precio neto nuevo − precio neto de referencia) × unidades comparables', concepto: 'margen_incremental',
    campos: [{ clave: 'precio_nuevo', nombre: 'Precio neto nuevo', unidad: '€/unidad' }, { clave: 'precio_base', nombre: 'Precio neto de referencia', unidad: '€/unidad' }, { clave: 'unidades', nombre: 'Unidades comparables', unidad: 'unidades' }],
  },
  merma: {
    nombre: 'Reducción de merma por coste unitario', formula: 'Kilos procesados × (merma de referencia − merma objetivo) ÷ 100 × coste por kilo', concepto: 'ahorro_operativo',
    campos: [{ clave: 'kilos', nombre: 'Kilos procesados al año', unidad: 'kg' }, { clave: 'merma_base', nombre: 'Merma de referencia', unidad: '%' }, { clave: 'merma_objetivo', nombre: 'Merma objetivo', unidad: '%' }, { clave: 'coste', nombre: 'Coste por kilo', unidad: '€/kg' }],
  },
  compras: {
    nombre: 'Ahorro de compras a volumen comparable', formula: '(Precio de referencia − precio nuevo) × volumen comparable', concepto: 'ahorro_operativo',
    campos: [{ clave: 'precio_base', nombre: 'Precio de compra de referencia', unidad: '€/unidad' }, { clave: 'precio_nuevo', nombre: 'Precio de compra nuevo', unidad: '€/unidad' }, { clave: 'volumen', nombre: 'Volumen comparable', unidad: 'unidades' }],
  },
  manual: {
    nombre: 'Importe justificado', formula: 'Importe bruto anual documentado en la fuente', concepto: 'ahorro_operativo',
    campos: [{ clave: 'importe', nombre: 'Beneficio bruto anual', unidad: '€' }],
  },
};

export interface CalculoCaso { brutoCts: Centimos | null; netoCts: Centimos | null; error: string | null; detalle: Array<{ nombre: string; importe: Centimos }> }

export function calcularCaso(plantilla: Plantilla | null, p: Record<string, string>, canibalizacionCts: Centimos | null, costesCts: Centimos | null): CalculoCaso {
  const vacio = (error: string | null): CalculoCaso => ({ brutoCts: null, netoCts: null, error, detalle: [] });
  if (!plantilla) return vacio('Elige una plantilla de cálculo.');
  const def = PLANTILLAS[plantilla];
  const falta = def.campos.find((c) => !String(p[c.clave] ?? '').trim());
  if (falta) return vacio(`Falta «${falta.nombre}».`);
  try {
    const normal = (k: string) => { const t = restarDecimales(p[k]!, '0'); return t; };
    let bruto: Centimos;
    switch (plantilla) {
      case 'volumen_margen': bruto = productoEnCentimos([p.volumen!, p.margen!]); break;
      case 'precio_neto': bruto = productoEnCentimos([restarDecimales(p.precio_nuevo!, p.precio_base!), normal('unidades')]); break;
      case 'merma': bruto = productoEnCentimos([p.kilos!, restarDecimales(p.merma_base!, p.merma_objetivo!), p.coste!], 100n); break;
      case 'compras': bruto = productoEnCentimos([restarDecimales(p.precio_base!, p.precio_nuevo!), normal('volumen')]); break;
      case 'manual': bruto = aCentimos(p.importe!); break;
    }
    const detalle = [{ nombre: 'Beneficio bruto anual', importe: bruto }];
    if (canibalizacionCts) detalle.push({ nombre: 'Canibalización', importe: -canibalizacionCts });
    if (costesCts) detalle.push({ nombre: 'Costes operativos adicionales', importe: -costesCts });
    return { brutoCts: bruto, netoCts: detalle.reduce((s, d) => s + d.importe, 0), error: null, detalle };
  } catch (e) { return vacio((e as Error).message); }
}
