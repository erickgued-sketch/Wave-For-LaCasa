import { z } from 'zod';
import { ROLES, TIPOS_CATALOGO, type Rol, type TipoBeneficio } from '../../shared/dominio';
import { firmasPara } from '../../shared/etapas';
import { REGLAS_INICIALES } from '../../shared/motor';
import { crearInvitacion, enviarInvitacion } from '../autenticacion';
import { ErrorApp } from '../bd';
import { leerReglas } from '../cartera';
import { actualizar, cts, exigirRol, fechaIso, insertar, motivoTexto, nulo, obligatorio, texto, uuid, type Ruta, type Servicios } from '../contexto';
import { aprobadores, faltaAprobador } from '../etapas';

const rolZ = z.enum(Object.keys(ROLES) as [Rol, ...Rol[]]);
const asignacionZ = z.object({ rol: rolZ, programa_id: nulo(uuid), frente_id: nulo(uuid) });
const correoZ = z.string().trim().toLowerCase().pipe(z.email('Escribe un correo válido.'));

const porcentaje = z.number().min(0).max(200);
const firmaZ = z.array(z.enum(['lider_frente', 'transformacion', 'finanzas', 'direccion'])).min(1).max(4).refine((l) => new Set(l).size === l.length, 'No repitas un rol en la misma etapa.');
const reglasZ = z.object({
  capturaVerde: porcentaje, capturaAmbar: porcentaje, diasSinActualizar: z.number().int().min(1).max(60), cierresL5: z.number().int().min(1).max(12), exige_archivo_real: z.boolean(), exige_conciliacion: z.boolean(),
  firmas: z.object({ '1': firmaZ, '2': firmaZ, '3': firmaZ, '4': firmaZ, '5': firmaZ, plan: firmaZ, situacion: firmaZ, '2nf': firmaZ, '3nf': firmaZ, '5nf': firmaZ }).strict(), requisitosOpcionales: z.array(z.string().max(40)).max(40),
}).strict().refine((r) => r.capturaAmbar < r.capturaVerde, 'El umbral ámbar debe ser menor que el verde.')
  .refine((r) => ['2', '5', 'plan'].every((k) => r.firmas[k as '2'].includes('finanzas')), 'Finanzas debe firmar L2, L5 y los cambios de plan de las iniciativas económicas.');

export function rutasAdministracion(ruta: Ruta, s: Servicios) {
  // ------------------------------------------------- Configuración inicial
  ruta('GET', '/configuracion', {}, async ({ tx, sesion }) => {
    exigirRol(sesion, 'administrador', 'transformacion', 'finanzas');
    const { reglas, confirmadas } = await leerReglas(tx); const org = await tx.uno('SELECT * FROM organizacion');
    const n = (await tx.uno(`SELECT (SELECT count(*)::int FROM programas WHERE activo) AS programas, (SELECT count(*)::int FROM frentes WHERE activo) AS frentes, (SELECT count(*)::int FROM usuarios WHERE estado = 'activo') AS activos,
      (SELECT count(*)::int FROM usuarios WHERE estado = 'invitado') AS invitados, (SELECT count(*)::int FROM objetivos WHERE ambito <> 'iniciativa') AS objetivos, (SELECT last_value FROM secuencia_iniciativa) AS ultimo, (SELECT is_called FROM secuencia_iniciativa) AS usada`))!;
    const catalogos = Object.fromEntries((await tx.q('SELECT tipo, count(*)::int AS n FROM catalogos WHERE activo GROUP BY 1')).map((c) => [c.tipo, c.n]));
    const roles = Object.fromEntries((await tx.q(`SELECT a.rol, count(DISTINCT a.usuario_id)::int AS n FROM asignaciones a JOIN usuarios u ON u.id = a.usuario_id AND u.estado = 'activo' GROUP BY 1`)).map((c) => [c.rol, c.n]));
    const flujos: Array<{ frente_id: string; frente: string; etapa: number; tipo: TipoBeneficio; firmas: string[]; falta: string }> = [];
    for (const f of await tx.q('SELECT * FROM frentes WHERE activo ORDER BY nombre')) for (const etapa of [1, 2, 3, 4, 5]) {
      const firmas = firmasPara('etapa', etapa, 'recurrente', reglas, etapa - 1);
      const falta = faltaAprobador(await aprobadores(tx, { programa_id: f.programa_id, frente_id: f.id, responsable_id: null }, firmas, null));
      if (falta) flujos.push({ frente_id: f.id, frente: f.nombre, etapa, tipo: 'recurrente', firmas, falta });
    }
    const iniciativas = n.usada ? n.ultimo : 0;
    return {
      organizacion: org ?? null, catalogos, roles, invitados: n.invitados, reglas, reglas_confirmadas: confirmadas, flujos, correo: s.correo.disponible,
      pasos: [
        { clave: 'organizacion', completo: Boolean(org), falta: org ? null : 'Indica nombre, ejercicio, fecha de inicio y día de cierre.' },
        { clave: 'estructura', completo: n.programas > 0 && n.frentes > 0, falta: !n.programas ? 'Crea el primer programa.' : !n.frentes ? 'Crea al menos un frente.' : null },
        { clave: 'equipo', completo: n.frentes > 0 && !flujos.length, falta: !n.frentes ? 'Primero crea los frentes.' : flujos.length ? 'Faltan aprobadores en algún frente.' : null },
        { clave: 'objetivos', completo: n.objetivos > 0 && Boolean(confirmadas), falta: !n.objetivos ? 'Asigna el objetivo anual de Grupo, programa o frente.' : !confirmadas ? 'Finanzas debe confirmar las reglas de cálculo y cierre.' : null },
        { clave: 'cartera', completo: iniciativas > 0, falta: iniciativas > 0 ? null : 'Crea la primera iniciativa o importa la cartera.' },
      ],
    };
  });
  const org = z.object({ nombre: obligatorio(120), ejercicio: z.number().int().min(2000).max(2100), fecha_inicio: fechaIso, dia_cierre: z.number().int().min(1).max(28), version: z.number().int().optional() }).strict();
  ruta('PUT', '/organizacion', { cuerpo: org }, async ({ tx, cuerpo: b, sesion }) => {
    exigirRol(sesion, 'administrador'); const { version, ...x } = b; const hay = await tx.uno('SELECT version FROM organizacion');
    if (!hay) { await tx.q('INSERT INTO organizacion (nombre, ejercicio, fecha_inicio, dia_cierre) VALUES ($1, $2, $3, $4)', [x.nombre, x.ejercicio, x.fecha_inicio, x.dia_cierre]); return; }
    if (hay.version !== version) throw new ErrorApp(409, 'Otra persona cambió la configuración. Recarga la página.', undefined, 'conflicto');
    await tx.q('UPDATE organizacion SET nombre = $1, ejercicio = $2, fecha_inicio = $3, dia_cierre = $4, version = version + 1', [x.nombre, x.ejercicio, x.fecha_inicio, x.dia_cierre]);
  });

  // ------------------------------------------------- Estructura y catálogos
  ruta('POST', '/programas', { cuerpo: z.object({ codigo: obligatorio(20), nombre: obligatorio(120) }).strict() }, async ({ tx, cuerpo: b }) => ({ id: await insertar(tx, 'programas', b) }));
  ruta('PATCH', '/programas/:id', { cuerpo: z.object({ version: z.number().int(), cambios: z.object({ codigo: obligatorio(20), nombre: obligatorio(120), activo: z.boolean() }).partial().strict() }) }, async ({ tx, id, cuerpo: b }) => { await actualizar(tx, 'programas', id, b.version, b.cambios); });
  ruta('POST', '/frentes', { cuerpo: z.object({ programa_id: uuid, nombres: z.array(obligatorio(120)).min(1).max(30) }).strict() }, async ({ tx, cuerpo: b }) => { for (const nombre of b.nombres) await insertar(tx, 'frentes', { programa_id: b.programa_id, nombre }); return { creados: b.nombres.length }; });
  ruta('PATCH', '/frentes/:id', { cuerpo: z.object({ version: z.number().int(), cambios: z.object({ programa_id: uuid, nombre: obligatorio(120), activo: z.boolean() }).partial().strict() }) }, async ({ tx, id, cuerpo: b }) => { await actualizar(tx, 'frentes', id, b.version, b.cambios); });
  const tipoCat = z.enum(Object.keys(TIPOS_CATALOGO) as [string, ...string[]]);
  ruta('POST', '/catalogos', { cuerpo: z.object({ tipo: tipoCat, elementos: z.array(z.object({ codigo: obligatorio(40), nombre: obligatorio(120) })).min(1).max(1000) }).strict() }, async ({ tx, cuerpo: b, sesion }) => {
    exigirRol(sesion, 'administrador'); const ya = new Set((await tx.q('SELECT upper(codigo) AS c FROM catalogos WHERE tipo = $1', [b.tipo])).map((x) => x.c as string)); let creados = 0; let repetidos = 0;
    for (const e of b.elementos) { if (ya.has(e.codigo.toUpperCase())) { repetidos++; continue; } ya.add(e.codigo.toUpperCase()); await insertar(tx, 'catalogos', { tipo: b.tipo, ...e }); creados++; }
    return { creados, repetidos };
  });
  ruta('PATCH', '/catalogos/:id', { cuerpo: z.object({ version: z.number().int(), cambios: z.object({ codigo: obligatorio(40), nombre: obligatorio(120), activo: z.boolean() }).partial().strict() }) }, async ({ tx, id, cuerpo: b }) => { await actualizar(tx, 'catalogos', id, b.version, b.cambios); });

  // ------------------------------------------------------- Equipo y accesos
  ruta('GET', '/usuarios', {}, async ({ tx, sesion }) => {
    exigirRol(sesion, 'administrador');
    return {
      correo: s.correo.disponible,
      usuarios: await tx.q(`SELECT u.*, a.mfa, a.ultimo_acceso, a.sesiones, a.invitacion_caduca, coalesce((SELECT json_agg(json_build_object('id', x.id, 'rol', x.rol, 'programa_id', x.programa_id, 'frente_id', x.frente_id) ORDER BY x.rol) FROM asignaciones x WHERE x.usuario_id = u.id), '[]') AS asignaciones,
        CASE WHEN u.estado = 'desactivado' THEN (SELECT count(*)::int FROM trabajo_de(u.id)) ELSE 0 END AS por_reasignar FROM usuarios u LEFT JOIN estado_accesos() a ON a.usuario_id = u.id ORDER BY (u.estado = 'desactivado'), u.nombre`),
      suplencias: await tx.q('SELECT *, revocada_en IS NULL AND hoy() BETWEEN desde AND hasta AS vigente FROM suplencias ORDER BY desde DESC'),
    };
  });
  ruta('POST', '/usuarios', { cuerpo: z.object({ correo: correoZ, nombre: obligatorio(120), cargo: nulo(texto(120)), asignaciones: z.array(asignacionZ).max(20) }).strict() }, async ({ tx, cuerpo: b, sesion }) => {
    exigirRol(sesion, 'administrador'); const { asignaciones, ...u } = b;
    const id = await insertar(tx, 'usuarios', u);
    for (const a of asignaciones) await insertar(tx, 'asignaciones', { usuario_id: id, ...a });
    return { id };
  });
  ruta('PATCH', '/usuarios/:id', { cuerpo: z.object({ version: z.number().int(), cambios: z.object({ correo: correoZ, nombre: obligatorio(120), cargo: nulo(texto(120)) }).partial().strict() }) }, async ({ tx, id, cuerpo: b }) => { await actualizar(tx, 'usuarios', id, b.version, b.cambios); });
  ruta('POST', '/usuarios/:id/invitacion', { reservada: true }, async ({ tx, id, usuario, sesion }) => {
    exigirRol(sesion, 'administrador');
    const u = await tx.uno('SELECT * FROM usuarios WHERE id = $1', [id]); if (!u || u.estado === 'desactivado') throw new ErrorApp(422, 'La cuenta no está disponible.');
    if (id === usuario) throw new ErrorApp(422, 'Para cambiar tu contraseña usa tu perfil.');
    const tipo = u.estado === 'invitado' ? 'alta' : 'recuperacion'; const { enlace, caduca } = await crearInvitacion(s, id, tipo, usuario);
    if (tipo === 'recuperacion') for (const p of await tx.q(`SELECT DISTINCT a.usuario_id FROM asignaciones a JOIN usuarios x ON x.id = a.usuario_id AND x.estado = 'activo' WHERE a.rol IN ('administrador','finanzas') AND a.usuario_id <> $1`, [usuario]))
      await tx.q('SELECT avisar($1, $2, $3, $4, $5, $6)', [p.usuario_id, 'seguridad', `Recuperación de acceso solicitada: ${u.nombre}`, 'La ha iniciado una persona administradora.', '/administracion/equipo', `recuperacion-${id}-${Date.now()}`]);
    let enviada = false; try { enviada = await enviarInvitacion(s, u.correo, u.nombre, tipo, enlace); } catch { /* se ofrece el enlace para entregarlo en persona */ }
    return { enviada, caduca, enlace: enviada ? null : enlace };
  });
  ruta('POST', '/usuarios/:id/desactivar', { cuerpo: z.object({ motivo: motivoTexto }) }, async ({ tx, id, sesion }) => {
    exigirRol(sesion, 'administrador'); if (id === sesion.usuarioId) throw new ErrorApp(422, 'Tu propia cuenta debe desactivarla otra persona administradora.');
    const f = await tx.q(`UPDATE usuarios SET estado = 'desactivado', desactivado_en = now(), version = version + 1 WHERE id = $1 AND estado <> 'desactivado' RETURNING id`, [id]);
    if (!f.length) throw new ErrorApp(404, 'La cuenta no existe o ya está desactivada.');
    return { por_reasignar: await tx.q('SELECT * FROM trabajo_de($1)', [id]) };
  });
  ruta('POST', '/usuarios/:id/reactivar', { cuerpo: z.object({ motivo: motivoTexto }) }, async ({ tx, id, sesion }) => { exigirRol(sesion, 'administrador'); await tx.q(`UPDATE usuarios SET estado = 'invitado', desactivado_en = NULL, version = version + 1 WHERE id = $1 AND estado = 'desactivado'`, [id]); });
  ruta('POST', '/usuarios/:id/revocar-sesiones', {}, async ({ tx, id }) => ({ revocadas: (await tx.uno('SELECT revocar_accesos($1) AS n', [id]))!.n }));
  ruta('POST', '/usuarios/:id/reiniciar-segundo-factor', { cuerpo: z.object({ motivo: motivoTexto }) }, async ({ tx, id }) => { await tx.q('SELECT reiniciar_segundo_factor($1)', [id]); });
  ruta('GET', '/usuarios/:id/trabajo', {}, async ({ tx, id }) => tx.q('SELECT * FROM trabajo_de($1)', [id]));
  ruta('POST', '/usuarios/:id/reasignar', { cuerpo: z.object({ a: uuid, motivo: motivoTexto }) }, async ({ tx, id, cuerpo: b }) => ({ reasignados: (await tx.uno('SELECT reasignar_trabajo($1, $2) AS n', [id, b.a]))!.n }));
  ruta('POST', '/usuarios/:id/asignaciones', { cuerpo: asignacionZ }, async ({ tx, id, cuerpo: b, sesion }) => { exigirRol(sesion, 'administrador'); return { id: await insertar(tx, 'asignaciones', { usuario_id: id, ...b }) }; });
  ruta('DELETE', '/asignaciones/:id', {}, async ({ tx, id }) => { if (!(await tx.q('DELETE FROM asignaciones WHERE id = $1 RETURNING id', [id])).length) throw new ErrorApp(403, 'No puedes retirar esta asignación.'); });
  ruta('POST', '/suplencias', { cuerpo: z.object({ titular_id: uuid, suplente_id: uuid, desde: fechaIso, hasta: fechaIso, motivo: motivoTexto }).strict() }, async ({ tx, cuerpo: b }) => {
    if (b.hasta < b.desde) throw new ErrorApp(422, 'La fecha de fin debe ser igual o posterior a la de inicio.');
    if (b.titular_id === b.suplente_id) throw new ErrorApp(422, 'Elige a dos personas distintas.');
    const id = await insertar(tx, 'suplencias', b);
    await tx.q('SELECT avisar($1, $2, $3, $4, $5, $6)', [b.suplente_id, 'suplencia', 'Te han nombrado suplente', b.motivo, '/paneles/mi-trabajo', `suplencia-${id}`]); return { id };
  });
  ruta('POST', '/suplencias/:id/revocar', {}, async ({ tx, id }) => { if (!(await tx.q('UPDATE suplencias SET revocada_en = now() WHERE id = $1 AND revocada_en IS NULL RETURNING id', [id])).length) throw new ErrorApp(403, 'No puedes retirar esta suplencia.'); });
  ruta('GET', '/suplencias', {}, async ({ tx, usuario }) => tx.q('SELECT *, revocada_en IS NULL AND hoy() BETWEEN desde AND hasta AS vigente FROM suplencias WHERE $1 IN (titular_id, suplente_id) ORDER BY desde DESC', [usuario]));

  // -------------------------------------------------- Objetivos y reglas
  ruta('GET', '/objetivos', { consulta: z.object({ ejercicio: z.coerce.number().int() }) }, async ({ tx, consulta }) => tx.q(`SELECT o.*, i.codigo FROM objetivos o LEFT JOIN iniciativas i ON i.id = o.iniciativa_id WHERE o.ejercicio = $1 ORDER BY o.ambito, o.programa_id, o.frente_id, i.codigo, o.version DESC`, [consulta.ejercicio]));
  ruta('POST', '/objetivos', { cuerpo: z.object({ ejercicio: z.number().int(), ambito: z.enum(['grupo', 'programa', 'frente', 'iniciativa']), programa_id: nulo(uuid), frente_id: nulo(uuid), iniciativa_id: nulo(uuid), importe_cts: cts.nullable(), version_base: z.number().int().min(0), vigente_desde: fechaIso, motivo: motivoTexto }).strict() }, async ({ tx, cuerpo: b }) => {
    const { version_base, ...x } = b;
    if (b.ambito === 'frente') { const f = await tx.uno('SELECT programa_id FROM frentes WHERE id = $1', [b.frente_id]); x.programa_id = f?.programa_id; }
    if (b.ambito === 'iniciativa') { x.programa_id = null; x.frente_id = null; }
    return { id: await insertar(tx, 'objetivos', { ...x, version: version_base + 1 }) };
  });
  ruta('GET', '/reglas', {}, async ({ tx }) => ({ historial: await tx.q('SELECT * FROM reglas ORDER BY numero DESC'), vigentes: (await leerReglas(tx)).reglas, iniciales: REGLAS_INICIALES }));
  ruta('POST', '/reglas', { cuerpo: z.object({ contenido: reglasZ, vigente_desde: fechaIso, motivo: motivoTexto }).strict() }, async ({ tx, cuerpo: b, usuario }) => {
    const id = (await tx.uno('INSERT INTO reglas (vigente_desde, contenido, motivo, creado_por) VALUES ($1, $2, $3, $4) RETURNING id', [b.vigente_desde, JSON.stringify(b.contenido), b.motivo, usuario]))!.id;
    for (const p of await tx.q(`SELECT p AS id FROM personas_con_rol('finanzas', NULL, NULL) p`)) if (p.id !== usuario) await tx.q('SELECT avisar($1, $2, $3, $4, $5, $6)', [p.id, 'reglas', 'Reglas de cálculo pendientes de confirmar', b.motivo, '/administracion/reglas', `reglas-${id}`]);
    return { id };
  });
  ruta('POST', '/reglas/:id/confirmar', {}, async ({ tx, id }) => { await tx.q('SELECT confirmar_reglas($1)', [id]); });

  // ------------------------------------------------- Auditoría y supervisión
  ruta('GET', '/auditoria', { consulta: z.object({ antes: z.coerce.number().int().optional(), entidad: z.string().max(40).optional(), usuario: uuid.optional() }) }, async ({ tx, consulta: q }) => ({
    entidades: (await tx.q('SELECT DISTINCT entidad FROM auditoria ORDER BY 1')).map((e) => e.entidad),
    filas: await tx.q(`SELECT a.*, i.codigo FROM auditoria a LEFT JOIN iniciativas i ON i.id = a.iniciativa_id WHERE ($1::bigint IS NULL OR a.id < $1) AND ($2::text IS NULL OR a.entidad = $2) AND ($3::uuid IS NULL OR a.usuario_id = $3) ORDER BY a.id DESC LIMIT 100`, [q.antes ?? null, q.entidad || null, q.usuario ?? null]) }));
  ruta('GET', '/supervision', {}, async ({ tx, sesion }) => {
    exigirRol(sesion, 'administrador');
    const estado = async (f: () => Promise<unknown>) => { const t = Date.now(); try { await f(); return { correcto: true, ms: Date.now() - t }; } catch { return { correcto: false, ms: Date.now() - t }; } };
    return {
      revision: s.config.REVISION, entorno: s.config.ENTORNO, base: await estado(() => tx.q('SELECT 1')), almacen: await estado(() => s.almacen.comprobar()), correo: { correcto: s.correo.disponible },
      ultimas: await tx.q('SELECT DISTINCT ON (tipo) * FROM operaciones ORDER BY tipo, inicio DESC'), operaciones: await tx.q('SELECT * FROM operaciones ORDER BY inicio DESC LIMIT 60'),
    };
  });
}
