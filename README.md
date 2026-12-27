# LACASA · Oficina de Transformación

Aplicación privada para gestionar las iniciativas estratégicas de Grupo Lacasa: etapas L0–L5, planes y beneficios mensuales, reuniones semanales, cierres con Finanzas y evidencias. Es una sola aplicación web, multiusuario, conectada a una base PostgreSQL. Una instalación nueva empieza vacía.

## Estado

Consulta [docs/ESTADO.md](docs/ESTADO.md) para saber qué está comprobado, qué falta y cuál es el siguiente paso.

## Poner en servicio

**En la nube:** una sola orden instala todo en un servidor Ubuntu nuevo. Está en [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md#en-la-nube-con-una-sola-orden).

**En un servidor de la empresa:** necesitas un servidor Linux con Docker (Compose v2), Git, un dominio interno y un buzón SMTP. Los detalles están en [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md).

```bash
despliegue/preparar.sh produccion transformacion.tu-dominio.es   # crea .env.produccion con claves aleatorias
# completa correo, redes permitidas, certificado y destino de las copias en .env.produccion
despliegue/desplegar.sh produccion <revisión>                    # comprueba, copia, migra, arranca y verifica
despliegue/desplegar.sh produccion --invitar persona@tu-dominio.es "Nombre y apellidos"
```

La persona invitada recibe un enlace de un solo uso, crea su contraseña y activa el segundo factor. Después, «Puesta en marcha» la guía para configurar la organización, invitar al equipo y registrar la primera iniciativa.

## Documentación

| Documento | Para quién |
|---|---|
| [Manual por perfil](docs/MANUAL_PERFILES.md) | Todas las personas usuarias |
| [Diccionario financiero](docs/DICCIONARIO_FINANCIERO.md) | Finanzas y Transformación |
| [Guía de cierre mensual](docs/CIERRE.md) | Finanzas |
| [Despliegue y actualización](docs/DESPLIEGUE.md) | Sistemas |
| [Copias, recuperación y supervisión](docs/RECUPERACION.md) | Sistemas |
| [Arquitectura y seguridad](docs/ARQUITECTURA.md) | Sistemas y desarrollo |
| [Matriz de aceptación](docs/ACEPTACION.md) | Responsable de Transformación |
| [Comparación visual](docs/COMPARACION_VISUAL.md) | Responsable de Transformación |

Las plantillas vacías de importación están en [`plantillas/`](plantillas). También se descargan desde la aplicación, en «Importar».

## Desarrollo

Requiere Node 22 o posterior y PostgreSQL 16.

```bash
npm ci
npm run tipos                # comprobación de tipos
npm run prueba:unidad        # motor de beneficios y reglas
npm run prueba:integracion   # datos, permisos y flujos, en bases desechables
npm run compilar && npm run prueba:navegador
npm run revisar:secretos     # credenciales y datos que no deben versionarse
pruebas/despliegue/ensayo.sh # despliegue, copia, restauración y reversión en contenedores
```

Las pruebas usan `PRUEBAS_BD_URL` (por defecto, `postgres://postgres@127.0.0.1:55432/postgres`), crean bases con el prefijo `lacasa_pruebas_` y se cancelan si el destino es de producción o no es local.

Para trabajar con la aplicación abierta, copia `.env.example` como guía, define en `.env` las variables que lee [`src/server/config.ts`](src/server/config.ts) y ejecuta `npm run dev:servidor` y `npm run dev:web`.

| Orden | Qué hace |
|---|---|
| `npm run compilar` | Genera `dist/web` y `dist/servidor` |
| `npm run migrar` | Aplica las migraciones pendientes con `BD_URL_MIGRACION` |
| `npm run arrancar` | Arranca el servidor compilado |
| `npm run admin -- comprobar` | Valida la configuración y enumera las migraciones pendientes |
| `npm run plantillas` | Regenera las plantillas CSV vacías |
