// Receptor de pruebas: servidor SMTP mínimo y canal HTTP de alertas. Escribe lo recibido en su registro.
import http from 'node:http';
import net from 'node:net';
net.createServer((s) => {
  let datos = false; let texto = ''; let para = ''; let resto = ''; s.write('220 receptor\r\n'); s.on('error', () => undefined);
  s.on('data', (d) => { resto += d; let i; while ((i = resto.indexOf('\r\n')) >= 0) { const l = resto.slice(0, i); resto = resto.slice(i + 2);
    if (datos) { if (l === '.') { datos = false; console.log(JSON.stringify({ para, correo: texto })); texto = ''; s.write('250 recibido\r\n'); } else texto += `${l}\n`; continue; }
    if (/^RCPT TO:/i.test(l)) para = l.replace(/^RCPT TO:\s*<([^>]*)>.*/i, '$1');
    if (/^DATA/i.test(l)) { datos = true; s.write('354 adelante\r\n'); } else if (/^QUIT/i.test(l)) { s.end('221 fin\r\n'); } else s.write('250 bien\r\n'); } });
}).listen(2525);
http.createServer((q, r) => { let t = ''; q.on('data', (d) => (t += d)); q.on('end', () => { console.log(JSON.stringify({ alerta: t })); r.end('ok'); }); }).listen(9000);
console.log('listo'); process.on('SIGTERM', () => process.exit(0));
