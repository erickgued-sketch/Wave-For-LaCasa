// Receptor de pruebas: servidor SMTP mínimo y canal HTTP de alertas. Escribe lo recibido en su registro.
// Con CERTIFICADO, CLAVE_TLS y CUENTA (usuario:contraseña) atiende por TLS en el puerto 465 y exige identificarse.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
const { CERTIFICADO, CLAVE_TLS, CUENTA } = process.env;
const atender = (s) => {
  let dentro = !CUENTA; let esperando = false; let datos = false; let texto = ''; let para = ''; let resto = ''; s.write('220 receptor\r\n'); s.on('error', () => undefined);
  s.on('data', (d) => { resto += d; let i; while ((i = resto.indexOf('\r\n')) >= 0) { const l = resto.slice(0, i); resto = resto.slice(i + 2);
    if (datos) { if (l === '.') { datos = false; console.log(JSON.stringify({ para, correo: texto })); texto = ''; s.write('250 recibido\r\n'); } else texto += `${l}\n`; continue; }
    if (CUENTA && /^EHLO/i.test(l)) { s.write('250-receptor\r\n250 AUTH PLAIN\r\n'); continue; }
    if (/^AUTH PLAIN/i.test(l) && !l.split(' ')[2]) { esperando = true; s.write('334 \r\n'); continue; }
    if (esperando || /^AUTH PLAIN/i.test(l)) { esperando = false; dentro = Buffer.from(l.split(' ').at(-1), 'base64').toString() === `\0${CUENTA.replace(':', '\0')}`; s.write(dentro ? '235 bien\r\n' : '535 no\r\n'); continue; }
    if (!dentro && !/^(QUIT|EHLO|HELO)/i.test(l)) { s.write('530 identifiquese\r\n'); continue; }
    if (/^RCPT TO:/i.test(l)) para = l.replace(/^RCPT TO:\s*<([^>]*)>.*/i, '$1');
    if (/^DATA/i.test(l)) { datos = true; s.write('354 adelante\r\n'); } else if (/^QUIT/i.test(l)) { s.end('221 fin\r\n'); } else s.write('250 bien\r\n'); } });
};
if (CERTIFICADO) tls.createServer({ cert: readFileSync(CERTIFICADO), key: readFileSync(CLAVE_TLS) }, atender).listen(465); else net.createServer(atender).listen(2525);
http.createServer((q, r) => { let t = ''; q.on('data', (d) => (t += d)); q.on('end', () => { console.log(JSON.stringify({ alerta: t })); r.end('ok'); }); }).listen(9000);
console.log('listo'); process.on('SIGTERM', () => process.exit(0));
