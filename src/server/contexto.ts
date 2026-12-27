import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Rol } from '../shared/dominio';
import type { Almacen } from './almacen';
import { ErrorApp, type BaseDatos, type Tx } from './bd';
import type { Config } from './config';
import type { Correo } from './correo';

export interface Asignacion { rol: Rol; programa_id: string | null; frente_id: string | null; titular_id: string | null }
export interface Sesion { id: string; usuarioId: string; correo: string; nombre: string; cargo: string | null; roles: Asignacion[]; mfaActivo: boolean; mfaVerificado: boolean; exigeMfa: boolean }
export interface Servicios { config: Config; bd: BaseDatos; almacen: Almacen; correo: Correo }

declare module 'fastify' {
  interface FastifyRequest { sesion: Sesion | null }
  interface FastifyContextConfig { publica?: boolean; sinMfa?: boolean }
}

export interface Peticion<B, Q> { tx: Tx; sesion: Sesion; usuario: string; cuerpo: B; consulta: Q; id: string; params: Record<string, string>; req: FastifyRequest; res: FastifyReply }
export const SIN_CUERPO = z.unknown();
export const uuid = z.uuid();
export const texto = (max = 4000) => z.string().trim().max(max);
export const obligatorio = (max = 4000) => z.string().trim().min(1, 'Este dato es obligatorio.').max(max);
export const nulo = <T extends z.ZodType>(t: T) => z.preprocess((v) => (v === '' ? null : v), t.nullable()).optional();
export const fechaIso = z.iso.date();
export const cts = z.number().int().refine(Number.isSafeInteger, 'Importe fuera de rango.');
export const motivoTexto = z.string().trim().min(5, 'Explica el motivo con al menos cinco caracteres.').max(2000);

export function validar<T extends z.ZodType>(esquema: T, datos: unknown): z.output<T> {
  const r = esquema.safeParse(datos);
  if (r.success) return r.data;
  throw new ErrorApp(422, 'Revisa los datos marcados.', { campos: r.error.issues.map((i) => ({ campo: i.path.join('.'), mensaje: /[áéíóú.]$/.test(i.message) && !/^(Invalid|Too|Expected|Unrecognized)/.test(i.message) ? i.message : 'Dato no válido.' })) });
}

/** Registra una ruta autenticada que se ejecuta en una sola transacción bajo políticas por fila. */
export function crearRutas(app: FastifyInstance, s: Servicios) {
  return function ruta<B extends z.ZodType = z.ZodUnknown, Q extends z.ZodType = z.ZodUnknown>(
    metodo: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string,
    o: { cuerpo?: B; consulta?: Q; /** La respuesta contiene un dato de un solo uso y no se guarda. */ reservada?: boolean },
    fn: (p: Peticion<z.output<B>, z.output<Q>>) => Promise<unknown>,
  ) {
    app.route({
      method: metodo, url: `/api${url}`,
      handler: async (req, res) => {
        const sesion = req.sesion!; const usuario = sesion.usuarioId;
        const cuerpo = (o.cuerpo ? validar(o.cuerpo, req.body ?? {}) : req.body) as z.output<B>;
        const consulta = (o.consulta ? validar(o.consulta, req.query) : req.query) as z.output<Q>;
        const params = req.params as Record<string, string>;
        if (params.id !== undefined && !uuid.safeParse(params.id).success) throw new ErrorApp(404, 'Dirección no válida.');
        const motivo = (cuerpo as { motivo?: unknown } | undefined)?.motivo;
        const clave = metodo === 'GET' || o.reservada ? null : (req.headers['idempotency-key'] as string | undefined)?.slice(0, 100) ?? null;
        return s.bd.tx('lacasa_app', usuario, async (tx) => {
          if (clave) {
            await tx.q('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`${usuario}|${clave}`]);
            const previa = await tx.uno('SELECT ruta, respuesta FROM idempotencia WHERE usuario_id = $1 AND clave = $2', [usuario, clave]);
            if (previa) {
              if (previa.ruta !== `${metodo} ${req.url}`) throw new ErrorApp(422, 'La clave de la operación ya se usó para otra acción.');
              res.header('x-repetida', '1'); return previa.respuesta ?? { ok: true };
            }
          }
          const r = (await fn({ tx, sesion, usuario, cuerpo, consulta, id: params.id ?? '', params, req, res })) ?? { ok: true };
          if (clave) await tx.q('INSERT INTO idempotencia (usuario_id, clave, ruta, estado, respuesta) VALUES ($1, $2, $3, 200, $4)', [usuario, clave, `${metodo} ${req.url}`, JSON.stringify(r)]);
          return r;
        }, typeof motivo === 'string' ? motivo : null);
      },
    });
  };
}
export type Ruta = ReturnType<typeof crearRutas>;

/** UPDATE con control de versión. Los nombres de columna proceden siempre del esquema validado. */
export async function actualizar(tx: Tx, tabla: string, id: string, version: number, cambios: Record<string, unknown>): Promise<void> {
  const claves = Object.keys(cambios).filter((k) => cambios[k] !== undefined);
  if (!claves.length) return;
  if (claves.some((k) => !/^[a-z][a-z0-9_]*$/.test(k))) throw new Error('Columna no válida');
  const actual = await tx.uno(`SELECT * FROM ${tabla} WHERE id = $1`, [id]);
  if (!actual) throw new ErrorApp(404, 'No se encuentra el registro o no tienes acceso.');
  if (actual.version !== version) throw new ErrorApp(409, 'Otra persona guardó cambios mientras editabas. Revisa las diferencias antes de guardar.', { actual }, 'conflicto');
  const filas = await tx.q(`UPDATE ${tabla} SET ${claves.map((k, i) => `${k} = $${i + 3}`).join(', ')}, version = version + 1 WHERE id = $1 AND version = $2 RETURNING id`, [id, version, ...claves.map((k) => cambios[k])]);
  if (!filas.length) {
    const ahora = await tx.uno(`SELECT version FROM ${tabla} WHERE id = $1`, [id]);
    if (ahora && ahora.version !== version) throw new ErrorApp(409, 'Otra persona guardó cambios mientras editabas. Revisa las diferencias antes de guardar.', undefined, 'conflicto');
    throw new ErrorApp(403, 'No tienes permiso para modificar este registro.');
  }
}
export async function insertar(tx: Tx, tabla: string, datos: Record<string, unknown>): Promise<string> {
  const claves = Object.keys(datos).filter((k) => datos[k] !== undefined);
  if (claves.some((k) => !/^[a-z][a-z0-9_]*$/.test(k))) throw new Error('Columna no válida');
  const f = await tx.uno(`INSERT INTO ${tabla} (${claves.join(', ')}) VALUES (${claves.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, claves.map((k) => datos[k]));
  return f!.id as string;
}
/** Alcance de Grupo: el rol sin programa ni frente. */
export const deGrupo = (s: Sesion, ...roles: Rol[]) => s.roles.some((r) => roles.includes(r.rol) && !r.programa_id && !r.frente_id);
export function exigirRol(s: Sesion, ...roles: Rol[]) { if (!tieneRol(s, ...roles)) throw new ErrorApp(403, 'Tu perfil no permite esta operación.'); }
export const tieneRol = (s: Sesion, ...roles: Rol[]) => s.roles.some((r) => roles.includes(r.rol));
