import { z } from 'zod';
import { ErrorApp } from '../bd';
import { actualizar, cts, exigirRol, insertar, motivoTexto, nulo, texto, uuid, type Ruta } from '../contexto';

const periodo = z.object({ ejercicio: z.coerce.number().int().min(2000).max(2100), mes: z.coerce.number().int().min(1).max(12) });
export function rutasCierre(ruta: Ruta) {
  ruta('GET', '/cierre', { consulta: periodo }, async ({ tx, consulta: q, sesion }) => {
    exigirRol(sesion, 'finanzas', 'transformacion', 'direccion');
    const lineas = await tx.q(
      `SELECT c.*, l.concepto, l.descripcion, l.sociedad_id, l.centro_coste_id, l.cuenta_id, l.centro_id, l.en_ebitda, i.codigo, i.titulo, i.responsable_id, i.frente_id, v.referencia_origen, v.evidencia_id, v.creado_por, v.motivo, v.version AS version_real, v.resuelto_por, v.resuelto_en, d.referencia_origen AS declarado_referencia, d.evidencia_id AS declarado_evidencia_id, d.creado_por AS declarado_por, d.rectificacion, d.motivo AS declarado_motivo
         FROM lineas_cierre_visibles($1, $2) c JOIN lineas_impacto l ON l.id = c.linea_id JOIN iniciativas i ON i.id = c.iniciativa_id LEFT JOIN valores_impacto v ON v.id = c.valor_id LEFT JOIN valores_impacto d ON d.id = c.declarado_id ORDER BY i.codigo, l.creado_en`, [q.ejercicio, q.mes]);
    const conciliaciones = await tx.q('SELECT * FROM conciliaciones WHERE ejercicio = $1 AND mes = $2', [q.ejercicio, q.mes]); const k = (x: Record<string, unknown>) => [x.sociedad_id, x.centro_coste_id, x.cuenta_id, x.concepto].join('|');
    const grupos = new Map<string, Record<string, any>>();
    for (const l of lineas) { const c = k(l); let g = grupos.get(c); if (!g) { g = { clave: c, sociedad_id: l.sociedad_id, centro_coste_id: l.centro_coste_id, cuenta_id: l.cuenta_id, concepto: l.concepto, plan_cts: null, validado_cts: null, declarado_cts: null, lineas: 0 }; grupos.set(c, g); } g.lineas++; for (const [a, b] of [['plan_cts', 'plan_cts'], ['validado_cts', 'real_cts'], ['declarado_cts', 'declarado_cts']] as const) if (l[b] !== null) g[a] = (g[a] ?? 0) + l[b]; }
    for (const c of conciliaciones) { const g = grupos.get(k(c)); if (g) g.conciliacion = c; }
    return {
      ...q, cerrado: Boolean(await tx.uno(`SELECT 1 FROM periodos WHERE ejercicio = $1 AND mes = $2 AND estado = 'cerrado'`, [q.ejercicio, q.mes])), lineas, grupos: [...grupos.values()].map((g) => ({ ...g, diferencia_cts: g.conciliacion && g.validado_cts !== null ? g.validado_cts - g.conciliacion.importe_fuente_cts : null })),
      pendientes: sesion.roles.some((r) => r.rol === 'finanzas') ? await tx.q('SELECT p.*, i.codigo FROM revisar_cierre($1, $2) p LEFT JOIN iniciativas i ON i.id = p.iniciativa_id', [q.ejercicio, q.mes]) : [],
      versiones: await tx.q('SELECT * FROM cierres WHERE ejercicio = $1 AND mes = $2 ORDER BY version DESC', [q.ejercicio, q.mes]), periodos: await tx.q('SELECT * FROM periodos WHERE ejercicio = $1 ORDER BY mes', [q.ejercicio]),
      puede: { cerrar: (await tx.uno(`SELECT tiene_rol(ARRAY['finanzas'], NULL, NULL) AS p`))!.p },
    };
  });
  ruta('GET', '/cierres/:id', {}, async ({ tx, id }) => {
    const c = await tx.uno('SELECT * FROM cierres WHERE id = $1', [id]); if (!c) throw new ErrorApp(404, 'No se encuentra el cierre.');
    return { ...c, detalle: await tx.q('SELECT d.*, i.codigo, i.titulo, l.concepto, l.descripcion FROM cierres_detalle d JOIN iniciativas i ON i.id = d.iniciativa_id JOIN lineas_impacto l ON l.id = d.linea_id WHERE d.cierre_id = $1 ORDER BY i.codigo', [id]) };
  });
  ruta('POST', '/cierre/conciliaciones', { cuerpo: periodo.extend({ sociedad_id: nulo(uuid), centro_coste_id: nulo(uuid), cuenta_id: nulo(uuid), concepto: z.string().max(40), importe_fuente_cts: cts, referencia: z.string().trim().min(1, 'Indica la referencia de la fuente.').max(300), explicacion: nulo(texto()), id: uuid.optional(), version: z.number().int().optional() }).strict() }, async ({ tx, cuerpo: b, sesion }) => {
    exigirRol(sesion, 'finanzas'); const { id, version, ...x } = b;
    if (id) { await actualizar(tx, 'conciliaciones', id, version ?? 0, { importe_fuente_cts: x.importe_fuente_cts, referencia: x.referencia, explicacion: x.explicacion ?? null }); return { id }; }
    return { id: await insertar(tx, 'conciliaciones', { ...x, creado_por: sesion.usuarioId }) };
  });
  ruta('POST', '/cierre/excepciones', { cuerpo: periodo.extend({ linea_id: uuid, motivo: motivoTexto }).strict() }, async ({ tx, cuerpo: b, sesion }) => {
    exigirRol(sesion, 'finanzas'); const l = await tx.uno('SELECT iniciativa_id FROM lineas_impacto WHERE id = $1', [b.linea_id]); if (!l) throw new ErrorApp(404, 'No se encuentra la línea.');
    return { id: await insertar(tx, 'excepciones_cierre', { ...b, iniciativa_id: l.iniciativa_id, creado_por: sesion.usuarioId }) };
  });
  ruta('POST', '/cierre/cerrar', { cuerpo: periodo.strict() }, async ({ tx, cuerpo: b }) => ({ cierre: (await tx.uno('SELECT cerrar_periodo($1, $2) AS id', [b.ejercicio, b.mes]))!.id }));
}
