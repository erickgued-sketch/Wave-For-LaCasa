# Matriz de aceptación

- **Revisión probada:** `9e78c4e8ee29c2776b1330d77e535fc9e01b03e7`
- **Fecha:** 27 de diciembre de 2026
- **Resultado:** **96 de 100.** Los once criterios ★ están verificados. La meta es 97: falta el criterio 02
- **Entorno:** instalaciones desechables con datos de prueba. No hay ningún despliegue en un servidor real

Cada fila suma todos sus puntos o ninguno. Esta puntuación mide los 25 criterios del encargo; no es un porcentaje de equivalencia con ningún producto comercial.

Las pruebas citadas están en `pruebas/`. Los nombres entre comillas son los de cada prueba.

| ID | Puntos | Estado | Evidencia | Resultado observado | Pendiente |
|---|---|---|---|---|---|
| 01 | 4/4 | Verificado | `navegador/navegacion` «la navegación, las pestañas y los filtros conservan el contexto…» | Al cerrar la ficha siguen los filtros, las filas y el foco, también al cambiar de pestaña, volver atrás y recargar | — |
| 02 | **0/4** | **Sin verificar** | [COMPARACION_VISUAL.md](COMPARACION_VISUAL.md) | Las tres imágenes de referencia no se pudieron abrir. Se comprobó la interfaz con la descripción escrita del encargo | Comparar con las tres imágenes |
| 03 | 4/4 | Verificado | `navegador/libro` «el libro crea, edita, duplica sin reales, archiva y restaura…»; `integracion/gobierno` «duplicar no copia reales…» | Los cambios siguen tras recargar. El duplicado nace en L0, sin reales, evidencias ni firmas | — |
| 04 | 4/4 | Verificado | `navegador/navegacion` «una vista guardada recupera filtros, columnas, agrupación y orden…» | Los subtotales coinciden con la suma de sus filas | — |
| 05 | 4/4 | Verificado | `navegador/navegacion` «un indicador abre la lista filtrada…» | Del indicador a la lista, al importe del mes y a su evidencia | — |
| 06 ★ | 5/5 | Verificado | `integracion/gobierno` «avanza de L0 a L2 con firmas válidas…» y «una sola firma de dos no basta…» | Se rechazan saltos, autoaprobaciones y dos firmas de la misma persona | — |
| 07 ★ | 5/5 | Verificado | `integracion/gobierno` «sin plan mensual completo no hay L3; con un hito crítico pendiente no hay L4» | Ambas solicitudes se rechazan e indican el requisito | — |
| 08 ★ | 4/4 | Verificado | `integracion/gobierno` «recorridos recurrente, puntual y no financiero hasta L5»; `unidad/apoyo` «L5 exige cierres consecutivos…» | Con los hitos completos no se concede L5. Los tres recorridos llegan solo con su acreditación | — |
| 09 | 3/3 | Verificado | `navegador/flujo` «una solicitud se devuelve con motivo…»; `integracion/gobierno` «devolver, corregir y reenviar…» | El motivo se conserva y se firma la versión nueva | — |
| 10 | 3/3 | Verificado | `integracion/gobierno` «el Gantt rechaza dependencias circulares…»; `unidad/apoyo` «propaga el retraso…» | El ciclo se rechaza, el retraso se propaga y bajar la merma es mejora | — |
| 11 ★ | 6/6 | Verificado | `unidad/motor` «reproduce todas las cifras de la primera iniciativa»; `integracion/referencia` «serie A…» | Avance 100 %, plan 600.000 €, real 450.000 €, captura 75 %, desviación −150.000 €, previsión 1.000.000 €, desviación anual −200.000 €. Ejecución verde, finanzas en rojo, L4 | — |
| 12 ★ | 5/5 | Verificado | `navegador/cierre` «cambiar la previsión de julio…»; `integracion/referencia` «las dos series juntas…» | 82 %, 1.330.000 €, riesgo 200.000 € y cascada 1.500 − 200 + 30. Tras el cambio: 1.350.000 €, 180.000 € y 82 % | — |
| 13 ★ | 5/5 | Verificado | `integracion/beneficios` «bloquea un beneficio duplicado; el reparto 60/40…» | El duplicado se bloquea, el reparto suma una vez y el inventario queda fuera del EBITDA | — |
| 14 ★ | 5/5 | Verificado | `navegador/cierre` «julio se declara, se valida, se concilia, se cierra y se rectifica…»; `integracion/referencia` | Lo declarado se muestra aparte. El mes cerrado no se edita. La rectificación crea la versión 2 y conserva la 1 | — |
| 15 | 4/4 | Verificado | `unidad/motor` «casos límite» y «solo anualiza un ritmo representativo»; `integracion/beneficios` «distingue cero de ausente…» | «No aplica», «Sin dato» y «Provisional» aparecen con su causa | — |
| 16 | 4/4 | Verificado | `navegador/navegacion` «cascada, serie, matriz y tabla usan los mismos filtros…» | Las cuatro vistas concilian con el libro | — |
| 17 | 4/4 | Verificado | `navegador/flujo` «la actualización semanal cambia la agenda…»; `integracion/operacion` | La agenda abierta se actualiza sola y conserva el valor anterior | — |
| 18 | 4/4 | Verificado | `navegador/flujo`, misma prueba | La decisión crea la acción, el acta se genera en PDF y el pendiente pasa a la reunión siguiente | — |
| 19 | 4/4 | Verificado | `integracion/operacion` «importar dos veces no duplica…»; `integracion/continuidad` «exporta exactamente el alcance consultado…» | Un archivo con errores no guarda nada. La exportación respeta filtros y permisos | — |
| 20 ★ | 4/4 | Verificado | `navegador/instalacion`; `integracion/acceso` «Instalación limpia» | Empieza vacía, exige invitación y conserva los datos tras reiniciar | — |
| 21 ★ | 4/4 | Verificado | `integracion/acceso` «Permisos por ámbito»; `navegador/flujo` «la persona de consulta y la del otro frente…» | Lo ajeno no se ve ni se edita, tampoco en adjuntos, exportaciones o peticiones directas | — |
| 22 ★ | 4/4 | Verificado | `navegador/libro` «dos sesiones comparten cambios…»; `integracion/acceso` «dos sesiones comparten cambios…» | El conflicto muestra ambas versiones. La auditoría conserva las dos y no se puede modificar | — |
| 23 ★ | 3/3 | Verificado | GitHub Actions, «Comprobar», desde una copia limpia | Pasan tipos, pruebas, compilación y búsqueda de secretos, también en el historial | — |
| 24 | 2/2 | Verificado | `navegador/navegacion` «la ayuda contextual identifica el requisito que falta…» | El enlace abre la sección y enfoca el campo | — |
| 25 | 2/2 | Verificado | `navegador/accesibilidad` a 1440, 1280 y 390 px | Sin desbordes, textos cortados ni incidencias WCAG 2.1 A y AA automáticas. Se maneja con teclado | — |
| | **96/100** | | | | |

## Controles para la puesta en servicio

Ningún control pendiente se da por superado.

| Control | Estado | Evidencia | Falta |
|---|---|---|---|
| Despliegue privado | **Pendiente** | Ensayo de operación: HTTPS, revisión exacta, dependencias correctas, acceso anónimo bloqueado y red no autorizada sin respuesta | Contratar el servidor en la nube y ejecutar en él el instalador |
| Primer administrador | **Pendiente** | Procedimiento probado por HTTPS con correo SMTP: invitación de un solo uso, contraseña propia y segundo factor | Persona designada el 27 de diciembre de 2026. Recibirá la invitación al instalar |
| Operación multiusuario | Superado | Ocho cuentas separadas: alta, acceso, cambios compartidos, desactivación y rechazos | — |
| Flujo completo | Superado | L0–L5, seis cierres y acta en la misma versión, con datos de prueba aislados | — |
| Integridad | Superado | Instalación vacía, actualización con huella idéntica en cada tabla, totales conciliados y evidencias privadas | — |
| Recuperación | Superado | Copia, restauración aislada, reversión, recuperación en otra instalación y alertas | Repetir en el servidor definitivo |
| Calidad | Superado | Sin defectos críticos ni altos conocidos. El resto está en [ESTADO.md](ESTADO.md) | — |

Todos los controles se probaron el 27 de diciembre de 2026 en la revisión indicada arriba.

## Ensayo de operación

Se ejecuta con `pruebas/despliegue/ensayo.sh` y también en cada cambio en GitHub. Usa las mismas imágenes y órdenes que producción.

| Paso | Resultado | Duración |
|---|---|---|
| Despliegue de una instalación nueva desde la revisión exacta | Superado | 15,6 s |
| Una red no autorizada no recibe respuesta | Superado | 3,1 s |
| Invitación privada de la primera persona administradora, por correo | Superado | 0,7 s |
| Trabajo real por HTTPS: ocho cuentas, L0–L5, seis cierres, acta, permisos y evidencia privada | Superado | 3,6 s |
| Copia cifrada de la base y de las evidencias | Superado | 3,1 s |
| Restauración en destino aislado con verificación de integridad | Superado | 1,4 s |
| Una copia alterada se detecta y queda registrada como fallida | Superado | 1,3 s |
| Actualización a una versión posterior, con copia previa y migración | Superado | 15,0 s |
| Tras actualizar, cifras, acta, etapas, evidencias y sesiones se conservan | Superado | 0,6 s |
| Una versión defectuosa se rechaza y vuelve sola la versión activa | Superado | 17,9 s |
| Reversión a la versión anterior sin tocar los datos | Superado | 8,4 s |
| Tras revertir, los datos siguen íntegros | Superado | 0,6 s |
| La versión revertida admite trabajo | Superado | 0,6 s |
| Caída de la base: alerta por correo y canal interno, y aviso de recuperación | Superado | 3,5 s |
| Los registros no contienen claves, sesiones ni datos de negocio | Superado | 0,1 s |
| Recuperar sobre una instalación con datos se rechaza sin cambiar nada | Superado | 5,0 s |
| Recuperación completa en otra instalación vacía | Superado | 15,9 s |
| En la instalación recuperada, las personas entran y encuentran todo igual | Superado | 1,1 s |

**Restauración en destino aislado:** copia `20261227T070248`, 49 tablas, 639 filas y 13 evidencias comprobadas por huella en 1,0 s, el 27 de diciembre de 2026. Son datos de prueba: con la cartera real tardará más.

## Ensayo del instalador en la nube

Se ejecuta con `pruebas/despliegue/ensayo-nube.sh` en un Ubuntu 24.04 recién creado y contesta a las preguntas como una persona. Usa un correo cifrado con contraseña y Pebble, el servidor de pruebas de Let's Encrypt.

- **Comprobado:** respuestas equivocadas y su corrección, instalación de Docker, emisión del certificado, invitación por correo o en consola, segundo factor obligatorio, claves fuera de la pantalla, reintento tras un fallo del certificado y actualización con copia previa.
- **Sin comprobar hasta instalar en un servidor real:** los certificados públicos de Let's Encrypt, el envío con Gmail y los cortafuegos de cada proveedor.

## Pruebas ejecutadas

| Batería | Resultado |
|---|---|
| Unitarias: motor de beneficios, etapas, hitos, fechas e importes | 37 de 37 |
| Integración: datos, permisos, flujos, cierres, importación y tareas | 42 de 42 |
| Navegador: instalación, cartera, cierre y accesibilidad | 21 de 21 |
| Ensayo completo de operación | 18 de 18 pasos |
| Instalador en la nube, abierto a internet y con correo | 10 de 10 pasos |
| Instalador en la nube, por IP, sin correo y con un primer intento fallido | 11 de 11 pasos |
| Dependencias de producción con vulnerabilidades conocidas (`npm audit`) | 0 |
| Secretos en el código y en el historial | Sin hallazgos |

El almacén S3 se probó aparte contra SeaweedFS: archivos idénticos hasta 15 MB, y rechazo del acceso anónimo y de una clave incorrecta.
