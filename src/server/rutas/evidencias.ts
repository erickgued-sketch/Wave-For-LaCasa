import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { TIPOS_EVIDENCIA, type TipoEvidencia } from '../../shared/dominio';
import { nombreSeguro, tipoArchivo, EXTENSIONES } from '../almacen';
import { ErrorApp } from '../bd';
import { insertar, nulo, texto, uuid, validar, type Ruta, type Servicios } from '../contexto';
import { iniciativaPorId } from '../etapas';
import { firmaValida, firmar, sha256 } from '../seguridad';

const SEGUNDOS = 60;
export function rutasEvidencias(ruta: Ruta, s: Servicios, app: FastifyInstance) {
  app.post('/api/iniciativas/:id/evidencias', async (req) => {
    const id = validar(uuid, (req.params as { id: string }).id); const usuario = req.sesion!.usuarioId;
    const parte = await req.file(); if (!parte) throw new ErrorApp(422, 'Elige un archivo.');
    const datos = await parte.toBuffer(); const campo = (k: string) => { const c = parte.fields[k]; return c && !Array.isArray(c) && c.type === 'field' ? String(c.value) : undefined; };
    const b = validar(z.object({ tipo: z.enum(Object.keys(TIPOS_EVIDENCIA) as [TipoEvidencia, ...TipoEvidencia[]]), hito_id: nulo(uuid), descripcion: nulo(texto(500)) }), { tipo: campo('tipo'), hito_id: campo('hito_id'), descripcion: campo('descripcion') });
    const nombre = nombreSeguro(parte.filename); const mime = tipoArchivo(nombre, datos);
    if (!mime) throw new ErrorApp(422, `El contenido no corresponde a un tipo admitido: ${EXTENSIONES.join(', ')}.`);
    const clave = `${id}/${randomUUID()}`;
    return s.bd.tx('lacasa_app', usuario, async (tx) => {
      await iniciativaPorId(tx, id);
      if (b.hito_id && !(await tx.uno('SELECT 1 FROM hitos WHERE id = $1 AND iniciativa_id = $2', [b.hito_id, id]))) throw new ErrorApp(422, 'El hito no pertenece a la iniciativa.');
      const e = await insertar(tx, 'evidencias', { iniciativa_id: id, tipo: b.tipo, hito_id: b.hito_id, descripcion: b.descripcion, nombre, clave_almacen: clave, tipo_mime: mime, tamano: datos.length, sha256: sha256(datos), subido_por: usuario });
      // La fila solo se confirma si el archivo ha quedado guardado.
      await s.almacen.guardar(clave, datos);
      return { id: e, nombre };
    });
  });
  ruta('POST', '/evidencias/:id/revisar', { cuerpo: z.object({ estado: z.enum(['aceptada', 'rechazada']), motivo: nulo(texto()) }) }, async ({ tx, id, cuerpo: b }) => { await tx.q('SELECT revisar_evidencia($1, $2, $3)', [id, b.estado, b.motivo ?? null]); });
  ruta('GET', '/evidencias/:id/enlace', {}, async ({ tx, id, usuario }) => {
    if (!(await tx.uno('SELECT 1 FROM evidencias WHERE id = $1', [id]))) throw new ErrorApp(404, 'No se encuentra el archivo o no tienes acceso.');
    const caduca = Math.floor(Date.now() / 1000) + SEGUNDOS;
    return { url: `/api/evidencias/${id}/archivo?caduca=${caduca}&firma=${firmar(`${id}|${usuario}|${caduca}`, s.config.CLAVE_FIRMA)}` };
  });
  // El enlace caduca, es personal y vuelve a comprobar el permiso al abrirse.
  app.get('/api/evidencias/:id/archivo', async (req, res) => {
    const id = validar(uuid, (req.params as { id: string }).id); const usuario = req.sesion!.usuarioId;
    const q = validar(z.object({ caduca: z.coerce.number().int(), firma: z.string().max(200) }), req.query);
    if (q.caduca < Date.now() / 1000 || !firmaValida(`${id}|${usuario}|${q.caduca}`, q.firma, s.config.CLAVE_FIRMA)) throw new ErrorApp(403, 'El enlace ha caducado. Vuelve a abrir el archivo desde la ficha.');
    const e = await s.bd.tx('lacasa_app', usuario, (tx) => tx.uno('SELECT * FROM evidencias WHERE id = $1', [id])); if (!e) throw new ErrorApp(404, 'No se encuentra el archivo o no tienes acceso.');
    const datos = await s.almacen.leer(e.clave_almacen);
    if (sha256(datos) !== e.sha256) { req.log.error({ codigo: 'evidencia_alterada' }, 'La huella de un archivo no coincide'); throw new ErrorApp(500, 'El archivo no supera la verificación de integridad. Avisa a Administración.'); }
    return res.headers({ 'content-type': e.tipo_mime, 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(e.nombre)}`, 'cache-control': 'private, no-store' }).send(datos);
  });
}
