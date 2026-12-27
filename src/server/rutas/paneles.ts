import { z } from 'zod';
import { leerFiltros } from '../../shared/cartera';
import { sumarDias } from '../../shared/dominio';
import type { Ruta, Servicios } from '../contexto';
import { cargarCartera, leerReglas, publica } from '../cartera';

interface Cambio { codigo: string; titulo: string; cambio: string; antes: string | number | null; despues: string | number | null; importe: number | null }

export function rutasPaneles(ruta: Ruta, s: Servicios) {
  ruta('GET', '/cambios', {}, async ({ tx }) => tx.uno('SELECT app.marca_de_cambios()::text AS marca'));
  ruta('GET', '/yo', {}, async ({ tx, sesion, usuario }) => {
    const { reglas, confirmadas } = await leerReglas(tx);
    return {
      usuario: { id: usuario, nombre: sesion.nombre, correo: sesion.correo, cargo: sesion.cargo, mfa: sesion.mfaActivo }, roles: sesion.roles,
      organizacion: (await tx.uno('SELECT * FROM organizacion')) ?? null, hoy: (await tx.uno('SELECT hoy()'))!.hoy,
      programas: await tx.q('SELECT * FROM programas ORDER BY nombre'), frentes: await tx.q('SELECT * FROM frentes ORDER BY nombre'),
      catalogos: await tx.q('SELECT * FROM catalogos ORDER BY tipo, codigo'),
      personas: await tx.q(`SELECT u.id, u.nombre, u.estado, u.cargo, coalesce(array_agg(DISTINCT a.rol) FILTER (WHERE a.rol IS NOT NULL), '{}') AS roles FROM usuarios u LEFT JOIN asignaciones a ON a.usuario_id = u.id GROUP BY u.id ORDER BY u.nombre`),
      preferencias: Object.fromEntries((await tx.q('SELECT clave, valor FROM preferencias WHERE usuario_id = $1', [usuario])).map((p) => [p.clave, p.valor])),
      vistas: await tx.q('SELECT v.*, v.usuario_id = $1 AS propia FROM vistas v ORDER BY v.nombre', [usuario]),
      avisos: (await tx.uno('SELECT count(*)::int AS n FROM avisos WHERE usuario_id = $1 AND leido_en IS NULL', [usuario]))!.n,
      reglas, reglas_confirmadas: confirmadas ? { desde: confirmadas.vigente_desde, en: confirmadas.confirmada_en } : null,
      ejercicios: (await tx.q(`SELECT DISTINCT ejercicio FROM (SELECT ejercicio FROM valores_impacto UNION SELECT ejercicio FROM objetivos UNION SELECT ejercicio FROM organizacion UNION SELECT ejercicio FROM periodos) x ORDER BY 1`)).map((e) => e.ejercicio),
      revision: s.config.REVISION,
    };
  });

  ruta('GET', '/cartera', {}, async ({ tx, req, usuario }) => publica(await cargarCartera(tx, leerFiltros(req.query as Record<string, unknown>), usuario)));

  // Información propia de la Oficina: evolución, cambios y colas de trabajo.
  ruta('GET', '/oficina', {}, async ({ tx, req, usuario }) => {
    const f = leerFiltros(req.query as Record<string, unknown>); const c = await cargarCartera(tx, f, usuario);
    const ids = c.filas.map((x) => x.id);
    const evolucion = await tx.q(
      `SELECT c.fecha, d.etapa, sum(d.valor_etapa_cts)::bigint AS valor, count(*)::int AS iniciativas FROM cortes c JOIN cortes_detalle d ON d.corte_id = c.id
        WHERE c.tipo = 'semanal' AND c.ejercicio = $1 AND d.situacion <> 'cancelada' AND d.iniciativa_id = ANY ($2) GROUP BY 1, 2 ORDER BY 1, 2`, [c.ejercicio, ids]);
    const corte = await tx.uno(`SELECT c.id, c.fecha, c.tipo, c.creado_en FROM cortes c WHERE c.tipo = 'reunion' ORDER BY c.creado_en DESC LIMIT 1`) ?? await tx.uno(`SELECT c.id, c.fecha, c.tipo, c.creado_en FROM cortes c WHERE c.ejercicio = $1 ORDER BY c.creado_en DESC LIMIT 1`, [c.ejercicio]);
    const antes = corte ? new Map((await tx.q('SELECT * FROM cortes_detalle WHERE corte_id = $1 AND iniciativa_id = ANY ($2)', [corte.id, ids])).map((d) => [d.iniciativa_id as string, d])) : new Map();
    const cambios = corte ? c.filas.flatMap((x): Cambio[] => {
      const a = antes.get(x.id);
      if (!a) return [{ codigo: x.codigo, titulo: x.titulo, cambio: 'Nueva en la cartera', antes: null, despues: `L${x.etapa}`, importe: null }];
      const l: Cambio[] = [];
      if (a.etapa !== x.etapa) l.push({ codigo: x.codigo, titulo: x.titulo, cambio: 'Etapa', antes: `L${a.etapa}`, despues: `L${x.etapa}`, importe: null });
      if (a.situacion !== x.situacion) l.push({ codigo: x.codigo, titulo: x.titulo, cambio: 'Situación', antes: a.situacion, despues: x.situacion, importe: null });
      if (a.prevision_cts !== x.r.prevision && x.r.prevision !== null) l.push({ codigo: x.codigo, titulo: x.titulo, cambio: 'Previsión', antes: a.prevision_cts, despues: x.r.prevision, importe: x.r.prevision - (a.prevision_cts ?? 0) });
      return l;
    }) : [];
    return {
      evolucion, corte: corte ?? null, cambios,
      bloqueos: await tx.q(`SELECT r.id, r.titulo, r.expuesto_cts, r.fecha_limite, r.responsable_id, i.codigo, i.titulo AS iniciativa FROM riesgos r JOIN iniciativas i ON i.id = r.iniciativa_id WHERE r.tipo = 'bloqueo' AND r.estado = 'abierto' AND i.id = ANY ($1)
        UNION ALL SELECT a.id, a.bloqueo, a.expuesto_cts, a.fecha_limite, i.responsable_id, i.codigo, i.titulo FROM (SELECT DISTINCT ON (iniciativa_id) * FROM actualizaciones ORDER BY iniciativa_id, semana DESC, version DESC) a JOIN iniciativas i ON i.id = a.iniciativa_id WHERE a.bloqueo IS NOT NULL AND i.id = ANY ($1) AND i.situacion <> 'cancelada'`, [ids]),
      solicitudes: await tx.q(`SELECT s.id, s.tipo, s.etapa_destino, s.accion, s.creado_en, s.solicitante_id, i.codigo, i.titulo, s.firmas_requeridas, coalesce((SELECT array_agg(f.rol) FROM firmas f WHERE f.solicitud_id = s.id), '{}') AS firmadas FROM solicitudes s JOIN iniciativas i ON i.id = s.iniciativa_id WHERE s.estado = 'en_revision' AND i.id = ANY ($1) ORDER BY s.creado_en`, [ids]),
      sin_actualizar: c.filas.filter((x) => x.estado_semanal === 'sin_actualizar' && x.situacion === 'activa' && x.etapa >= 1 && !x.archivada).map((x) => ({ codigo: x.codigo, titulo: x.titulo, responsable_id: x.responsable_id, dias: x.dias_sin_actualizar })),
      objetivos: await tx.q('SELECT DISTINCT ON (ambito, programa_id, frente_id) ambito, programa_id, frente_id, importe_cts, version, vigente_desde FROM objetivos WHERE ejercicio = $1 AND ambito <> $2 AND vigente_desde <= hoy() ORDER BY ambito, programa_id, frente_id, version DESC', [c.ejercicio, 'iniciativa']),
    };
  });

  ruta('GET', '/mi-trabajo', {}, async ({ tx, usuario, req }) => {
    const c = await cargarCartera(tx, { ejercicio: leerFiltros(req.query as Record<string, unknown>).ejercicio, mias: true }, usuario);
    const hoy = c.hoy; const semana = sumarDias(hoy, 7); const yo = '(SELECT identidades())';
    const tareas = await tx.q(
      `SELECT 'hito' AS tipo, h.id, i.codigo, i.titulo AS iniciativa, h.titulo, coalesce(h.fecha_prevista, h.fecha_comprometida) AS fecha, 'hitos' AS seccion FROM hitos h JOIN iniciativas i ON i.id = h.iniciativa_id
        WHERE h.responsable_id IN ${yo} AND h.fecha_real IS NULL AND h.eliminado_en IS NULL AND i.situacion = 'activa' AND i.archivada_en IS NULL AND coalesce(h.fecha_prevista, h.fecha_comprometida) <= $1
       UNION ALL SELECT 'accion', a.id, i.codigo, i.titulo, a.titulo, a.fecha, 'riesgos' FROM acciones a LEFT JOIN iniciativas i ON i.id = a.iniciativa_id WHERE a.responsable_id IN ${yo} AND a.estado IN ('pendiente','en_curso') AND a.fecha <= $1
       UNION ALL SELECT 'decision', d.id, i.codigo, i.titulo, d.decision, d.fecha_limite, 'riesgos' FROM decisiones d LEFT JOIN iniciativas i ON i.id = d.iniciativa_id WHERE d.decisor_id IN ${yo} AND d.estado = 'pendiente'
       ORDER BY fecha`, [semana]);
    return {
      hoy, filas: c.filas, ejercicio: c.ejercicio, tareas,
      devueltas: await tx.q(`SELECT DISTINCT ON (s.iniciativa_id, s.tipo) s.id, i.codigo, i.titulo, s.tipo, s.etapa_destino, s.motivo_resolucion, s.resuelto_en, s.estado FROM solicitudes s JOIN iniciativas i ON i.id = s.iniciativa_id
        WHERE (s.solicitante_id IN ${yo} OR i.responsable_id IN ${yo}) AND i.archivada_en IS NULL ORDER BY s.iniciativa_id, s.tipo, s.creado_en DESC`).then((l) => l.filter((x) => x.estado === 'devuelta' || (x.estado === 'anulada' && x.resuelto_en > new Date(Date.now() - 14 * 864e5)))),
      reales_devueltos: await tx.q(`SELECT * FROM (SELECT DISTINCT ON (v.linea_id, v.ejercicio, v.mes) v.id, v.estado, v.ejercicio, v.mes, v.importe_cts, v.motivo_resolucion, i.codigo, i.titulo FROM valores_impacto v JOIN iniciativas i ON i.id = v.iniciativa_id
        WHERE v.escenario = 'real' AND (v.creado_por IN ${yo} OR i.responsable_id IN ${yo}) ORDER BY v.linea_id, v.ejercicio, v.mes, v.version DESC) x WHERE estado = 'devuelto'`),
      sin_actualizar: c.filas.filter((x) => x.estado_semanal === 'sin_actualizar' && x.situacion === 'activa' && x.etapa >= 1).map((x) => x.codigo),
    };
  });

  ruta('GET', '/aprobaciones', {}, async ({ tx, sesion, usuario }) => {
    const roles = [...new Set(sesion.roles.map((r) => r.rol))];
    return {
      solicitudes: await tx.q(
        `SELECT s.*, i.codigo, i.titulo, i.etapa, i.frente_id, i.programa_id, i.responsable_id, i.tipo_beneficio,
                coalesce((SELECT json_agg(json_build_object('rol', f.rol, 'usuario_id', f.usuario_id, 'creado_en', f.creado_en)) FROM firmas f WHERE f.solicitud_id = s.id), '[]') AS firmas,
                (SELECT array_agg(r) FROM unnest(s.firmas_requeridas) r WHERE r = ANY ($2) AND tiene_rol(ARRAY[r], i.programa_id, i.frente_id) AND NOT EXISTS (SELECT 1 FROM firmas f WHERE f.solicitud_id = s.id AND f.rol = r)) AS puedo
           FROM solicitudes s JOIN iniciativas i ON i.id = s.iniciativa_id WHERE s.estado = 'en_revision' AND s.solicitante_id <> $1 AND i.responsable_id IS DISTINCT FROM $1
            AND NOT EXISTS (SELECT 1 FROM firmas f WHERE f.solicitud_id = s.id AND f.usuario_id = $1) ORDER BY s.creado_en`, [usuario, roles]).then((l) => l.filter((x) => x.puedo?.length)),
      reales: roles.includes('finanzas') ? await tx.q(
        `SELECT v.id, v.ejercicio, v.mes, v.importe_cts, v.referencia_origen, v.motivo, v.evidencia_id, v.rectificacion, v.creado_por, v.creado_en, l.concepto, l.descripcion, i.codigo, i.titulo, i.responsable_id, e.nombre AS evidencia,
                (SELECT p.importe_cts FROM valores_impacto p WHERE p.linea_id = v.linea_id AND p.ejercicio = v.ejercicio AND p.mes = v.mes AND p.escenario = 'plan' AND p.estado = 'aprobado' ORDER BY p.version DESC LIMIT 1) AS plan_cts,
                (SELECT p.importe_cts FROM valores_impacto p WHERE p.linea_id = v.linea_id AND p.ejercicio = v.ejercicio AND p.mes = v.mes AND p.escenario = 'real' AND p.estado = 'validado' ORDER BY p.version DESC LIMIT 1) AS anterior_cts
           FROM valores_impacto v JOIN lineas_impacto l ON l.id = v.linea_id JOIN iniciativas i ON i.id = v.iniciativa_id LEFT JOIN evidencias e ON e.id = v.evidencia_id
          WHERE v.estado = 'declarado' AND v.iniciativa_id IN (SELECT iniciativas_de_finanzas()) AND NOT EXISTS (SELECT 1 FROM valores_impacto x WHERE x.linea_id = v.linea_id AND x.ejercicio = v.ejercicio AND x.mes = v.mes AND x.escenario = 'real' AND x.version > v.version)
          ORDER BY v.ejercicio, v.mes, i.codigo`) : [],
      repartos: roles.includes('finanzas') ? await tx.q(
        `SELECT r.*, l.concepto, l.clave_atribucion, i.codigo, i.titulo, (SELECT json_agg(json_build_object('codigo', x.codigo, 'titulo', x.titulo, 'porcentaje_pb', d.porcentaje_pb) ORDER BY d.orden) FROM repartos_detalle d JOIN iniciativas x ON x.id = d.iniciativa_id WHERE d.reparto_id = r.id) AS detalle
           FROM repartos r JOIN lineas_impacto l ON l.id = r.linea_id JOIN iniciativas i ON i.id = r.iniciativa_id WHERE r.estado = 'propuesto' AND r.iniciativa_id IN (SELECT iniciativas_de_finanzas())`) : [],
      evidencias: await tx.q(
        `SELECT e.id, e.nombre, e.tipo, e.subido_por, e.subido_en, e.hito_id, h.titulo AS hito, i.codigo, i.titulo FROM evidencias e JOIN iniciativas i ON i.id = e.iniciativa_id LEFT JOIN hitos h ON h.id = e.hito_id
          WHERE e.estado = 'pendiente' AND e.subido_por <> $1 AND e.tipo <> 'real' AND i.archivada_en IS NULL
            AND i.id IN (SELECT iniciativas_con_rol(CASE WHEN e.tipo IN ('caso','continuidad','comprobante') AND i.tipo_beneficio <> 'no_financiero' THEN ARRAY['finanzas'] ELSE ARRAY['lider_frente','transformacion'] END)) ORDER BY e.subido_en`, [usuario]),
      reglas: sesion.roles.some((r) => r.rol === 'finanzas' && !r.programa_id && !r.frente_id) ? await tx.q('SELECT * FROM reglas WHERE confirmada_en IS NULL AND creado_por <> $1 ORDER BY numero DESC LIMIT 1', [usuario]) : [],
    };
  });

  // ------------------------------------------- Vistas, preferencias y avisos
  const vista = z.object({ ambito: z.string().max(60), nombre: z.string().trim().min(1).max(80), compartida: z.boolean().default(false), configuracion: z.record(z.string(), z.unknown()) });
  ruta('POST', '/vistas', { cuerpo: vista }, async ({ tx, usuario, cuerpo: b }) => tx.uno(
    `INSERT INTO vistas (usuario_id, ambito, nombre, compartida, configuracion) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (usuario_id, ambito, nombre) DO UPDATE SET configuracion = EXCLUDED.configuracion, compartida = EXCLUDED.compartida, version = vistas.version + 1 RETURNING *, true AS propia`,
    [usuario, b.ambito, b.nombre, b.compartida, JSON.stringify(b.configuracion)]));
  ruta('DELETE', '/vistas/:id', {}, async ({ tx, id }) => { await tx.q('DELETE FROM vistas WHERE id = $1', [id]); });
  ruta('PUT', '/preferencias', { cuerpo: z.object({ clave: z.string().regex(/^[a-z0-9_.-]{1,60}$/), valor: z.unknown() }) }, async ({ tx, usuario, cuerpo: b }) => {
    await tx.q('INSERT INTO preferencias (usuario_id, clave, valor) VALUES ($1, $2, $3) ON CONFLICT (usuario_id, clave) DO UPDATE SET valor = EXCLUDED.valor', [usuario, b.clave, JSON.stringify(b.valor ?? null)]);
  });
  ruta('GET', '/avisos', {}, async ({ tx, usuario }) => tx.q('SELECT * FROM avisos WHERE usuario_id = $1 ORDER BY creado_en DESC LIMIT 100', [usuario]));
  ruta('POST', '/avisos/leer', { cuerpo: z.object({ ids: z.array(z.uuid()).max(200).optional() }) }, async ({ tx, usuario, cuerpo: b }) => { await tx.q('UPDATE avisos SET leido_en = now() WHERE usuario_id = $1 AND leido_en IS NULL AND ($2::uuid[] IS NULL OR id = ANY ($2))', [usuario, b.ids ?? null]); });
}
