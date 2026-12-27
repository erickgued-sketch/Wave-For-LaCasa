import nodemailer from 'nodemailer';
import type { Config } from './config';

export interface Correo { disponible: boolean; enviar(para: string, asunto: string, texto: string): Promise<void> }
export function crearCorreo(c: Config): Correo {
  if (!c.SMTP_URL) return { disponible: false, enviar: async () => { throw new Error('Correo no configurado'); } };
  const t = nodemailer.createTransport(c.SMTP_URL);
  return { disponible: true, enviar: async (para, asunto, texto) => { await t.sendMail({ from: c.SMTP_REMITENTE, to: para, subject: asunto, text: texto }); } };
}
