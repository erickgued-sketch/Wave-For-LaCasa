import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrar } from '../../src/server/migraciones';
import { leerCsv } from '../../src/shared/csv';
import { cambiar, cerrarMes, crearEscenario, montarSeries, validarReales, type Escenario } from './ayuda';
import { conBase } from './entorno';

let x: Escenario; let a: { id: string; codigo: string }; let b: typeof a; const carpetas: string[] = [];
beforeAll(async () => { x = await crearEscenario(); ({ a, b } = await montarSeries(x)); await validarReales(x); for (let m = 1; m <= 6; m++) await cerrarMes(x, m); });
afterAll(async () => { await x?.e.cerrar(); for (const c of carpetas) await rm(c, { recursive: true, force: true }); });

/** Huella del contenido completo de cada tabla. */
const huellas = async () => { const l: Record<string, string> = {}; for (const { t } of await x.e.sql(`SELECT tablename AS t FROM pg_tables WHERE schemaname = 'app' ORDER BY 1`)) if (!['sesiones', 'version_nueva'].includes(t)) l[t] = (await x.e.sql(`SELECT count(*) || '·' || md5(coalesce(string_agg(md5(t::text), '' ORDER BY md5(t::text)), '')) AS h FROM app."${t}" t`))[0].h; return l; };

describe('Actualización de una instalación con datos', () => {
  it('una versión posterior aplica solo lo nuevo y conserva todos los registros', async () => {
    const carpeta = await mkdtemp(path.join(tmpdir(), 'lacasa-migraciones-')); carpetas.push(carpeta); await cp('migraciones', carpeta, { recursive: true }); const url = conBase(x.e.bd); const antes = await huellas(); const kpi = (await x.direccion.ok('GET', `/cartera?ejercicio=${x.anio}`)).kpi;
    expect(await migrar({ url, carpeta })).toEqual([]); await writeFile(path.join(carpeta, '9000_nueva.sql'), 'CREATE TABLE app.version_nueva (id integer PRIMARY KEY);');
    expect(await migrar({ url, carpeta })).toEqual(['9000_nueva.sql']); expect(await migrar({ url, carpeta })).toEqual([]); expect(await huellas()).toEqual(antes);
    await x.e.reiniciar(); expect((await x.direccion.ok('GET', `/cartera?ejercicio=${x.anio}`)).kpi).toEqual(kpi);
    // Una migración que falla no deja nada a medias, y una ya aplicada no se puede reescribir.
    await writeFile(path.join(carpeta, '9001_erronea.sql'), 'CREATE TABLE app.a_medias (id integer); SELECT 1/0;'); await expect(migrar({ url, carpeta })).rejects.toThrow(/9001_erronea/); expect((await x.e.sql(`SELECT to_regclass('app.a_medias') AS t`))[0].t).toBeNull(); await rm(path.join(carpeta, '9001_erronea.sql'));
    await writeFile(path.join(carpeta, '9000_nueva.sql'), 'SELECT 1;'); await expect(migrar({ url, carpeta })).rejects.toThrow(/cambió después de aplicarse/);
    // Una versión que no conoce esa migración se niega a tocar la base.
    await expect(migrar({ url, carpeta: 'migraciones' })).rejects.toThrow(/no existe en esta versión/);
  });
});
describe('Exportación, avisos de cambios y sesión', () => {
  const filas = async (p: Escenario['admin'], url: string) => { const r = await p.pedir('GET', url); expect(r.estado).toBe(200); const [c, ...l] = leerCsv(r.texto); return l.map((f) => Object.fromEntries(c!.map((k, i) => [k, f[i]!])) as Record<string, string>); };
  it('exporta exactamente el alcance consultado: iniciativa, medida y mes', async () => {
    const base = `ejercicio=${x.anio}`; const todo = await filas(x.finanzas, `/exportar/impactos?${base}`); const soloA = await filas(x.finanzas, `/exportar/impactos?${base}&codigo=${a.codigo}`); expect(new Set(todo.map((f) => f.Identificador))).toEqual(new Set([a.codigo, b.codigo])); expect(new Set(soloA.map((f) => f.Identificador))).toEqual(new Set([a.codigo]));
    const reales = await filas(x.finanzas, `/exportar/impactos?${base}&medida=real`); expect(new Set(reales.map((f) => f.Escenario))).toEqual(new Set(['Real validado'])); expect(reales).toHaveLength(12); const total = reales.reduce((s, f) => s + Number(f['Aportación con signo y reparto']!.replace(/\./g, '').replace(',', '.')), 0); expect(total).toBe(615_000);
    const junio = await filas(x.finanzas, `/exportar/impactos?${base}&medida=real&mes=6`); expect(junio.map((f) => f.Mes)).toEqual(['6', '6']); expect(junio[0]!.Alcance).toMatch(/^Filtrado/); expect(junio[0]).toMatchObject({ Unidad: 'EUR', Ejercicio: String(x.anio), 'Último mes cerrado': 'junio' });
    const libro = await filas(x.direccion, `/exportar/iniciativas?${base}&etapa=4`); expect(libro.map((f) => f.Identificador)).toEqual([a.codigo]); expect(await filas(x.lider2, `/exportar/impactos?${base}`)).toEqual([]);
  });
  it('un texto con fórmula se exporta como texto', async () => { await cambiar(x.responsable, b.codigo, { titulo: '=HYPERLINK("https://ejemplo.invalid";"abrir")' }); const [f] = await filas(x.direccion, `/exportar/iniciativas?ejercicio=${x.anio}&codigo=${b.codigo}`); expect(f!.Título!.startsWith("'=")).toBe(true); await cambiar(x.responsable, b.codigo, { titulo: 'Serie B de prueba' }); });
  it('la marca de cambios avanza con cada guardado de otra persona', async () => { const antes = await x.direccion.ok('GET', '/cambios'); expect(await x.direccion.ok('GET', '/cambios')).toEqual(antes); await cambiar(x.responsable, a.codigo, { problema: 'Problema revisado' }); expect(await x.direccion.ok('GET', '/cambios')).not.toEqual(antes); });
  it('la consulta automática no prolonga una sesión sin actividad', async () => {
    const [s] = await x.e.sql(`UPDATE app.sesiones SET ultima_en = now() - interval '100 minutes' WHERE usuario_id = $1 AND revocada_en IS NULL RETURNING id`, [x.lider2.id]); const ultima = async () => Number((await x.e.sql('SELECT extract(epoch FROM now() - ultima_en)::int AS s FROM app.sesiones WHERE id = $1', [s.id]))[0].s);
    expect((await x.lider2.pedir('GET', '/cambios', undefined, { 'x-lacasa-automatica': '1' })).estado).toBe(200); expect(await ultima()).toBeGreaterThan(5000); await x.lider2.ok('GET', '/yo'); expect(await ultima()).toBeLessThan(60);
    await x.e.sql(`UPDATE app.sesiones SET ultima_en = now() - interval '121 minutes' WHERE id = $1`, [s.id]); expect((await x.lider2.pedir('GET', '/yo')).estado).toBe(401);
  });
});
