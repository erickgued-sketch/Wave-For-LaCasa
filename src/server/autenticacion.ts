import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import QRCode from 'qrcode';
import { z } from 'zod';
import { ROLES_CON_SEGUNDO_FACTOR } from '../shared/dominio';
import { ErrorApp, type Tx } from './bd';
import { obligatorio, validar, uuid, type Asignacion, type Servicios, type Sesion } from './contexto';
import { cifrar, cifrarClave, codigosRecuperacion, comprobarClave, comprobarTotp, descifrar, huella, nuevoToken, revisarClave, secretoTotp } from './seguridad';

const HORAS_SESION = 12; const MINUTOS_INACTIVIDAD = 120;
const correoZ = z.string().trim().toLowerCase().pipe(z.email('Escribe un correo válido.'));

export const nombreCookie = (s: Servicios) => (s.config.URL_PUBLICA.startsWith('https:') ? '__Host-lacasa_sesion' : 'lacasa_sesion');
const opciones = (s: Servicios) => ({ path: '/', httpOnly: true, sameSite: 'strict' as const, secure: s.config.URL_PUBLICA.startsWith('https:') });

export async function leerSesion(s: Servicios, req: FastifyRequest): Promise<Sesion | null> {
  const token = req.cookies[nombreCookie(s)];
  if (!token) return null;
  return s.bd.tx('lacasa_auth', null, async (t) => {
    const f = await t.uno(
      `SELECT x.id, x.usuario_id, x.mfa_verificado, x.ultima_en < now() - interval '1 minute' AS refrescar, u.correo, u.nombre, u.cargo, coalesce(c.mfa_activo, false) AS mfa_activo
         FROM sesiones x JOIN usuarios u ON u.id = x.usuario_id LEFT JOIN credenciales c ON c.usuario_id = u.id
        WHERE x.token_hash = $1 AND x.revocada_en IS NULL AND x.caduca_en > now() AND x.ultima_en > now() - make_interval(mins => $2) AND u.estado = 'activo'`, [huella(token), MINUTOS_INACTIVIDAD]);
    if (!f) return null;
    // Las consultas automáticas de una pantalla desatendida no alargan la sesión.
    if (f.refrescar && req.headers['x-lacasa-automatica'] !== '1') await t.q('UPDATE sesiones SET ultima_en = now() WHERE id = $1', [f.id]);
    const roles = await rolesDe(t, f.usuario_id);
    return { id: f.id, usuarioId: f.usuario_id, correo: f.correo, nombre: f.nombre, cargo: f.cargo, roles, mfaActivo: f.mfa_activo, mfaVerificado: f.mfa_verificado, exigeMfa: f.mfa_activo || exigeFactor(s, roles) };
  });
}
const exigeFactor = (s: Servicios, roles: Asignacion[]) => s.config.SEGUNDO_FACTOR === 'todos' || roles.some((r) => ROLES_CON_SEGUNDO_FACTOR.includes(r.rol));
async function rolesDe(t: Tx, usuarioId: string): Promise<Asignacion[]> {
  return await t.q(
    `SELECT rol, programa_id, frente_id, NULL::uuid AS titular_id FROM asignaciones WHERE usuario_id = $1
     UNION ALL
     SELECT a.rol, a.programa_id, a.frente_id, a.usuario_id FROM suplencias s JOIN usuarios u ON u.id = s.titular_id AND u.estado = 'activo'
       JOIN asignaciones a ON a.usuario_id = s.titular_id AND a.rol <> 'administrador'
      WHERE s.suplente_id = $1 AND s.revocada_en IS NULL AND hoy() BETWEEN s.desde AND s.hasta`, [usuarioId]) as unknown as Asignacion[];
}

async function limitar(s: Servicios, clave: string, maximo: number) {
  const n = await s.bd.tx('lacasa_auth', null, (t) => t.uno<{ n: number }>(`SELECT count(*)::int AS n FROM intentos_acceso WHERE clave = $1 AND momento > now() - interval '15 minutes'`, [clave]));
  if ((n?.n ?? 0) >= maximo) throw new ErrorApp(429, 'Demasiados intentos. Espera 15 minutos y vuelve a probar.');
}
const anotar = (s: Servicios, ...claves: string[]) => s.bd.tx('lacasa_auth', null, async (t) => { for (const c of claves) await t.q('INSERT INTO intentos_acceso (clave) VALUES ($1)', [c]); });

async function abrirSesion(s: Servicios, t: Tx, res: FastifyReply, usuarioId: string, mfa: boolean, agente: string | undefined) {
  const token = nuevoToken();
  await t.q('INSERT INTO sesiones (usuario_id, token_hash, mfa_verificado, agente, caduca_en) VALUES ($1, $2, $3, $4, now() + make_interval(hours => $5))', [usuarioId, huella(token), mfa, agente?.slice(0, 200) ?? null, HORAS_SESION]);
  res.setCookie(nombreCookie(s), token, { ...opciones(s), maxAge: HORAS_SESION * 3600 });
}

/** Crea un enlace de un solo uso. Las invitaciones anteriores de la persona dejan de servir. */
export async function crearInvitacion(s: Servicios, usuarioId: string, tipo: 'alta' | 'recuperacion', autor: string | null): Promise<{ enlace: string; caduca: Date }> {
  const token = nuevoToken(); const horas = tipo === 'alta' ? 72 : 1;
  const caduca = new Date(Date.now() + horas * 3_600_000);
  await s.bd.tx('lacasa_auth', autor, async (t) => {
    await t.q('UPDATE invitaciones SET anulada_en = now() WHERE usuario_id = $1 AND usada_en IS NULL AND anulada_en IS NULL', [usuarioId]);
    await t.q('INSERT INTO invitaciones (usuario_id, tipo, token_hash, caduca_en, creada_por) VALUES ($1, $2, $3, $4, $5)', [usuarioId, tipo, huella(token), caduca, autor]);
    await t.q('SELECT registrar_acceso($1, $2, $3)', [usuarioId, tipo === 'alta' ? 'invitacion enviada' : 'recuperacion solicitada', autor]);
  });
  // El token viaja en el fragmento: el navegador no lo envía al servidor ni queda en registros.
  return { enlace: `${s.config.URL_PUBLICA.replace(/\/$/, '')}/invitacion#${token}`, caduca };
}
export async function enviarInvitacion(s: Servicios, correo: string, nombre: string, tipo: 'alta' | 'recuperacion', enlace: string): Promise<boolean> {
  if (!s.correo.disponible) return false;
  const texto = tipo === 'alta'
    ? `Hola, ${nombre}:\n\nTienes acceso a LACASA · Oficina de Transformación. Abre este enlace para crear tu contraseña. Caduca en 72 horas y solo sirve una vez:\n\n${enlace}\n\nSi no esperabas este mensaje, ignóralo y avisa a la persona administradora.`
    : `Hola, ${nombre}:\n\nHemos recibido una solicitud para recuperar tu acceso. Este enlace caduca en 1 hora y solo sirve una vez:\n\n${enlace}\n\nSi no lo has pedido tú, ignora el mensaje: tu contraseña no cambia.`;
  await s.correo.enviar(correo, tipo === 'alta' ? 'Tu acceso a LACASA · Oficina de Transformación' : 'Recupera tu acceso a LACASA', texto);
  return true;
}

export function rutasAcceso(app: FastifyInstance, s: Servicios) {
  const auth = <T,>(fn: (t: Tx) => Promise<T>, usuario: string | null = null) => s.bd.tx('lacasa_auth', usuario, fn);
  const estado = (x: Sesion) => (!x.exigeMfa || x.mfaVerificado ? 'dentro' : x.mfaActivo ? 'segundo_factor' : 'configurar_segundo_factor');

  app.get('/api/acceso/estado', { config: { publica: true } }, async (req) => (req.sesion ? { paso: estado(req.sesion), nombre: req.sesion.nombre } : { paso: 'entrar', correo: s.correo.disponible }));

  app.post('/api/acceso/entrar', { config: { publica: true } }, async (req, res) => {
    const { correo, clave } = validar(z.object({ correo: correoZ, clave: z.string().min(1).max(200) }), req.body);
    const kc = `correo:${huella(correo)}`; const ki = `ip:${huella(req.ip)}`;
    await limitar(s, kc, 5); await limitar(s, ki, 50);
    const f = await auth((t) => t.uno('SELECT u.id, u.estado, c.clave_hash FROM usuarios u LEFT JOIN credenciales c ON c.usuario_id = u.id WHERE lower(u.correo) = $1', [correo]));
    if (!(await comprobarClave(clave, f?.clave_hash)) || f?.estado !== 'activo') { await anotar(s, kc, ki); throw new ErrorApp(401, 'El correo o la contraseña no son correctos.'); }
    await auth(async (t) => { await t.q('DELETE FROM intentos_acceso WHERE clave = $1', [kc]); await abrirSesion(s, t, res, f.id, false, req.headers['user-agent']); await t.q('SELECT registrar_acceso($1, $2, NULL)', [f.id, 'inicio de sesion']); });
    const roles = await auth((t) => rolesDe(t, f.id)); const mfa = await auth((t) => t.uno('SELECT mfa_activo FROM credenciales WHERE usuario_id = $1', [f.id]));
    const exige = mfa!.mfa_activo || exigeFactor(s, roles);
    return { paso: !exige ? 'dentro' : mfa!.mfa_activo ? 'segundo_factor' : 'configurar_segundo_factor' };
  });

  app.post('/api/acceso/segundo-factor', { config: { sinMfa: true } }, async (req, res) => {
    const x = req.sesion!; const { codigo } = validar(z.object({ codigo: obligatorio(20) }), req.body); const k = `mfa:${x.usuarioId}`;
    await limitar(s, k, 5);
    const ok = await auth(async (t) => {
      const c = await t.uno('SELECT * FROM credenciales WHERE usuario_id = $1 FOR UPDATE', [x.usuarioId]);
      if (!c?.mfa_activo) return false;
      const paso = comprobarTotp(descifrar(c.mfa_secreto, s.config.CLAVE_CIFRADO), codigo, c.mfa_ultimo_paso);
      const h = huella(codigo.trim().toUpperCase());
      if (paso !== null) await t.q('UPDATE credenciales SET mfa_ultimo_paso = $2 WHERE usuario_id = $1', [x.usuarioId, paso]);
      else if (c.codigos_recuperacion.includes(h)) { await t.q('UPDATE credenciales SET codigos_recuperacion = array_remove(codigos_recuperacion, $2) WHERE usuario_id = $1', [x.usuarioId, h]); await t.q('SELECT registrar_acceso($1, $2, NULL)', [x.usuarioId, 'codigo de recuperacion usado']); }
      else return false;
      await t.q('UPDATE sesiones SET revocada_en = now() WHERE id = $1', [x.id]); await abrirSesion(s, t, res, x.usuarioId, true, req.headers['user-agent']); await t.q('DELETE FROM intentos_acceso WHERE clave = $1', [k]);
      return true;
    });
    if (!ok) { await anotar(s, k); throw new ErrorApp(401, 'El código no es válido o ya se ha usado.'); }
    return { paso: 'dentro' };
  });

  app.post('/api/acceso/segundo-factor/preparar', { config: { sinMfa: true } }, async (req) => {
    const x = req.sesion!; if (x.mfaActivo) throw new ErrorApp(409, 'El segundo factor ya está activo.');
    const secreto = secretoTotp();
    await auth((t) => t.q('UPDATE credenciales SET mfa_secreto = $2, actualizado_en = now() WHERE usuario_id = $1 AND NOT mfa_activo', [x.usuarioId, cifrar(secreto, s.config.CLAVE_CIFRADO)]));
    const uri = `otpauth://totp/${encodeURIComponent(`LACASA:${x.correo}`)}?secret=${secreto}&issuer=LACASA&algorithm=SHA1&digits=6&period=30`;
    return { secreto, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) };
  });

  app.post('/api/acceso/segundo-factor/activar', { config: { sinMfa: true } }, async (req, res) => {
    const x = req.sesion!; const { codigo } = validar(z.object({ codigo: obligatorio(20) }), req.body); const k = `mfa:${x.usuarioId}`;
    await limitar(s, k, 5);
    const codigos = codigosRecuperacion();
    const ok = await auth(async (t) => {
      const c = await t.uno('SELECT * FROM credenciales WHERE usuario_id = $1 FOR UPDATE', [x.usuarioId]);
      if (c?.mfa_activo || !c?.mfa_secreto) return false;
      const paso = comprobarTotp(descifrar(c.mfa_secreto, s.config.CLAVE_CIFRADO), codigo, 0); if (paso === null) return false;
      await t.q('UPDATE credenciales SET mfa_activo = true, mfa_ultimo_paso = $2, codigos_recuperacion = $3, actualizado_en = now() WHERE usuario_id = $1', [x.usuarioId, paso, codigos.map(huella)]);
      await t.q('UPDATE sesiones SET revocada_en = now() WHERE usuario_id = $1 AND revocada_en IS NULL', [x.usuarioId]);
      await abrirSesion(s, t, res, x.usuarioId, true, req.headers['user-agent']); await t.q('SELECT registrar_acceso($1, $2, NULL)', [x.usuarioId, 'segundo factor activado']);
      return true;
    });
    if (!ok) { await anotar(s, k); throw new ErrorApp(401, 'El código no es válido. Comprueba la hora de tu teléfono.'); }
    return { codigos };
  });

  app.post('/api/acceso/salir', { config: { publica: true } }, async (req, res) => {
    if (req.sesion) await auth((t) => t.q('UPDATE sesiones SET revocada_en = now() WHERE id = $1', [req.sesion!.id]));
    res.clearCookie(nombreCookie(s), opciones(s)); return { ok: true };
  });

  const vigente = `SELECT i.id, i.tipo, u.id AS usuario_id, u.nombre, u.correo, u.estado FROM invitaciones i JOIN usuarios u ON u.id = i.usuario_id
    WHERE i.token_hash = $1 AND i.usada_en IS NULL AND i.anulada_en IS NULL AND i.caduca_en > now() AND u.estado <> 'desactivado'`;
  const caducada = () => new ErrorApp(410, 'El enlace ha caducado o ya se ha usado. Pide uno nuevo.');
  app.post('/api/acceso/invitacion/comprobar', { config: { publica: true } }, async (req) => {
    const { token } = validar(z.object({ token: obligatorio(100) }), req.body); const ki = `ip:${huella(req.ip)}`; await limitar(s, ki, 50);
    const f = await auth((t) => t.uno(vigente, [huella(token)])); if (!f) { await anotar(s, ki); throw caducada(); }
    return { nombre: f.nombre, correo: f.correo, tipo: f.tipo };
  });
  app.post('/api/acceso/invitacion/aceptar', { config: { publica: true } }, async (req, res) => {
    const { token, clave } = validar(z.object({ token: obligatorio(100), clave: z.string().max(200) }), req.body); const ki = `ip:${huella(req.ip)}`; await limitar(s, ki, 50);
    const f = await auth((t) => t.uno(vigente, [huella(token)])); if (!f) { await anotar(s, ki); throw caducada(); }
    const fallo = revisarClave(clave, f.correo); if (fallo) throw new ErrorApp(422, fallo);
    const hash = await cifrarClave(clave);
    await auth(async (t) => {
      const u = await t.q('UPDATE invitaciones SET usada_en = now() WHERE id = $1 AND usada_en IS NULL AND anulada_en IS NULL AND caduca_en > now() RETURNING id', [f.id]); if (!u.length) throw caducada();
      await t.q('INSERT INTO credenciales (usuario_id, clave_hash) VALUES ($1, $2) ON CONFLICT (usuario_id) DO UPDATE SET clave_hash = $2, actualizado_en = now()', [f.usuario_id, hash]);
      await t.q(`UPDATE usuarios SET estado = 'activo' WHERE id = $1 AND estado = 'invitado'`, [f.usuario_id]);
      await t.q('UPDATE sesiones SET revocada_en = now() WHERE usuario_id = $1 AND revocada_en IS NULL', [f.usuario_id]);
      await t.q('SELECT registrar_acceso($1, $2, NULL)', [f.usuario_id, f.tipo === 'alta' ? 'alta completada' : 'contraseña recuperada']);
      await abrirSesion(s, t, res, f.usuario_id, false, req.headers['user-agent']);
    }, f.usuario_id);
    return { ok: true };
  });

  app.post('/api/acceso/recuperar', { config: { publica: true } }, async (req) => {
    const { correo } = validar(z.object({ correo: correoZ }), req.body); const ki = `recuperar:${huella(req.ip)}`; const kc = `recuperar:${huella(correo)}`;
    await limitar(s, ki, 20); await limitar(s, kc, 3); await anotar(s, ki, kc);
    // La respuesta es idéntica exista o no la cuenta; el envío no retrasa la respuesta.
    void (async () => {
      const u = await auth((t) => t.uno(`SELECT id, nombre, correo FROM usuarios WHERE lower(correo) = $1 AND estado = 'activo'`, [correo]));
      if (u && s.correo.disponible) await enviarInvitacion(s, u.correo, u.nombre, 'recuperacion', (await crearInvitacion(s, u.id, 'recuperacion', null)).enlace);
    })().catch(() => req.log.error({ codigo: 'correo_recuperacion' }, 'No se pudo enviar un correo de recuperación'));
    return { mensaje: s.correo.disponible ? 'Si la cuenta existe, recibirás un enlace para recuperar el acceso.' : 'El envío de correo no está configurado. Pide un enlace de recuperación a la persona administradora.' };
  });

  app.post('/api/acceso/cambiar-clave', {}, async (req) => {
    const x = req.sesion!; const { actual, nueva } = validar(z.object({ actual: z.string().max(200), nueva: z.string().max(200) }), req.body); const k = `clave:${x.usuarioId}`;
    await limitar(s, k, 5);
    const c = await auth((t) => t.uno('SELECT clave_hash FROM credenciales WHERE usuario_id = $1', [x.usuarioId]));
    if (!(await comprobarClave(actual, c?.clave_hash))) { await anotar(s, k); throw new ErrorApp(422, 'La contraseña actual no es correcta.'); }
    const fallo = revisarClave(nueva, x.correo); if (fallo) throw new ErrorApp(422, fallo);
    const hash = await cifrarClave(nueva);
    await auth(async (t) => { await t.q('UPDATE credenciales SET clave_hash = $2, actualizado_en = now() WHERE usuario_id = $1', [x.usuarioId, hash]); await t.q('UPDATE sesiones SET revocada_en = now() WHERE usuario_id = $1 AND id <> $2 AND revocada_en IS NULL', [x.usuarioId, x.id]); await t.q('SELECT registrar_acceso($1, $2, NULL)', [x.usuarioId, 'contraseña cambiada']); });
    return { ok: true };
  });
  app.get('/api/acceso/sesiones', {}, async (req) => auth((t) => t.q('SELECT id, agente, creada_en, ultima_en, id = $2 AS actual FROM sesiones WHERE usuario_id = $1 AND revocada_en IS NULL AND caduca_en > now() ORDER BY ultima_en DESC', [req.sesion!.usuarioId, req.sesion!.id])));
  app.post('/api/acceso/sesiones/:id/revocar', {}, async (req) => {
    const id = validar(uuid, (req.params as { id: string }).id);
    await auth((t) => t.q('UPDATE sesiones SET revocada_en = now() WHERE id = $1 AND usuario_id = $2', [id, req.sesion!.usuarioId])); return { ok: true };
  });
}
