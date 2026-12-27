# Copias, recuperación y supervisión

## Copias

| | Base de datos | Evidencias |
|---|---|---|
| Frecuencia | Cada día a las 02:30 y antes de cada actualización | Igual, justo después de la base |
| Formato | Volcado de PostgreSQL cifrado (AES-256) | Archivo cifrado (AES-256) |
| Retención | 30 diarias y 12 mensuales | 30 diarias y 12 mensuales |
| Comprobación al crear | Se descifra, se lee y se guarda una huella de cada tabla | Se descifra y se cuentan los archivos |
| Carpeta | `base/<marca>` | `evidencias/<marca>` |

La hora y la retención se cambian con `COPIAS_HORA`, `COPIAS_DIARIAS` y `COPIAS_MENSUALES`.

**Responsable:** la persona de Sistemas que designe Lacasa. Pendiente de nombrar.

Las sesiones abiertas no se copian: tras una recuperación, todas las personas vuelven a iniciar sesión.

Las copias deben salir del servidor. Apunta `COPIAS_DESTINO` a otro disco o equipo y guarda `COPIAS_CLAVE` fuera de él.

## Ensayo de restauración

El día 1 de cada mes, después de la copia, el servicio restaura en una base temporal sin red, compara las huellas de todas las tablas y la de cada evidencia, y borra el entorno temporal. El acta queda en `ensayos/` y en Supervisión. Para hacerlo en cualquier momento:

```bash
despliegue/desplegar.sh produccion --copiar
despliegue/desplegar.sh produccion --ensayar            # última copia
despliegue/desplegar.sh produccion --ensayar <marca>    # una concreta
```

El último resultado comprobado está en [ACEPTACION.md](ACEPTACION.md).

## Recuperar el servicio

| Situación | Qué hacer |
|---|---|
| La versión nueva falla | `desplegar.sh produccion --revertir`. Los datos no cambian |
| Se ha estropeado un dato | Corrígelo en la aplicación. El historial conserva el valor anterior, el autor y la fecha. Un mes cerrado se rectifica |
| Se ha perdido el servidor o la base | Recuperación completa, a continuación |

### Recuperación completa

Se hace siempre en una instalación vacía. La orden se niega a escribir sobre una que ya tenga datos.

1. En el servidor nuevo, clona el repositorio y crea la configuración con `preparar.sh`.
2. Copia en `.env.produccion` los valores de `COPIAS_CLAVE` y `CLAVE_CIFRADO` desde el gestor de secretos. Las demás claves pueden ser nuevas.
3. Coloca las copias en `COPIAS_DESTINO`, propiedad del usuario 1000.
4. Despliega la revisión que indica el archivo `datos` de la copia, o una posterior, **en una base vacía** y restaura:
   ```bash
   git checkout <revisión>
   despliegue/desplegar.sh produccion --recuperar <marca>
   ```
5. Comprueba en Supervisión que consta la recuperación y pide a Finanzas que contraste los totales del último cierre.

Con la copia diaria se pueden perder, como máximo, los cambios de las últimas 24 horas. Si Lacasa necesita un margen menor, reduce el intervalo o usa una base gestionada con recuperación a un momento concreto.

## Supervisión y alertas

| Qué se vigila | Cómo | Quién se entera |
|---|---|---|
| Disponibilidad y dependencias | El servicio `vigilancia` consulta `/salud/dependencias` cada minuto. Avisa tras tres fallos y al recuperarse | `ALERTAS_CORREO` y `ALERTAS_URL` |
| Errores del servicio | Recuento por ruta y código cada cinco minutos | Administración, en la aplicación y por correo |
| Tareas programadas | Corte semanal, recordatorios y limpieza | Administración, si fallan |
| Copias y ensayos | Registro de cada resultado y alerta diaria si no hay una copia de las últimas 26 horas | Administración |
| Despliegues | Revisión, migraciones y resultado | Supervisión |

`vigilancia` funciona en el mismo servidor. Para enterarte también de una caída total, añade esa dirección al sistema de supervisión de la empresa.

El control de salud responde solo «correcta» o «no disponible». Los registros guardan método, ruta, estado y código de error: nunca contenidos, contraseñas, cookies ni direcciones de red.

## Ante un incidente

1. Mira el estado: `despliegue/desplegar.sh produccion --estado`.
2. Lee los registros del servicio afectado: `docker logs <nombre>`.
3. Si empezó tras una actualización, revierte.
4. Si sospechas de una cuenta, desactívala en Equipo y permisos: se cierran sus sesiones al momento.
5. Si se ha expuesto una clave, cámbiala en `.env.produccion` y despliega de nuevo. Cambiar `CLAVE_FIRMA` invalida los enlaces a evidencias. Cambiar `CLAVE_CIFRADO` obliga a reiniciar los segundos factores.
6. Anota qué pasó, cuándo y qué se hizo.
