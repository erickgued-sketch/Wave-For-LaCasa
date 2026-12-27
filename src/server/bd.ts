import pg from 'pg';
import type { Config } from './config';

pg.types.setTypeParser(20, (v) => { const n = Number(v); if (!Number.isSafeInteger(n)) throw new Error('Entero fuera de rango'); return n; });
pg.types.setTypeParser(1082, (v) => v); // fechas como texto AAAA-MM-DD
pg.types.setTypeParser(1700, (v) => Number(v));

export type Fila = Record<string, any>;
export interface Tx {
  q<T extends Fila = Fila>(sql: string, valores?: unknown[]): Promise<T[]>;
  uno<T extends Fila = Fila>(sql: string, valores?: unknown[]): Promise<T | undefined>;
}
export type RolBd = 'lacasa_app' | 'lacasa_auth' | 'lacasa_tareas';

export class ErrorApp extends Error {
  constructor(public estado: number, mensaje: string, public datos?: unknown, public codigo?: string) { super(mensaje); }
}
export const noEncontrado = (que = 'el registro') => new ErrorApp(404, `No se encuentra ${que} o no tienes acceso.`);
export const conflicto = (actual?: unknown) => new ErrorApp(409, 'Otra persona guardó cambios mientras editabas. Revisa las diferencias antes de guardar.', actual, 'conflicto');

const ESTADO: Record<string, number> = { LC403: 403, LC404: 404, LC409: 409, LC422: 422 };
/** Traduce los errores de la base a respuestas sin detalles internos. */
export function traducirError(e: unknown): ErrorApp | null {
  if (e instanceof ErrorApp) return e;
  const x = e as { code?: string; message?: string; constraint?: string };
  if (!x?.code) return null;
  if (ESTADO[x.code]) return new ErrorApp(ESTADO[x.code]!, x.message ?? '', undefined, x.code === 'LC409' ? 'conflicto' : undefined);
  if (x.code === '42501') return new ErrorApp(403, 'No tienes permiso para hacer este cambio en ese ámbito.');
  if (x.code === '23505') return x.constraint?.includes('version') ? new ErrorApp(409, 'Otra persona guardó una versión posterior.', undefined, 'conflicto') : new ErrorApp(409, 'Ya existe un registro con esos datos.', undefined, 'duplicado');
  if (x.code === '23503') return new ErrorApp(422, 'Uno de los datos elegidos ya no existe.');
  if (x.code === '23514' || x.code === '23502' || x.code === '22P02' || x.code === '22007' || x.code === '22008' || x.code === '22003') return new ErrorApp(422, 'Hay datos incompletos o con un formato no válido.');
  if (x.code === '40P01' || x.code === '40001') return new ErrorApp(409, 'La operación coincidió con otra. Inténtalo de nuevo.', undefined, 'reintentar');
  return null;
}

export class BaseDatos {
  readonly pool: pg.Pool;
  constructor(c: Pick<Config, 'BD_URL' | 'BD_SSL'>) {
    this.pool = new pg.Pool({ connectionString: c.BD_URL, max: 12, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000, ssl: c.BD_SSL === 'si' ? { rejectUnauthorized: true } : undefined, application_name: 'lacasa', options: '-c timezone=Europe/Madrid -c statement_timeout=30000' });
    this.pool.on('error', () => undefined);
  }
  /** Ejecuta en una transacción con el rol mínimo y la identidad de la persona. */
  async tx<T>(rol: RolBd, usuarioId: string | null, fn: (t: Tx) => Promise<T>, motivo?: string | null): Promise<T> {
    const c = await this.pool.connect();
    let rota: Error | undefined;
    try {
      await c.query('BEGIN');
      await c.query(`SET LOCAL ROLE ${rol}`);
      await c.query(`SELECT set_config('app.usuario_id', $1, true), set_config('app.motivo', $2, true), set_config('search_path', 'app, pg_temp', true)`, [usuarioId ?? '', motivo ?? '']);
      const t: Tx = {
        q: async (sql, v) => (await c.query(sql, v as unknown[])).rows,
        uno: async (sql, v) => (await c.query(sql, v as unknown[])).rows[0],
      };
      const r = await fn(t);
      await c.query('COMMIT');
      return r;
    } catch (e) {
      try { await c.query('ROLLBACK'); } catch (x) { rota = x as Error; }
      throw e;
    } finally { c.release(rota); }
  }
  async cerrar() { await this.pool.end(); }
}
