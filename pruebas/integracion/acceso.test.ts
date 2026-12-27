import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { codigoTotp, pasoTotp } from '../../src/server/seguridad';
import { activarMfa, crearEntorno, crearEscenario, crearIdea, ficha, invitar, primerAdministrador, subir, type Entorno, type Escenario } from './ayuda';
import { asegurarEntornoDePruebas } from './entorno';

describe('Instalación limpia', () => {
  let e: Entorno; beforeAll(async () => { e = await crearEntorno({ correo: true }); }); afterAll(async () => { await e?.cerrar(); });
  it('arranca vacía y no concede nada al primer visitante', async () => {
    for (const t of (await e.sql(`SELECT tablename AS t FROM pg_tables WHERE schemaname = 'app'`))) expect((await e.sql(`SELECT count(*)::int AS n FROM app.${t.t}`))[0].n, t.t).toBe(0);
    for (const u of ['/yo', '/cartera', '/usuarios', '/configuracion', '/exportar/iniciativas']) expect((await e.anonimo('GET', u)).estado).toBe(401);
    expect((await e.anonimo('POST', '/usuarios', { correo: 'x@y.es', nombre: 'X', asignaciones: [{ rol: 'administrador' }] })).estado).toBe(401); expect((await e.anonimo('POST', '/acceso/registro', {})).estado).toBe(401);
    expect((await e.anonimo('POST', '/acceso/entrar', { correo: 'admin@lacasa.prueba', clave: 'admin' })).estado).toBe(401); expect((await e.app.inject('/salud')).json()).toEqual({ estado: 'activa' }); expect((await e.app.inject('/salud/dependencias')).json()).toEqual({ estado: 'correcta' });
  });
  it('invitación de un solo uso, segundo factor obligatorio, configuración, equipo y persistencia tras reiniciar', async () => {
    const admin = await primerAdministrador(e); expect(admin.secreto).toBeTruthy(); expect((await admin.ok('GET', '/configuracion')).pasos.every((p: { completo: boolean }) => !p.completo)).toBe(true);
    expect((await admin.pedir('POST', `/usuarios/${admin.id}/asignaciones`, { rol: 'finanzas' })).estado).toBe(403);
    await admin.ok('PUT', '/organizacion', { nombre: 'Prueba', ejercicio: 2024, fecha_inicio: '2024-01-01', dia_cierre: 5 }); const p = (await admin.ok('POST', '/programas', { codigo: 'P', nombre: 'P' })).id; await admin.ok('POST', '/frentes', { programa_id: p, nombres: ['F'] }); const f = (await admin.ok('GET', '/yo')).frentes[0].id;
    expect((await admin.ok('GET', '/configuracion')).flujos[0].falta).toContain('Líder de frente');
    const t = await invitar(e, admin, 'transforma', [{ rol: 'transformacion' }]); expect(e.correos.at(-1)!.para).toBe('transforma@lacasa.prueba'); const token = e.correos.at(-1)!.texto.match(/#(\S+)/)![1];
    expect((await e.anonimo('POST', '/acceso/invitacion/aceptar', { token, clave: 'Otra-Clave-Larga-99' })).estado).toBe(410);
    // Sin aprobadores se pueden registrar ideas, pero no solicitar etapas.
    const i = await t.ok('POST', '/iniciativas', { titulo: 'Primera idea', frente_id: f }); expect(i.codigo).toBe('LAC-0001'); const antes = await t.ok('GET', '/cartera'); expect(antes.kpi.planAnual).toBeNull(); expect(antes.filas).toHaveLength(1);
    await e.reiniciar(); const otra = await invitar(e, admin, 'lectura', [{ rol: 'consulta' }]); expect((await otra.ok('GET', '/cartera')).filas[0].codigo).toBe('LAC-0001');
    // Administración no recibe acceso a la cartera.
    expect((await admin.ok('GET', '/cartera')).filas).toEqual([]);
  });
  it('recuperación, bloqueo por intentos, segundo factor sin repetición y caducidad', async () => {
    const [u] = await e.sql(`SELECT id FROM app.usuarios WHERE correo = 'transforma@lacasa.prueba'`); const r1 = await e.anonimo('POST', '/acceso/recuperar', { correo: 'transforma@lacasa.prueba' }); const r2 = await e.anonimo('POST', '/acceso/recuperar', { correo: 'nadie@lacasa.prueba' }); expect(r1.texto).toBe(r2.texto);
    await expect.poll(() => e.correos.at(-1)!.asunto).toContain('Recupera'); const token = e.correos.at(-1)!.texto.match(/#(\S+)/)![1]!; await e.sql(`UPDATE app.invitaciones SET caduca_en = now() - interval '1 second' WHERE usuario_id = $1 AND usada_en IS NULL`, [u.id]); expect((await e.anonimo('POST', '/acceso/invitacion/comprobar', { token })).estado).toBe(410);
    for (let n = 0; n < 5; n++) expect((await e.anonimo('POST', '/acceso/entrar', { correo: 'transforma@lacasa.prueba', clave: 'mala' })).estado).toBe(401); expect((await e.anonimo('POST', '/acceso/entrar', { correo: 'transforma@lacasa.prueba', clave: 'Trufa-Nogal-Lluvia-83' })).estado).toBe(429);
  });
});

describe('Permisos por ámbito', () => {
  let x: Escenario; let i: { id: string; codigo: string }; beforeAll(async () => { x = await crearEscenario(); i = await crearIdea(x, { titulo: 'Solo del frente uno' }); }); afterAll(async () => { await x?.e.cerrar(); });
  it('cada persona ve y edita solo su ámbito, también en exportaciones, adjuntos y peticiones directas', async () => {
    const ev = (await subir(x.responsable, i.id, { tipo: 'caso' })).datos.id; const { url } = await x.lider.ok('GET', `/evidencias/${ev}/enlace`); const ruta = url.replace('/api', '');
    const baja = await x.lider.pedir('GET', ruta); expect(baja.estado).toBe(200); expect(baja.texto).toBe('Evidencia de prueba'); expect(baja.cabeceras['content-disposition']).toContain('attachment');
    for (const p of [x.lider2, x.consulta]) {
      expect((await p.ok('GET', '/cartera')).filas).toEqual([]); expect((await p.pedir('GET', `/iniciativas/por-codigo/${i.codigo}`)).estado).toBe(404); expect((await p.pedir('GET', `/evidencias/${ev}/enlace`)).estado).toBe(404); expect((await p.pedir('GET', ruta)).estado).toBe(403);
      expect((await p.pedir('GET', '/exportar/iniciativas')).texto).not.toContain(i.codigo); expect((await p.pedir('GET', `/exportar/impactos?codigo=${i.codigo}`)).texto.trim().split('\n')).toHaveLength(1); expect((await p.ok('GET', `/iniciativas/${i.id}/historial`))).toEqual([]);
      expect((await p.pedir('PATCH', `/iniciativas/${i.id}`, { version: 1, cambios: { titulo: 'Intrusión' } })).estado).toBe(404); expect((await p.pedir('POST', `/iniciativas/${i.id}/comentarios`, { texto: 'Hola' })).estado).toBe(404); expect((await subir(p, i.id, { tipo: 'caso' })).estado).toBe(404); expect((await p.pedir('POST', '/iniciativas', { titulo: 'Fuera de ámbito', frente_id: x.frente })).estado).toBe(403);
    }
    expect((await x.direccion.ok('GET', '/cartera')).filas).toHaveLength(1); expect((await x.direccion.pedir('PATCH', `/iniciativas/${i.id}`, { version: 1, cambios: { titulo: 'Solo consulta' } })).estado).toBe(403);
    for (const p of [x.transformacion, x.finanzas, x.lider]) { expect((await p.pedir('POST', '/programas', { codigo: 'Z', nombre: 'Z' })).estado).toBe(403); expect((await p.pedir('POST', `/usuarios/${p.id}/asignaciones`, { rol: 'administrador' })).estado).toBe(403); expect((await p.pedir('GET', '/usuarios')).estado).toBe(403); }
  });
  it('la base aplica los permisos aunque falle la capa de aplicación y no deja reescribir el historial', async () => {
    const t = (p: string, q: string, v: unknown[] = []) => x.e.s.bd.tx('lacasa_app', p, (tx) => tx.q(q, v)); expect(await t(x.lider2.id, 'SELECT * FROM iniciativas')).toEqual([]);
    await expect(t(x.lider.id, 'UPDATE iniciativas SET etapa = 5 WHERE id = $1', [i.id])).rejects.toThrow(/permission denied/); await expect(t(x.lider.id, 'SELECT * FROM credenciales')).rejects.toThrow(/permission denied/); await expect(t(x.finanzas.id, 'DELETE FROM auditoria')).rejects.toThrow(/permission denied/); await expect(t(x.finanzas.id, `UPDATE valores_impacto SET estado = 'validado'`)).rejects.toThrow(/permission denied/);
    await expect(x.e.sql('DELETE FROM app.auditoria')).rejects.toThrow(/no se puede modificar/); await expect(x.e.sql(`UPDATE app.auditoria SET motivo = 'x'`)).rejects.toThrow(/no se puede modificar/); expect((await x.e.sql(`SELECT count(*)::int AS n FROM pg_tables t JOIN pg_class c ON c.relname = t.tablename AND c.relnamespace = 'app'::regnamespace WHERE t.schemaname = 'app' AND NOT c.relrowsecurity`))[0].n).toBe(0);
  });
  it('dos sesiones comparten cambios, detectan la edición simultánea y los reintentos no duplican', async () => {
    const f = await ficha(x.lider, i.codigo); await x.lider.ok('PATCH', `/iniciativas/${i.id}`, { version: f.iniciativa.version, cambios: { titulo: 'Título del líder' } }); expect((await ficha(x.transformacion, i.codigo)).iniciativa.titulo).toBe('Título del líder');
    const r = await x.transformacion.pedir('PATCH', `/iniciativas/${i.id}`, { version: f.iniciativa.version, cambios: { titulo: 'Título de Transformación' } }); expect(r.estado).toBe(409); expect(r.datos.datos.actual.titulo).toBe('Título del líder');
    const h = (await x.lider.ok('GET', `/iniciativas/${i.id}/historial`)).find((l: { entidad: string; accion: string }) => l.entidad === 'iniciativas' && l.accion === 'cambio'); expect(h).toMatchObject({ usuario_id: x.lider.id, anterior: { titulo: 'Solo del frente uno' }, nuevo: { titulo: 'Título del líder' } });
    const n = async () => (await x.lider.ok('GET', '/cartera')).filas.length; const antes = await n(); const c = { 'idempotency-key': 'reintento-1' }; const a = await x.lider.pedir('POST', '/iniciativas', { titulo: 'Una sola vez', frente_id: x.frente }, c); const b = await x.lider.pedir('POST', '/iniciativas', { titulo: 'Una sola vez', frente_id: x.frente }, c); expect(b.datos).toEqual(a.datos); expect(await n()).toBe(antes + 1);
  });
  it('rechaza peticiones de otros sitios, archivos disfrazados y enlaces caducados', async () => {
    expect((await x.lider.pedir('POST', '/iniciativas', { titulo: 'Otro sitio', frente_id: x.frente }, { origin: 'https://malo.prueba' })).estado).toBe(403); expect((await x.lider.pedir('POST', '/iniciativas', { titulo: 'Sin cabecera', frente_id: x.frente }, { 'x-lacasa': '' })).estado).toBe(403);
    expect((await subir(x.responsable, i.id, { tipo: 'caso' }, 'informe.pdf', '<script>')).estado).toBe(422); expect((await subir(x.responsable, i.id, { tipo: 'caso' }, 'programa.exe', 'MZ')).estado).toBe(422); expect((await subir(x.responsable, i.id, { tipo: 'caso' }, 'grande.txt', 'a'.repeat(15 * 1024 * 1024 + 1))).estado).toBe(413);
    const e = (await ficha(x.lider, i.codigo)).evidencias[0].id; const { url } = await x.lider.ok('GET', `/evidencias/${e}/enlace`); expect((await x.lider.pedir('GET', url.replace('/api', '').replace(/caduca=\d+/, `caduca=${Math.floor(Date.now() / 1000) + 9999}`))).estado).toBe(403); expect((await x.transformacion.pedir('GET', url.replace('/api', ''))).estado).toBe(403);
  });
  it('una baja corta el acceso, conserva la autoría y permite reasignar; siempre queda un administrador', async () => {
    expect((await x.admin.pedir('POST', `/usuarios/${x.admin.id}/desactivar`, { motivo: 'Último administrador' })).estado).toBe(422); const propia = (await x.admin.ok('GET', '/usuarios')).usuarios.find((u: { id: string }) => u.id === x.admin.id).asignaciones[0].id; expect((await x.admin.pedir('DELETE', `/asignaciones/${propia}`)).datos.error).toContain('al menos una persona administradora'); expect((await x.admin.pedir('GET', '/yo')).estado).toBe(200);
    const r = await x.admin.ok('POST', `/usuarios/${x.responsable.id}/desactivar`, { motivo: 'Baja en la empresa' }); expect(r.por_reasignar.length).toBeGreaterThan(0); expect((await x.responsable.pedir('GET', '/yo')).estado).toBe(401); expect((await x.e.anonimo('POST', '/acceso/entrar', { correo: x.responsable.correo, clave: x.responsable.clave })).estado).toBe(401);
    await x.admin.ok('POST', `/usuarios/${x.responsable.id}/reasignar`, { a: x.lider.id, motivo: 'Asume el líder' }); const f = await ficha(x.lider, i.codigo); expect(f.iniciativa.responsable_id).toBe(x.lider.id); expect(f.iniciativa.creado_por).toBe(x.responsable.id); expect(await x.admin.ok('GET', `/usuarios/${x.responsable.id}/trabajo`)).toEqual([]);
  });
  it('una suplencia vigente delega el rol y su revocación lo retira', async () => {
    expect((await x.consulta.pedir('POST', '/suplencias', { titular_id: x.lider.id, suplente_id: x.consulta.id, desde: '2020-01-01', hasta: '2099-01-01', motivo: 'Me nombro yo' })).estado).toBe(403);
    const { id } = await x.lider.ok('POST', '/suplencias', { titular_id: x.lider.id, suplente_id: x.consulta.id, desde: '2020-01-01', hasta: '2099-01-01', motivo: 'Vacaciones' }); expect((await x.consulta.ok('GET', '/cartera')).filas.length).toBeGreaterThan(0); await x.lider.ok('POST', `/suplencias/${id}/revocar`); expect((await x.consulta.ok('GET', '/cartera')).filas).toEqual([]);
  });
  it('abierta a internet, el segundo factor es obligatorio también para los perfiles que no lo tenían', async () => {
    const yo = () => x.consulta.pedir('GET', '/yo'); expect((await yo()).estado).toBe(200); x.e.s.config.SEGUNDO_FACTOR = 'todos';
    try {
      const r = await yo(); expect(r.estado).toBe(403); expect(r.texto).toContain('segundo_factor'); expect(await x.consulta.ok('GET', '/acceso/estado')).toMatchObject({ paso: 'configurar_segundo_factor' });
      expect(await x.consulta.ok('POST', '/acceso/entrar', { correo: x.consulta.correo, clave: x.consulta.clave })).toMatchObject({ paso: 'configurar_segundo_factor' }); await activarMfa(x.consulta); expect((await yo()).estado).toBe(200);
    } finally { x.e.s.config.SEGUNDO_FACTOR = 'perfiles'; }
  });
  it('el segundo factor se exige en cada sesión de Finanzas y un código no sirve dos veces', async () => {
    const f = x.finanzas; await f.ok('POST', '/acceso/salir'); expect((await f.pedir('GET', '/yo')).estado).toBe(401); expect((await f.ok('POST', '/acceso/entrar', { correo: f.correo, clave: f.clave })).paso).toBe('segundo_factor'); expect((await f.pedir('GET', '/cartera')).estado).toBe(403);
    expect((await f.pedir('POST', '/acceso/segundo-factor', { codigo: '000000' })).estado).toBe(401); await x.e.sql('UPDATE app.credenciales SET mfa_ultimo_paso = 0 WHERE usuario_id = $1', [f.id]); const codigo = codigoTotp(f.secreto!, pasoTotp()); await f.ok('POST', '/acceso/segundo-factor', { codigo }); expect((await f.pedir('GET', '/cartera')).estado).toBe(200);
    await f.ok('POST', '/acceso/entrar', { correo: f.correo, clave: f.clave }); expect((await f.pedir('POST', '/acceso/segundo-factor', { codigo })).estado).toBe(401);
  });
});

describe('Salvaguarda', () => {
  it('las pruebas se cancelan si apuntan a producción', () => {
    expect(() => asegurarEntornoDePruebas('postgres://u@bd.empresa.es/lacasa', {})).toThrow(/canceladas/); expect(() => asegurarEntornoDePruebas('postgres://u@127.0.0.1/x', { ENTORNO: 'produccion' })).toThrow(/canceladas/); expect(() => asegurarEntornoDePruebas('postgres://u@127.0.0.1:5432/x', { BD_URL: 'postgres://s@127.0.0.1:5432/lacasa' })).toThrow(/canceladas/); expect(() => asegurarEntornoDePruebas('postgres://u@127.0.0.1/x', {})).not.toThrow();
  });
});
