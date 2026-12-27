# Despliegue y actualización

La misma versión del código sirve para pruebas y para producción. Cambian el proyecto, los datos, el almacén y las claves.

## En la nube, con una sola orden

Sirve un servidor nuevo de cualquier proveedor con **Ubuntu 22.04 o posterior, 2 CPU, 4 GB de memoria, 40 GB de disco e IP pública**, con los puertos 80 y 443 abiertos. Abre su consola y escribe:

```bash
curl -fsSL https://raw.githubusercontent.com/erickgued-sketch/Wave-For-LaCasa/HEAD/despliegue/nube.sh -o nube.sh
sudo bash nube.sh
```

Pregunta lo siguiente y después trabaja sola:

| Pregunta | Qué responder |
|---|---|
| Primera persona administradora | Su correo y su nombre |
| Correo de envío | La cuenta y su contraseña. Con Gmail, una [contraseña de aplicación](https://myaccount.google.com/apppasswords). Se comprueba antes de instalar |
| IP pública y dominio | Un dominio propio que apunte al servidor o, con Intro, una dirección gratuita de `sslip.io` |
| Quién puede abrirla | Solo ciertas IP, o cualquier lugar con segundo factor obligatorio para todas las personas |

Al terminar muestra la dirección y envía la invitación. El certificado se obtiene y se renueva solo. Si algo falla, corrígelo y repite la misma orden: continúa donde estaba.

- **Actualizar:** `sudo bash /opt/lacasa/despliegue/nube.sh`. Hace una copia previa y vuelve atrás si la versión nueva falla.
- **Cambiar quién puede abrirla:** edita `REDES_PERMITIDAS` y `SEGUNDO_FACTOR` en `/opt/lacasa/.env.produccion` y repite la orden de actualizar.
- **Copias:** las diarias se guardan en `/var/backups/lacasa`, en el mismo servidor. Activa además las del proveedor o llévalas a otro equipo.
- **Repositorio privado:** el servidor necesitará una clave de solo lectura (Settings → Deploy keys) para descargar las versiones.

El resto de esta guía explica la instalación paso a paso en un servidor de la empresa.

## Qué hace falta

- Un servidor Linux de la empresa con 2 CPU, 4 GB de memoria y 40 GB de disco, con Docker (Compose v2), Git, `curl` y `openssl`.
- Un nombre de dominio que apunte al servidor, solo dentro de la red de la empresa o de la VPN.
- Un certificado para ese nombre: el de la empresa, uno de Let's Encrypt o el propio del servidor.
- Un buzón SMTP para invitaciones, recuperación de acceso y alertas.
- Un destino para las copias en otro disco o equipo.
- Salida a internet desde el servidor hacia Docker Hub y el registro npm mientras se construye. Si la red usa un certificado raíz propio, indica su ruta en `CA_CORPORATIVA`.

El coste es el del servidor. No hay licencias de terceros.

## Primera instalación

1. Clona el repositorio en el servidor con una clave de solo lectura.
2. Crea la configuración. La orden genera claves aleatorias y no las muestra:
   ```bash
   despliegue/preparar.sh produccion transformacion.empresa.example
   ```
3. Completa `.env.produccion`:

   | Variable | Contenido |
   |---|---|
   | `REDES_PERMITIDAS` | Redes de oficinas y VPN. Desde cualquier otra, la conexión se corta sin respuesta |
   | `TLS` | `/certificados/web.pem /certificados/web.key`, un correo para Let's Encrypt o `internal` |
   | `SEGUNDO_FACTOR` | `perfiles` lo exige a Administración y Finanzas; `todos`, a cualquier persona. Usa `todos` si se abre desde internet |
   | `SMTP_URL`, `SMTP_REMITENTE` | Buzón de envío |
   | `ALERTAS_CORREO`, `ALERTAS_URL` | Quién recibe las alertas |
   | `COPIAS_DESTINO` | Carpeta en otro disco o equipo, propiedad del usuario 1000 |

4. Guarda `COPIAS_CLAVE` y `CLAVE_CIFRADO` en el gestor de secretos de la empresa. Sin la primera no se puede leer ninguna copia. Sin la segunda, cada persona tendría que volver a activar su segundo factor.
5. Despliega la revisión comprobada:
   ```bash
   despliegue/desplegar.sh produccion <revisión>
   ```
6. Invita a la primera persona administradora. Es la única vía: abrir la dirección web nunca concede permisos.
   ```bash
   despliegue/desplegar.sh produccion --invitar persona@empresa.example "Nombre y apellidos"
   ```
   Con correo configurado, el enlace llega a su buzón. Sin correo, se muestra una sola vez en la consola privada. Caduca en 72 horas.

## Qué hace `desplegar.sh`

1. Construye la imagen desde la revisión exacta de Git. Los cambios sin confirmar no llegan al servidor.
2. Valida la configuración, el acceso a la base y el almacén, y enumera las migraciones pendientes.
3. Si ya hay datos, crea una copia cifrada y comprobada. Si la copia falla, se detiene.
4. Aplica las migraciones. Cada una se aplica entera o no se aplica.
5. Arranca y comprueba por HTTPS que responde la revisión correcta, que las dependencias funcionan y que los datos exigen iniciar sesión.
6. Registra fecha, revisión, migraciones, copia y resultado en Supervisión y en `despliegue/estado/`.

Si la versión nueva no supera la comprobación, vuelve a dejar activa la anterior.

## Actualizar y volver atrás

```bash
git fetch && despliegue/desplegar.sh produccion <revisión nueva>
despliegue/desplegar.sh produccion --revertir   # versión anterior, con los mismos datos
despliegue/desplegar.sh produccion --estado
```

Para que revertir sea seguro, las migraciones deben ser compatibles con la versión anterior: primero se añade y, en una versión posterior, se retira lo que ya no se usa. Una migración publicada no se modifica; se crea otra.

## Entorno de pruebas

Usa `pruebas` en lugar de `produccion` en las mismas órdenes. El archivo `.env.pruebas` tiene su propio proyecto, volúmenes y claves. Si comparte servidor con producción, cambia `PUERTO_HTTPS`, `PUERTO_HTTP` y `PUERTO_EN_URL`. No copies en él datos reales.

## Desde GitHub

- **Comprobar** se ejecuta con cada cambio: tipos, secretos, pruebas unitarias, integración, navegador, compilación y ensayo completo de operación.
- **Desplegar** se lanza a mano y exige una revisión con todas esas comprobaciones superadas. Se conecta al servidor por SSH y ejecuta `desplegar.sh`.

Configuración necesaria en GitHub, a cargo del propietario del repositorio:

1. Settings → Environments: crea `pruebas` y `produccion`, y exige aprobación en `produccion`.
2. En cada entorno, añade los secretos `DESPLIEGUE_SERVIDOR`, `DESPLIEGUE_USUARIO`, `DESPLIEGUE_CLAVE_SSH`, `DESPLIEGUE_KNOWN_HOSTS` y `DESPLIEGUE_CARPETA`. El servidor debe aceptar conexiones desde GitHub o usar un ejecutor propio dentro de la red.
3. Settings → Rules: protege `main`, exige solicitud de cambios revisada y estas comprobaciones: «Tipos, secretos, unidad y compilación», «Datos, permisos e integración», «Pruebas de navegador», «Instalación en la nube» y «Despliegue, copia, restauración y reversión».

## Otros destinos

La imagen funciona en cualquier plataforma de contenedores con PostgreSQL 16 gestionado y un almacén privado compatible con S3 (`ALMACEN=s3`, `BD_SSL=si`). La plataforma debe ejecutar las migraciones antes de cada versión, aportar HTTPS y encargarse de las copias de la base y del almacén. Con `ENTORNO=produccion`, Administración recibe una alerta diaria si no consta una copia reciente en Supervisión, por lo que esa plataforma también debe registrarlas. Este recorrido no se ha ensayado.
