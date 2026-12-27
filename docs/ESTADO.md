# Estado

**Pendiente de puesta en servicio** · 27 de diciembre de 2026

La aplicación está terminada y probada. Falta instalarla en un servidor de Lacasa.

- **Revisión probada:** `60111c88204b1d7c6cdeb8b7deac5960292bd355`, rama `claude/kind-pasteur-spyfh7`
- **Aceptación:** 96 de 100, con todos los criterios ★ verificados. Detalle en [ACEPTACION.md](ACEPTACION.md)
- **Despliegues en servidores de Lacasa:** ninguno

## Qué bloquea la puesta en servicio

| Bloqueo | Qué hace falta | Quién |
|---|---|---|
| No hay un destino autorizado | Servidor Linux con Docker, dominio interno, certificado y acceso para instalar | Sistemas |
| No hay primera persona administradora | Nombre y correo corporativo de quien la recibirá | Dirección o Transformación |
| No hay correo saliente | Cuenta SMTP para invitaciones, recuperación de acceso y alertas | Sistemas |
| Meta de 97 puntos | Las tres imágenes de Wave que cita el encargo, para el criterio 02 | Quien pueda abrirlas |

## Siguiente acción

1. Preparar el servidor y seguir [DESPLIEGUE.md](DESPLIEGUE.md).
2. Desplegar la revisión probada e invitar a la primera persona administradora.
3. Repetir en ese servidor la copia y el ensayo de restauración, y anotar los resultados en ACEPTACION.md.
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
| La vigilancia funciona en el mismo servidor | No avisa si cae la máquina entera. Hay que añadir la dirección a la supervisión corporativa |
| Actualizar implica una parada breve | Conviene hacerlo fuera del horario de trabajo. Su duración no se ha medido |
| Los campos de fecha siguen el idioma del navegador | En un navegador en inglés aparecen como mes/día/año. El dato guardado es correcto |
| El despliegue desde GitHub no se ha ejecutado | Necesita el servidor y sus secretos. El mismo proceso está probado desde la consola |
| Sin inicio de sesión corporativo (SSO) | Se usa contraseña propia con segundo factor |
| Sin conexión con el ERP | Los reales se introducen o se importan por CSV |
| Sin auditoría de seguridad externa | Recomendable antes de abrir el acceso fuera de la red de la empresa |
