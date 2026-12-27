# Diccionario financiero

Estas reglas están programadas una sola vez, en [`src/shared/motor.ts`](../src/shared/motor.ts), y las usan por igual la ficha, el libro, los paneles y las exportaciones.

Los puntos marcados con **[ratificar]** son supuestos iniciales que Finanzas debe confirmar en Administración → Reglas. Mientras no se confirmen, la aplicación los muestra como iniciales.

## Conceptos de impacto

| Concepto | Cómo se escribe | Destino |
|---|---|---|
| Margen incremental | Positivo | Suma al EBITDA |
| Ahorro operativo | Positivo | Suma al EBITDA |
| Coste operativo adicional | Positivo | Resta del EBITDA |
| Efecto puntual | Positivo o negativo | EBITDA solo si Finanzas lo clasifica |
| Coste de implantación | Positivo | Resta del EBITDA solo si Finanzas lo clasifica |
| Ventas netas | Positivo | Informativo. No se suma al margen ni al EBITDA |
| Inversión | Positivo | Solo caja |
| Capital circulante | Positivo si libera caja | Solo caja. Una reducción de inventario no aumenta el EBITDA |
| Otros efectos en caja | Positivo o negativo | Solo caja |

Los importes se guardan en céntimos enteros. El redondeo se aplica solo al mostrarlos en €, miles de € o millones de €.

## Medidas

| Medida | Regla |
|---|---|
| EBITDA incremental neto | Margen incremental + ahorros − costes operativos adicionales ± efectos puntuales clasificados por Finanzas |
| Objetivo | Importe anual asignado al Grupo, a un programa, a un frente o a una iniciativa. Con filtros se usa un único nivel: nunca se suma un ámbito con los que contiene |
| Plan original | Primer plan aprobado. No cambia nunca |
| Plan aprobado | Última versión aprobada. Un plan sin aprobar no entra en los totales |
| Plan acumulado | Plan aprobado de los meses cerrados del ejercicio |
| Real declarado | Importe registrado por el responsable. Se muestra aparte y no cuenta como beneficio |
| Real validado | Importe aceptado por Finanzas. Cuenta cuando su mes está cerrado |
| Captura | 100 × real validado ÷ plan de los mismos meses cerrados. Si el plan es cero o negativo se muestra «No aplica» y la desviación en euros |
| Desviación acumulada | Real validado − plan acumulado |
| Previsión anual | Real de los meses cerrados + última previsión de los abiertos. «Provisional» indica que falta algún mes |
| Desviación anual | Previsión anual − plan anual aprobado |
| Valor en riesgo | Suma, por iniciativa, de lo que falta para llegar a su plan. El exceso de una no compensa a otra |
| Ritmo anualizado | Media recurrente de los tres últimos meses cerrados × 12. Si el beneficio es estacional exige doce meses comparables |

Un dato que falta se muestra como ausente. Nunca se sustituye por cero.

## Cascada del objetivo a la previsión

1. Objetivo del ámbito filtrado. Si no hay, se parte del plan aprobado y se indica.
2. Primer ajuste: diferencia entre el objetivo y el plan asignado.
3. Un ajuste por frente: previsión − plan.
4. Previsión anual.

## Semáforos

| Semáforo | Verde | Ámbar | Rojo | Gris |
|---|---|---|---|---|
| Financiero **[ratificar]** | Captura ≥ 95 % | De 85 % a 95 % | Menos del 85 % | Faltan datos comparables |
| Ejecución | Los hitos avanzan según el plan | Retraso o bloqueo abierto | Hito crítico vencido | Sin hitos |

La actualización semanal se considera pendiente pasados 7 días **[ratificar]**.

## Cálculo del caso de negocio

| Fórmula | Cálculo |
|---|---|
| Volumen incremental | Volumen incremental × margen unitario |
| Cambio de precio neto | (Precio neto nuevo − precio neto de referencia) × unidades comparables |
| Reducción de merma | Kilos procesados × (merma de referencia − merma objetivo) ÷ 100 × coste por kilo |
| Ahorro de compras | (Precio de referencia − precio nuevo) × volumen comparable |
| Importe calculado aparte | Importe con su hipótesis y su fuente |

Impacto neto = resultado de la fórmula − canibalización − costes operativos adicionales. La ficha guarda los datos de entrada y permite reproducir el cálculo.

## Solapamientos y repartos

Cada línea de impacto lleva una clave de atribución. Si otra iniciativa ya usa la misma, el beneficio se bloquea hasta que Finanzas apruebe un reparto. Los porcentajes del reparto suman 100 % y el importe cuenta una sola vez.

## Confirmación del beneficio (L5)

- **Recurrente [ratificar]:** tres cierres consecutivos validados, evidencia de continuidad aceptada y confirmación expresa de Finanzas.
- **Puntual:** comprobante único aceptado y conciliado.
- **No financiero:** evidencia del indicador aceptada por el frente y firma de Transformación. No se le asignan euros.

Completar los hitos permite llegar a L4. No acredita por sí solo el beneficio.

## Firmas por etapa **[ratificar]**

| Paso | Firman |
|---|---|
| L1 | Líder de frente |
| L2 | Finanzas y líder de frente (no financiera: Transformación y líder de frente) |
| L3 | Transformación y Finanzas (no financiera: Transformación y líder de frente) |
| L4 | Líder de frente y Transformación |
| L5 | Finanzas y Transformación (no financiera: líder de frente y Transformación) |
| Cambio de plan aprobado | Finanzas y Transformación |
| Pausar, cancelar, reabrir o retroceder | Transformación |

Cada firma corresponde a una persona distinta. Quien solicita, o es titular de la iniciativa, no puede firmarla.
