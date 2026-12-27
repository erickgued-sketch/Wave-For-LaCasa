import { AwsClient } from 'aws4fetch';
import { mkdir, readFile, rename, writeFile, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Config } from './config';

/** Almacén privado de evidencias. Nunca se sirve directamente. */
export interface Almacen { guardar(clave: string, datos: Buffer): Promise<void>; leer(clave: string): Promise<Buffer>; comprobar(): Promise<void> }

const CLAVE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}$/;
const validar = (k: string) => { if (!CLAVE.test(k)) throw new Error('Clave de almacén no válida'); return k; };

export function crearAlmacen(c: Config): Almacen {
  if (c.ALMACEN === 'archivos') {
    const raiz = path.resolve(c.ALMACEN_RUTA);
    return {
      async guardar(k, datos) {
        const destino = path.join(raiz, validar(k)); await mkdir(path.dirname(destino), { recursive: true, mode: 0o700 });
        const temporal = `${destino}.${randomUUID()}.tmp`; await writeFile(temporal, datos, { mode: 0o600, flush: true }); await rename(temporal, destino);
      },
      leer: (k) => readFile(path.join(raiz, validar(k))),
      async comprobar() { await mkdir(raiz, { recursive: true, mode: 0o700 }); await access(raiz, constants.R_OK | constants.W_OK); },
    };
  }
  const cliente = new AwsClient({ accessKeyId: c.S3_CLAVE_ACCESO!, secretAccessKey: c.S3_CLAVE_SECRETA!, region: c.S3_REGION!, service: 's3' });
  const url = (k = '') => `${c.S3_PUNTO_ACCESO!.replace(/\/$/, '')}/${c.S3_CUBO}/${k}`;
  const pedir = async (u: string, o: RequestInit) => { const r = await cliente.fetch(u, { ...o, signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw new Error(`Almacén de objetos: respuesta ${r.status}`); return r; };
  return {
    async guardar(k, datos) { await pedir(url(validar(k)), { method: 'PUT', body: new Uint8Array(datos) }); },
    async leer(k) { return Buffer.from(await (await pedir(url(validar(k)), {})).arrayBuffer()); },
    async comprobar() { await pedir(`${url()}?list-type=2&max-keys=1`, {}); },
  };
}

// ---------------------------------------------------------- Tipos admitidos
export const TAMANO_MAXIMO = 15 * 1024 * 1024;
const zip = (b: Buffer) => b.length > 4 && b.readUInt32BE(0) === 0x504b0304;
const texto = (b: Buffer) => !b.subarray(0, 8192).includes(0);
const TIPOS: Record<string, { mime: string; valido: (b: Buffer) => boolean }> = {
  pdf: { mime: 'application/pdf', valido: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  png: { mime: 'image/png', valido: (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47 },
  jpg: { mime: 'image/jpeg', valido: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', valido: zip },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', valido: zip },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', valido: zip },
  csv: { mime: 'text/csv', valido: texto }, txt: { mime: 'text/plain', valido: texto },
};
TIPOS.jpeg = TIPOS.jpg!;
export const EXTENSIONES = Object.keys(TIPOS).map((e) => `.${e}`);
/** Tipo real del archivo según su extensión y su contenido, o null si no se admite. */
export function tipoArchivo(nombre: string, datos: Buffer): string | null {
  const t = TIPOS[nombre.split('.').pop()?.toLowerCase() ?? ''];
  return t && datos.length > 0 && t.valido(datos) ? t.mime : null;
}
export const nombreSeguro = (n: string) => path.basename(n.replace(/\\/g, '/')).replace(/[\u0000-\u001f"<>|:*?]/g, '_').slice(0, 180) || 'archivo';
