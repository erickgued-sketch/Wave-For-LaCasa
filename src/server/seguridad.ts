import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const derivar = (clave: string, sal: Buffer, n: number) => new Promise<Buffer>((ok, mal) => scrypt(clave.normalize('NFKC'), sal, 64, { N: n, r: 8, p: 1, maxmem: 256 * n * 8 }, (e, k) => (e ? mal(e) : ok(k))));
const N = 2 ** 16;
export async function cifrarClave(clave: string): Promise<string> {
  const sal = randomBytes(16);
  return `scrypt$${N}$${sal.toString('base64')}$${(await derivar(clave, sal, N)).toString('base64')}`;
}
const SENUELO = `scrypt$${N}$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(64).toString('base64')}`;
export async function comprobarClave(clave: string, guardada: string | null | undefined): Promise<boolean> {
  const [, n, sal, esperado] = (guardada ?? SENUELO).split('$') as [string, string, string, string];
  const k = await derivar(clave, Buffer.from(sal, 'base64'), Number(n));
  return timingSafeEqual(k, Buffer.from(esperado, 'base64')) && Boolean(guardada);
}
const COMUNES = ['contraseña', 'password', 'lacasa', '123456', 'qwerty', 'chocolate', 'zaragoza', 'transformacion'];
/** Requisitos de contraseña. Devuelve el motivo del rechazo o null. */
export function revisarClave(clave: string, correo: string): string | null {
  if (clave.length < 12) return 'La contraseña debe tener al menos 12 caracteres.';
  if (clave.length > 200) return 'La contraseña es demasiado larga.';
  if (new Set(clave).size < 6) return 'La contraseña repite demasiados caracteres.';
  const base = clave.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');
  const usuario = correo.split('@')[0]!.toLowerCase();
  if (usuario.length > 3 && clave.toLowerCase().includes(usuario)) return 'La contraseña no puede contener tu correo.';
  if (COMUNES.some((c) => base.replace(c.normalize('NFD').replace(/[\u0300-\u036f]/g, ''), '').length < 4 && base.includes(c.normalize('NFD').replace(/[\u0300-\u036f]/g, '')))) return 'La contraseña es demasiado previsible. Usa varias palabras sin relación.';
  return null;
}

export const nuevoToken = () => randomBytes(32).toString('base64url');
export const huella = (t: string) => createHash('sha256').update(t).digest('hex');
export const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

export function cifrar(texto: string, clave: string): string {
  const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', Buffer.from(clave, 'base64'), iv);
  const datos = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), datos]).toString('base64');
}
export function descifrar(texto: string, clave: string): string {
  const b = Buffer.from(texto, 'base64'); const d = createDecipheriv('aes-256-gcm', Buffer.from(clave, 'base64'), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

export const firmar = (texto: string, clave: string) => createHmac('sha256', Buffer.from(clave, 'base64')).update(texto).digest('base64url');
export function firmaValida(texto: string, firma: string, clave: string): boolean {
  const a = Buffer.from(firmar(texto, clave)); const b = Buffer.from(firma);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ------------------------------------------------ Segundo factor (RFC 6238)
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function secretoTotp(): string { return [...randomBytes(32)].map((b) => B32[b % 32]).join(''); }
function base32(t: string): Buffer {
  let bits = ''; for (const c of t) bits += B32.indexOf(c).toString(2).padStart(5, '0');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}
export function codigoTotp(secreto: string, paso: number): string {
  const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(paso));
  const h = createHmac('sha1', base32(secreto)).update(m).digest(); const o = h[19]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
export const pasoTotp = (ms = Date.now()) => Math.floor(ms / 30_000);
/** Devuelve el paso aceptado, o null. Un paso ya usado no se admite de nuevo. */
export function comprobarTotp(secreto: string, codigo: string, ultimoPaso: number, ms = Date.now()): number | null {
  const limpio = codigo.replace(/\s/g, '');
  for (const d of [0, -1, 1]) {
    const p = pasoTotp(ms) + d;
    if (p > ultimoPaso && limpio.length === 6 && timingSafeEqual(Buffer.from(codigoTotp(secreto, p)), Buffer.from(limpio.padEnd(6).slice(0, 6)))) return p;
  }
  return null;
}
export const codigosRecuperacion = () => Array.from({ length: 10 }, () => { const t = [...randomBytes(10)].map((b) => B32[b % 32]).join(''); return `${t.slice(0, 5)}-${t.slice(5)}`; });
