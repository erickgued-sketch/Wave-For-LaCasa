// Vigilancia de disponibilidad, separada del servicio. Consulta el control de salud
// y avisa por correo o por un canal interno cuando deja de responder y cuando se recupera.
import { writeFileSync } from 'node:fs';
import nodemailer from 'nodemailer';

const e = process.env; const url = e.VIGILANCIA_URL; const cada = Number(e.VIGILANCIA_SEGUNDOS || 60) * 1000; const maximo = Number(e.VIGILANCIA_FALLOS || 3);
if (!url) { console.error('Falta VIGILANCIA_URL.'); process.exit(1); }
if (!(e.SMTP_URL && e.ALERTAS_CORREO) && !e.ALERTAS_URL) console.warn('Vigilancia sin canal de aviso: configura SMTP_URL y ALERTAS_CORREO, o ALERTAS_URL. Las incidencias solo quedarán en este registro.');
const correo = e.SMTP_URL && e.ALERTAS_CORREO ? nodemailer.createTransport(e.SMTP_URL) : null;
const anotar = (evento: string, mas: object = {}) => console.log(JSON.stringify({ momento: new Date().toISOString(), evento, ...mas }));

async function avisar(texto: string) {
  const envios: Array<Promise<unknown>> = [];
  if (correo) envios.push(correo.sendMail({ from: e.SMTP_REMITENTE, to: e.ALERTAS_CORREO, subject: texto, text: `${texto}\n\nEntorno: ${e.ENTORNO ?? 'sin indicar'}\nHora: ${new Date().toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })}` }));
  if (e.ALERTAS_URL) envios.push(fetch(e.ALERTAS_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: texto }), signal: AbortSignal.timeout(10_000) }).then((r) => { if (!r.ok) throw new Error(String(r.status)); }));
  for (const r of await Promise.allSettled(envios)) if (r.status === 'rejected') anotar('aviso_no_enviado');
}
let fallos = 0; let caido = false;
async function comprobar() {
  const t = Date.now(); let correcto = false;
  try { correcto = (await fetch(url!, { signal: AbortSignal.timeout(10_000) })).ok; } catch { /* sin respuesta */ }
  if (correcto) { if (caido) { caido = false; anotar('recuperado'); await avisar('LACASA vuelve a estar disponible'); } fallos = 0; return; }
  fallos++; anotar('sin_respuesta', { fallos, ms: Date.now() - t });
  if (fallos >= maximo && !caido) { caido = true; anotar('alerta'); await avisar('LACASA no responde o ha perdido una dependencia'); }
}
anotar('vigilancia_iniciada'); let activa = true;
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => { activa = false; process.exit(0); });
while (activa) { await comprobar(); writeFileSync('/tmp/latido', ''); await new Promise((r) => setTimeout(r, cada)); }
