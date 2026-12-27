import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import estaticos from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { TAMANO_MAXIMO } from './almacen';
import { leerSesion, rutasAcceso } from './autenticacion';
import { ErrorApp, traducirError } from './bd';
import { crearRutas, type Servicios } from './contexto';
import { rutasAdministracion } from './rutas/administracion';
import { rutasCierre } from './rutas/cierre';
import { rutasDatos } from './rutas/datos';
import { rutasEvidencias } from './rutas/evidencias';
import { rutasIniciativas } from './rutas/iniciativas';
import { rutasPaneles } from './rutas/paneles';
import { rutasReuniones } from './rutas/reuniones';
import { anotarError } from './incidencias';
import { rutasSeguimiento } from './rutas/seguimiento';

export function crearApp(s: Servicios, web?: string): FastifyInstance {
  const app = Fastify({
    logger: s.config.ENTORNO === 'pruebas' ? false : {
      level: 'info',
      // Sin cuerpos, cookies, consultas ni direcciones de red en los registros.
      serializers: { req: (r) => ({ metodo: r.method, ruta: r.url?.split('?')[0] }), res: (r) => ({ estado: r.statusCode }), err: (e) => ({ type: 'Error', message: e.name, stack: '', codigo: (e as { code?: string }).code }) },
    },
    trustProxy: s.config.PROXIES_DE_CONFIANZA ? ((_d: string, salto: number) => salto < s.config.PROXIES_DE_CONFIANZA) : false, bodyLimit: 5 * 1024 * 1024,
  });
  const origen = new URL(s.config.URL_PUBLICA).origin; const https = origen.startsWith('https:');
  app.register(cookie); app.register(multipart, { limits: { fileSize: TAMANO_MAXIMO, files: 1, fields: 10 } });
  app.decorateRequest('sesion', null);

  app.addHook('onRequest', async (req, res) => {
    res.headers({
      'content-security-policy': `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
      'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin',
      'permissions-policy': 'camera=(), microphone=(), geolocation=()', 'x-robots-tag': 'noindex, nofollow',
      ...(https ? { 'strict-transport-security': 'max-age=31536000; includeSubDomains' } : {}),
    });
    if (!req.url.startsWith('/api/')) return;
    res.header('cache-control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method)) {
      // Protección frente a peticiones de otros sitios, además de la cookie SameSite=Strict.
      if (req.headers['x-lacasa'] !== '1' || (req.headers.origin && req.headers.origin !== origen)) throw new ErrorApp(403, 'Origen de la petición no permitido.');
    }
  });
  app.addHook('preHandler', async (req) => {
    if (!req.url.startsWith('/api/')) return;
    const { publica, sinMfa } = req.routeOptions.config;
    req.sesion = await leerSesion(s, req);
    if (publica) return;
    if (!req.sesion) throw new ErrorApp(401, 'Inicia sesión para continuar.', undefined, 'sesion');
    if (!sinMfa && req.sesion.exigeMfa && !req.sesion.mfaVerificado) throw new ErrorApp(403, 'Completa el segundo factor para continuar.', undefined, 'segundo_factor');
  });
  app.setErrorHandler((e, req, res) => {
    const x = e as Error & { statusCode?: number; code?: string };
    const t = traducirError(e) ?? (x.code === 'FST_REQ_FILE_TOO_LARGE' ? new ErrorApp(413, 'El archivo supera el máximo de 15 MB.') : x.statusCode && x.statusCode < 500 ? new ErrorApp(x.statusCode, 'La petición no es válida.') : null);
    if (t) return res.status(t.estado).send({ error: t.message, codigo: t.codigo, datos: t.datos });
    req.log.error({ err: x }, 'Error no controlado'); anotarError(`${req.method} ${req.routeOptions.url ?? 'sin ruta'}`, x.code);
    if (s.config.ENTORNO === 'pruebas') console.error(e);
    return res.status(500).send({ error: 'No se ha podido completar la operación. Tus datos no han cambiado.', codigo: 'interno', referencia: req.id });
  });

  app.get('/salud', async () => ({ estado: 'activa' }));
  app.get('/salud/dependencias', async (_req, res) => {
    try { await Promise.all([s.bd.tx('lacasa_auth', null, (t) => t.q('SELECT 1')), s.almacen.comprobar()]); return { estado: 'correcta' }; }
    catch { return res.status(503).send({ estado: 'no disponible' }); }
  });

  app.after(() => {
    rutasAcceso(app, s);
    const ruta = crearRutas(app, s);
    for (const f of [rutasAdministracion, rutasPaneles, rutasIniciativas, rutasSeguimiento, rutasEvidencias, rutasCierre, rutasReuniones, rutasDatos]) f(ruta, s, app);
    app.all('/api/*', async () => { throw new ErrorApp(404, 'La dirección no existe.'); });
    if (web && existsSync(path.join(web, 'index.html'))) {
      app.register(estaticos, { root: web, wildcard: false, setHeaders: (r, f) => { r.header('cache-control', f.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'); } });
      app.setNotFoundHandler((req, res) => (req.method === 'GET' && !path.extname(req.url.split('?')[0]!) ? res.header('cache-control', 'no-cache').sendFile('index.html') : res.status(404).send({ error: 'No encontrado' })));
    }
  });
  return app;
}
