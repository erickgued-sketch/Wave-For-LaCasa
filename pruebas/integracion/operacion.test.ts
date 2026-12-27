import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { leerCsv, PLANTILLAS_CSV } from '../../src/shared/csv';
import { ejecutarTareas } from '../../src/server/tareas';
import { avanzar, crearEscenario, crearIdea, ficha, type Escenario } from './ayuda';

let x: Escenario; let hoy: string; beforeAll(async () => { x = await crearEscenario(); hoy = (await x.lider.ok('GET', '/yo')).hoy; }); afterAll(async () => { await x?.e.cerrar(); });
const semanal = (v: object = {}) => ({ version_base: 0, estado: 'verde', logros: 'Avance de prueba', proxima_accion: 'Seguir', ...v });

describe('Reunión semanal', () => {
  it('la actualización cambia la agenda y conserva la semana anterior; la decisión crea una acción que pasa a la reunión siguiente', async () => {
    const i = await crearIdea(x, { titulo: 'Seguimiento semanal' }); await avanzar(x, i.codigo, [[x.lider, 'lider_frente']]);
    expect((await x.lider.pedir('POST', '/reuniones', { frente_id: x.frente, fecha: '2020-01-01', titulo: 'Retroactiva' })).estado).toBe(422);
    const { id } = await x.lider.ok('POST', '/reuniones', { frente_id: x.frente, fecha: hoy, titulo: 'Reunión uno' }); expect((await x.lider.ok('GET', `/reuniones/${id}`)).acta.actualizaciones[0].actual).toBeNull();
    await x.responsable.ok('POST', `/iniciativas/${i.id}/actualizaciones`, semanal()); await x.e.sql('ALTER TABLE app.actualizaciones DISABLE TRIGGER USER'); await x.e.sql(`UPDATE app.actualizaciones SET semana = semana - 7, creado_en = creado_en - interval '7 days'`); await x.e.sql('ALTER TABLE app.actualizaciones ENABLE TRIGGER USER');
    await x.responsable.ok('POST', `/iniciativas/${i.id}/actualizaciones`, semanal({ estado: 'rojo', bloqueo: 'Falta proveedor', decision_solicitada: 'Elegir proveedor', decisor_id: x.direccion.id, fecha_limite: hoy, expuesto_cts: 5_000_00 }));
    let r = await x.lider.ok('GET', `/reuniones/${id}`); expect(r.acta.actualizaciones[0]).toMatchObject({ actual: { estado: 'rojo', bloqueo: 'Falta proveedor' }, anterior: { estado: 'verde' } }); expect(r.acta.decisiones[0]).toMatchObject({ decision: 'Elegir proveedor', decisor: x.direccion.nombre, expuesto_cts: 5_000_00 });
    expect((await x.direccion.ok('GET', '/cartera')).decisiones[0].decision).toBe('Elegir proveedor'); expect((await x.direccion.ok('GET', '/avisos'))[0].enlace).toContain(i.codigo);
    const d = r.acta.decisiones[0]; expect((await x.direccion.pedir('PATCH', `/decisiones/${d.id}`, { version: d.version, cambios: { estado: 'tomada' } })).estado).toBe(422); await x.direccion.ok('PATCH', `/decisiones/${d.id}`, { version: d.version, cambios: { estado: 'tomada', resolucion: 'Proveedor alternativo', reunion_id: id } });
    await x.lider.ok('POST', '/acciones', { iniciativa_id: i.id, reunion_id: id, decision_id: d.id, titulo: 'Firmar con el proveedor', responsable_id: x.responsable.id, fecha: hoy }); await x.lider.ok('PATCH', `/reuniones/${id}`, { version: 1, cambios: { notas: '<b>Texto</b> tal cual' } });
    expect((await x.responsable.pedir('POST', `/reuniones/${id}/cerrar`, { version: 2 })).estado).toBe(403); await x.lider.ok('POST', `/reuniones/${id}/cerrar`, { version: 2 });
    r = await x.lider.ok('GET', `/reuniones/${id}`); expect(r.reunion.estado).toBe('cerrada'); expect(r.acta.acciones[0].titulo).toBe('Firmar con el proveedor'); expect(r.acta.notas).toBe('<b>Texto</b> tal cual'); const acta = JSON.stringify(r.acta);
    const f = await ficha(x.lider, i.codigo); await x.lider.ok('PATCH', `/iniciativas/${i.id}`, { version: f.iniciativa.version, cambios: { titulo: 'Título posterior al acta' } }); expect(JSON.stringify((await x.lider.ok('GET', `/reuniones/${id}`)).acta)).toBe(acta); expect((await x.lider.pedir('PATCH', `/reuniones/${id}`, { version: 3, cambios: { notas: 'Otra' } })).estado).toBe(422);
    const dos = await x.lider.ok('POST', '/reuniones', { frente_id: x.frente, fecha: hoy, titulo: 'Reunión dos' }); const s = await x.lider.ok('GET', `/reuniones/${dos.id}`); expect(s.acta.acciones[0]).toMatchObject({ titulo: 'Firmar con el proveedor', propia: false, reunion_origen: hoy });
    const c = await x.lider.ok('GET', `/cortes/comparar?a=${r.reunion.corte_id}&b=actual`); expect(c.filas.find((y: { codigo: string }) => y.codigo === i.codigo)).toMatchObject({ antes: { titulo: 'Seguimiento semanal' }, despues: { titulo: 'Título posterior al acta' } });
  });
});

describe('Importación y exportación', () => {
  const cab = (t: 'iniciativas' | 'hitos' | 'impactos', claves: string[]) => claves.map((k) => PLANTILLAS_CSV[t].columnas.find((c) => c.clave === k)!.nombre).join(';');
  it('importar dos veces no duplica, un archivo erróneo no altera datos y la vista previa no consume identificadores', async () => {
    const c = `\uFEFF${cab('iniciativas', ['referencia_externa', 'titulo', 'programa', 'frente', 'estimacion', 'responsable'])}\r\nR-1;"Idea; con separador";PRG-T;Frente uno;1.234,56;${x.responsable.correo}\r\nR-2;=SUMA(A1);PRG-T;Frente uno;;\r\n`; const b = { tipo: 'iniciativas', archivo: 'cartera.csv', contenido: c }; const n = async () => (await x.lider.ok('GET', '/cartera')).filas.length; const antes = await n();
    const a = await x.lider.ok('POST', '/importar/analizar', b); expect(a.resumen).toMatchObject({ nuevas: 2, errores: 0 }); expect(await n()).toBe(antes); await x.lider.ok('POST', '/importar/aplicar', b); expect(await n()).toBe(antes + 2);
    const codigos = (await x.lider.ok('GET', '/cartera')).filas.map((f: { codigo: string }) => Number(f.codigo.slice(4))); expect(Math.max(...codigos)).toBe(antes + 2);
    expect((await x.lider.ok('POST', '/importar/aplicar', b)).resumen).toMatchObject({ nuevas: 0, repetidas: 2 }); expect(await n()).toBe(antes + 2);
    const malo = { ...b, contenido: `${c}R-3;Correcta;PRG-T;Frente uno;;\r\nR-4;Mala;PRG-T;No existe;;\r\n` }; const e = await x.lider.pedir('POST', '/importar/aplicar', malo); expect(e.estado).toBe(422); expect(e.datos.datos.filas).toMatchObject([{ fila: 5 }]); expect(await n()).toBe(antes + 2);
    const fuera = await x.lider2.ok('POST', '/importar/analizar', { ...b, contenido: c.replace('R-1', 'Q-1').replace('R-2', 'Q-2') }); expect(fuera.resumen.errores).toBe(2);
    const csv = (await x.lider.pedir('GET', '/exportar/iniciativas')).texto; expect(csv.startsWith('\uFEFF')).toBe(true); const filas = leerCsv(csv); expect(filas).toHaveLength(antes + 3); expect(csv).toContain("'=SUMA(A1)"); expect(filas.some((f) => f[1] === 'Idea; con separador')).toBe(true); expect(leerCsv((await x.lider.pedir('GET', '/exportar/iniciativas?q=separador')).texto)).toHaveLength(2);
    expect((await x.lider.pedir('GET', '/plantillas/impactos')).texto.trim().split('\n')).toHaveLength(1);
  });
  it('los impactos importados entran como borrador y no evitan la aprobación', async () => {
    const i = (await x.lider.ok('GET', '/cartera?q=separador')).filas[0]; const c = `${cab('impactos', ['iniciativa', 'concepto', 'escenario', 'ejercicio', 'mes', 'importe', 'clave_atribucion'])}\n${Array.from({ length: 12 }, (_, m) => `${i.codigo};Ahorro operativo;Plan;${x.anio};${m + 1};100,50;IMPORTADO`).join('\n')}\n`;
    const r = await x.lider.ok('POST', '/importar/aplicar', { tipo: 'impactos', archivo: 'i.csv', contenido: c }); expect(r.resumen.nuevas).toBe(12); const f = await ficha(x.lider, i.codigo, x.anio); expect(f.lineas).toHaveLength(1); expect(f.valores.every((v: { estado: string }) => v.estado === 'borrador')).toBe(true); expect(f.resultado.planAnual).toBeNull(); expect(f.iniciativa.etapa).toBe(0);
    expect((await x.lider.ok('POST', '/importar/aplicar', { tipo: 'impactos', archivo: 'i.csv', contenido: c })).resumen).toMatchObject({ repetidas: 12 }); const real = await x.lider.pedir('POST', '/importar/aplicar', { tipo: 'impactos', archivo: 'i.csv', contenido: c.replaceAll(';Plan;', ';Real;') }); expect(real.estado).toBe(422); expect(real.datos.datos.filas[0].errores[0]).toContain('L3');
    const h = `${cab('hitos', ['iniciativa', 'referencia_externa', 'titulo', 'fecha_inicio', 'fecha_comprometida', 'critico'])}\n${i.codigo};H1;Primer hito;01/02/${x.anio};28/02/${x.anio};Sí\n`; expect((await x.lider.ok('POST', '/importar/aplicar', { tipo: 'hitos', archivo: 'h.csv', contenido: h })).resumen.nuevas).toBe(1); expect((await ficha(x.lider, i.codigo)).hitos[0]).toMatchObject({ critico: true, fecha_inicio: `${x.anio}-02-01` });
  });
});

describe('Vistas, reglas y tareas programadas', () => {
  it('una vista guardada recupera su configuración y solo la comparte quien la crea', async () => {
    const configuracion = { filtros: 'etapa=2', columnas: ['codigo', 'plan'], agrupar: 'frente_id', orden: { columna: 'plan', sentido: 'desc' } }; const v = await x.lider.ok('POST', '/vistas', { ambito: 'libro', nombre: 'Mis L2', compartida: false, configuracion });
    expect((await x.lider.ok('GET', '/yo')).vistas[0]).toMatchObject({ nombre: 'Mis L2', configuracion, propia: true }); expect((await x.direccion.ok('GET', '/yo')).vistas).toEqual([]); await x.lider.ok('POST', '/vistas', { ambito: 'libro', nombre: 'Mis L2', compartida: true, configuracion }); expect((await x.direccion.ok('GET', '/yo')).vistas).toHaveLength(1); await x.direccion.ok('DELETE', `/vistas/${v.id}`); expect((await x.lider.ok('GET', '/yo')).vistas).toHaveLength(1);
  });
  it('las reglas propuestas rigen cuando Finanzas las confirma', async () => {
    const { iniciales } = await x.finanzas.ok('GET', '/reglas'); const contenido = { ...iniciales, capturaVerde: 98, requisitosOpcionales: [] }; const { id } = await x.transformacion.ok('POST', '/reglas', { contenido, vigente_desde: `${x.anio}-01-01`, motivo: 'Umbral más exigente' });
    expect((await x.transformacion.ok('GET', '/yo')).reglas.capturaVerde).toBe(95); expect((await x.transformacion.pedir('POST', `/reglas/${id}/confirmar`)).estado).toBe(403); await x.finanzas.ok('POST', `/reglas/${id}/confirmar`); expect((await x.transformacion.ok('GET', '/yo')).reglas.capturaVerde).toBe(98);
    expect((await x.transformacion.pedir('POST', '/reglas', { contenido: { ...contenido, firmas: { ...contenido.firmas, 2: ['lider_frente'] } }, vigente_desde: hoy, motivo: 'Quitar a Finanzas' })).estado).toBe(422);
  });
  it('una operación fallida avisa una sola vez a cada persona administradora, sin datos de negocio', async () => {
    const log = { info: () => undefined, error: () => undefined }; const ahora = new Date(`${hoy}T12:00:00Z`); await x.e.sql(`INSERT INTO app.operaciones (tipo, estado, fin, detalle) VALUES ('copia_base', 'fallida', now(), 'Copia no verificada')`);
    await ejecutarTareas(x.e.s, log, ahora); await ejecutarTareas(x.e.s, log, ahora); const l = await x.e.sql(`SELECT a.titulo, a.usuario_id FROM app.avisos a WHERE a.tipo = 'supervision'`); expect(l).toHaveLength(1); expect(l[0].titulo).toBe('Ha fallado: Copia de la base de datos');
    await x.e.sql(`DELETE FROM app.operaciones`);
  });
  it('el corte semanal se registra una vez, alimenta la evolución y no se puede reescribir', async () => {
    const errores: unknown[] = []; const log = { info: () => undefined, error: (o: unknown) => { errores.push(o); } }; const ahora = new Date(`${hoy}T12:00:00Z`); await ejecutarTareas(x.e.s, log, ahora); await ejecutarTareas(x.e.s, log, ahora); expect(errores).toEqual([]);
    expect((await x.e.sql(`SELECT count(*)::int AS n FROM app.cortes WHERE tipo = 'semanal'`))[0].n).toBe(1); expect((await x.transformacion.ok('GET', '/oficina')).evolucion.length).toBeGreaterThan(0); await expect(x.e.sql('UPDATE app.cortes_detalle SET etapa = 5')).rejects.toThrow(/no se puede modificar/);
    expect((await x.admin.ok('GET', '/supervision')).ultimas.map((o: { tipo: string; estado: string }) => [o.tipo, o.estado])).toEqual([['corte_semanal', 'correcta'], ['limpieza', 'correcta'], ['recordatorios', 'correcta'], ['vigilancia_copias', 'correcta']]);
  });
});
