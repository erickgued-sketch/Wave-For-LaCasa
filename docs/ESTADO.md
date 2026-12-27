# Estado

**Pendiente de puesta en servicio** · 27 de diciembre de 2026

La aplicación está terminada y probada. El propietario ha elegido alojarla en la nube, y la instalación se hace con una sola orden. Falta contratar el servidor y ejecutarla.

- **Revisión probada:** `9e78c4e8ee29c2776b1330d77e535fc9e01b03e7`, rama `claude/kind-pasteur-spyfh7`
- **Aceptación:** 96 de 100, con todos los criterios ★ verificados. Detalle en [ACEPTACION.md](ACEPTACION.md)
- **Despliegues en servidores reales:** ninguno

## Qué bloquea la puesta en servicio

| Bloqueo | Qué hace falta | Quién |
|---|---|---|
| No hay servidor en la nube | Contratar uno con Ubuntu 24.04, 4 GB de memoria e IP pública. Es un gasto y una cuenta que corresponden al propietario | Propietario |
| Falta la contraseña de aplicación del buzón de envío | Crearla en la cuenta de Google y escribirla en la consola del servidor cuando se pida | Propietario |
| Meta de 97 puntos | Las tres imágenes de Wave que cita el encargo, para el criterio 02 | Quien pueda abrirlas |

## Siguiente acción

1. Contratar el servidor y abrir su consola.
2. Ejecutar el instalador de [DESPLIEGUE.md](DESPLIEGUE.md#en-la-nube-con-una-sola-orden). Muestra la dirección y envía la invitación a la persona administradora designada.
3. Repetir en ese servidor el ensayo de restauración con `despliegue/desplegar.sh produccion --ensayar`, y anotar los resultados en ACEPTACION.md.
4. Comparar la interfaz con las tres imágenes y completar [COMPARACION_VISUAL.md](COMPARACION_VISUAL.md).

## Decisiones que corresponden a Lacasa

- **Repositorio público.** Cualquiera puede leer el código. No contiene claves ni datos, pero conviene hacerlo privado.
- **Rama principal.** No existe `main`. Hay que crearla a partir de esta rama y protegerla según [DESPLIEGUE.md](DESPLIEGUE.md).
- **Reglas de cálculo.** Finanzas debe confirmar los supuestos marcados como **[ratificar]** en el [diccionario financiero](DICCIONARIO_FINANCIERO.md). Hasta entonces rigen los valores del encargo. Se proponen y confirman en Administración → Reglas de cálculo y firma.
- **Responsable de las copias.** Hay que nombrarlo.
- **Identidad visual.** Los colores son provisionales hasta recibir la guía oficial.

## Incidencias residuales

Ninguna impide usar la aplicación.

| Incidencia | Efecto |
|---|---|
| Las copias diarias quedan en el mismo servidor | Hay que activar además las del proveedor o llevarlas a otro equipo |
| La vigilancia funciona en el mismo servidor | No avisa si cae la máquina entera. Conviene añadir la dirección a un servicio externo que la compruebe |
| Actualizar implica una parada breve | Conviene hacerlo fuera del horario de trabajo. Su duración no se ha medido |
| Los campos de fecha siguen el idioma del navegador | En un navegador en inglés aparecen como mes/día/año. El dato guardado es correcto |
| El despliegue desde GitHub no se ha ejecutado | Necesita el servidor y sus secretos. El mismo proceso está probado desde la consola |
| Sin inicio de sesión corporativo (SSO) | Se usa contraseña propia con segundo factor |
| Sin conexión con el ERP | Los reales se introducen o se importan por CSV |
| Sin auditoría de seguridad externa | Recomendable antes de abrir el acceso fuera de la red de la empresa |
