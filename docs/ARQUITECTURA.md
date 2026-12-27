# Arquitectura y seguridad

## Piezas

```
Navegador ──HTTPS──> proxy (Caddy) ──> aplicacion (Node 22) ──> base (PostgreSQL 16)
                     redes permitidas        │  └────────────> evidencias (volumen o S3 privado)
                                             └────────────────> correo SMTP
copias ─────> base y evidencias (lectura) ──> copias cifradas en otro disco
vigilancia ─> control de salud ─────────────> alertas
```

La base no tiene salida a internet ni puerto publicado. Solo el proxy acepta conexiones externas.

| Carpeta | Contenido |
|---|---|
| `src/shared` | Reglas de negocio puras: beneficios, etapas, hitos, dinero y CSV. Las usan el servidor y la interfaz |
| `src/server` | API, autenticación, acceso a datos, tareas y órdenes del operador |
| `src/web` | Interfaz en React, sin dependencias visuales externas |
| `migraciones` | Esquema, reglas de integridad y permisos de PostgreSQL |
| `despliegue` | Preparación, despliegue, copias y proxy |
| `pruebas` | Unitarias, integración, navegador y operación |

## Decisiones

| Decisión | Motivo |
|---|---|
| PostgreSQL y autenticación propios en lugar de Supabase | No había una cuenta habilitada, y contratarla requería autorización. Todo funciona en un servidor de la empresa |
| Permisos por fila en la base, además del servidor | Un error en una consulta no puede mostrar datos de otro ámbito |
| Operaciones críticas en funciones de la base | Firmas, validaciones, cierres y rectificaciones se confirman enteras o no se confirman |
| Importes en céntimos enteros | Sin errores de redondeo |
| Las cifras se calculan, no se guardan | Panel, libro, ficha y exportación no pueden diferir. Los cierres y las actas sí guardan una copia inmutable |
| Consulta de cambios cada cinco segundos | Las pantallas se actualizan solas sin conexiones permanentes |

## Acceso

- Sin registro público. La primera persona administradora se invita desde el servidor; el resto, desde la aplicación.
- Invitaciones y recuperaciones de un solo uso, guardadas como huella. El token viaja en la parte de la dirección que el navegador no envía al servidor.
- Contraseñas con scrypt, bloqueo progresivo tras varios intentos y segundo factor TOTP, obligatorio para Administración y Finanzas.
- Sesiones guardadas en el servidor, con cookie `HttpOnly`, `Secure` y `SameSite=Strict`. Desactivar una cuenta las corta al momento.
- Cada petición comprueba sesión, segundo factor, permiso y origen.

## Datos

- El servidor se conecta con un usuario sin privilegios propios que, en cada transacción, adopta uno de tres papeles: aplicación, autenticación o tareas. Ninguno puede crear, borrar ni alterar tablas.
- Todas las tablas tienen acceso denegado por defecto.
- Cada registro editable lleva versión. Si dos personas editan lo mismo, la segunda ve ambas versiones y decide.
- La auditoría guarda autor, fecha, motivo y valores anterior y nuevo. No se puede modificar ni borrar con los permisos de la aplicación.
- Los reintentos con la misma clave no duplican operaciones.
- Las evidencias se guardan fuera de la web, con tipo comprobado por contenido, máximo de 15 MB y huella. Se abren con un enlace personal que caduca.

## Protección del navegador

Política de contenido restrictiva, sin código ni fuentes de terceros. El navegador solo guarda preferencias de pantalla. Las exportaciones neutralizan fórmulas y los comentarios se tratan siempre como texto.

## Límites conocidos

- Un servidor único implica una parada breve al actualizar. Para eliminarla hace falta una plataforma con varias instancias.
- No hay conexión con el ERP. Los importes reales se introducen o se importan por CSV.
- El inicio de sesión corporativo (SSO) no está incluido.
- Con `ALMACEN=s3`, las copias de las evidencias dependen del proveedor: activa el versionado y la réplica del almacén.
