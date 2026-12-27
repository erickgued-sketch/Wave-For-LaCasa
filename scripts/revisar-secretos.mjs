// Impide que lleguen a Git credenciales, datos operativos o claves en el código que descarga el navegador.
// Uso: npm run revisar:secretos            archivos versionados y, si existe, dist/web
//      npm run revisar:secretos -- --historial   además, todos los cambios confirmados
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
const SECRETOS = [
  ['clave privada', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/], ['clave de AWS', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/], ['token de GitHub', /\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}/],
  ['token de servicio', /\b(?:xox[abprs]-[A-Za-z0-9-]{10,}|sk-[A-Za-z0-9_-]{24,}|sk_live_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{35})\b/], ['JWT', /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/],
  ['conexión con contraseña', /\b(?:postgres(?:ql)?|mysql|smtps?|amqps?|rediss?|mongodb(?:\+srv)?):\/\/[^\s:@/'"`${}]+:(?!\$\{|clave@|solo-pruebas@)[^\s@/|'"`${}]{6,}@/],
  ['valor de una clave', /\b(?:CLAVE_(?:CIFRADO|FIRMA|PROPIETARIO_BD|SERVIDOR_BD)|COPIAS_CLAVE|S3_CLAVE_SECRETA)=(?!\$|cambiar-|32-bytes|otros-)["']?[A-Za-z0-9+/=_-]{20,}/],
];
const PROHIBIDOS = [/(^|\/)\.env(?!\.example$)(\.|$)/, /\.(pem|key|p12|pfx|dump|gpg|age|xlsx|sqlite|db)$/i, /\.sql\.gz$/i, /^(datos|evidencias|copias|exportaciones|secretos)\//, /^(?!plantillas\/).*\.csv$/i];
const hallazgos = [];
const mirar = (nombre, texto) => { for (const [tipo, re] of SECRETOS) { const m = re.exec(texto); if (m) hallazgos.push(`${nombre}:${texto.slice(0, m.index).split('\n').length} · ${tipo}`); } };

for (const f of git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean)) {
  if (PROHIBIDOS.some((re) => re.test(f))) hallazgos.push(`${f} · este tipo de archivo no debe versionarse`);
  if (existsSync(f) && statSync(f).size < 5e6) mirar(f, readFileSync(f, 'utf8'));
}
for (const f of readdirSync('plantillas')) if (readFileSync(path.join('plantillas', f), 'utf8').trim().split('\n').length !== 1) hallazgos.push(`plantillas/${f} · debe contener solo la cabecera`);
// El navegador no puede recibir ni los nombres de las variables secretas del servidor.
if (existsSync('dist/web')) for (const f of readdirSync('dist/web', { recursive: true, encoding: 'utf8' })) {
  const r = path.join('dist/web', f); if (!statSync(r).isFile()) continue; const t = readFileSync(r, 'utf8'); mirar(r, t);
  const m = /CLAVE_CIFRADO|CLAVE_FIRMA|CLAVE_SERVIDOR_BD|S3_CLAVE|COPIAS_CLAVE|BD_URL|lacasa_pruebas_|solo-pruebas|LAC-000[1-9]/.exec(t); if (m) hallazgos.push(`${r} · contiene «${m[0]}»`);
}
if (process.argv.includes('--historial')) mirar('historial de Git', git('log', '-p', '--no-color', '--all', '--', '.', ':!package-lock.json'));
if (hallazgos.length) { console.error(`Revisión de secretos: ${hallazgos.length} hallazgos\n  ${hallazgos.join('\n  ')}`); process.exit(1); }
console.log('Revisión de secretos: sin hallazgos.');
