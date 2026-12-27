import { z } from 'zod';

const vacioComoAusente = (v: unknown) => (v === '' ? undefined : v);
const opcional = z.preprocess(vacioComoAusente, z.string().optional());
const clave32 = z.string().refine((v) => Buffer.from(v, 'base64').length === 32, 'debe ser una clave de 32 bytes en base64');

const esquema = z.object({
  ENTORNO: z.enum(['produccion', 'pruebas', 'desarrollo']).default('desarrollo'),
  PUERTO: z.coerce.number().int().default(8080),
  URL_PUBLICA: z.url(),
  BD_URL: z.string().min(1),
  BD_SSL: z.enum(['no', 'si']).default('no'),
  CLAVE_CIFRADO: clave32,
  CLAVE_FIRMA: clave32,
  PROXIES_DE_CONFIANZA: z.coerce.number().int().min(0).default(0),
  SEGUNDO_FACTOR: z.enum(['perfiles', 'todos']).default('perfiles'),
  ALMACEN: z.enum(['archivos', 's3']).default('archivos'),
  ALMACEN_RUTA: z.preprocess(vacioComoAusente, z.string().default('./datos/evidencias')),
  S3_PUNTO_ACCESO: opcional, S3_REGION: opcional, S3_CUBO: opcional, S3_CLAVE_ACCESO: opcional, S3_CLAVE_SECRETA: opcional,
  SMTP_URL: opcional, SMTP_REMITENTE: opcional,
  TAREAS: z.enum(['si', 'no']).default('si'),
  REVISION: z.preprocess(vacioComoAusente, z.string().default('sin-identificar')),
});
export type Config = z.infer<typeof esquema>;

export function leerConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = esquema.safeParse(env);
  if (!r.success) throw new Error(`Configuración incompleta:\n${r.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n')}`);
  const c = r.data;
  if (c.ENTORNO === 'produccion') {
    if (!c.URL_PUBLICA.startsWith('https://')) throw new Error('En producción URL_PUBLICA debe usar https://');
    if (c.CLAVE_CIFRADO === c.CLAVE_FIRMA) throw new Error('CLAVE_CIFRADO y CLAVE_FIRMA deben ser distintas.');
  }
  if (c.ALMACEN === 's3' && !(c.S3_PUNTO_ACCESO && c.S3_REGION && c.S3_CUBO && c.S3_CLAVE_ACCESO && c.S3_CLAVE_SECRETA)) throw new Error('Con ALMACEN=s3 hay que indicar todas las variables S3_*.');
  if (c.SMTP_URL && !c.SMTP_REMITENTE) throw new Error('Con SMTP_URL hay que indicar SMTP_REMITENTE.');
  return c;
}
