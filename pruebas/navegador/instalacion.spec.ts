import { dialogo, estado, expect, test, totp } from './base';

test('una instalación limpia exige acceso autorizado y permite configurar, invitar, crear e importar', async ({ browser, vigilar }) => {
  test.setTimeout(90_000); const e = estado(); const url = e.urls.vacia;
  const abrir = async () => { const c = await browser.newContext({ baseURL: url, locale: 'es-ES', timezoneId: 'Europe/Madrid', viewport: { width: 1440, height: 900 } }); const p = await c.newPage(); vigilar(p); return p; };
  const clave = 'una frase larga de prueba 2026';
  const aceptar = async (enlace: string) => { const p = await abrir(); await p.goto(enlace); await p.getByLabel('Contraseña', { exact: true }).fill(clave); await p.getByLabel('Repite la contraseña').fill(clave); await p.getByRole('button', { name: 'Crear cuenta y entrar' }).click(); return p; };

  await test.step('sin invitación no hay acceso ni registro', async () => {
    const p = await abrir(); await p.goto('/'); await expect(p.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible(); await expect(p.getByText(/registr|crear cuenta/i)).toHaveCount(0);
    for (const r of ['/api/yo', '/api/cartera', '/api/usuarios', '/api/exportar/iniciativas', '/api/evidencias/00000000-0000-0000-0000-000000000000']) expect((await p.request.get(r)).status(), r).toBe(401);
    await p.getByLabel('Correo').fill('operador@lacasa.prueba'); await p.getByLabel('Contraseña').fill('cualquiera de prueba'); await p.getByRole('button', { name: 'Entrar' }).click(); await expect(p.getByRole('alert')).toBeVisible(); await p.context().close();
  });
  const admin = await aceptar(e.invitacion);
  await test.step('la primera persona administradora activa el segundo factor', async () => {
    await expect(admin.getByRole('heading', { name: 'Activa la verificación en dos pasos' })).toBeVisible(); const secreto = (await admin.locator('code.secreto').innerText()).replace(/\s/g, ''); await admin.getByLabel('Código de seis cifras').fill(totp(secreto)); await admin.getByRole('button', { name: 'Activar' }).click();
    await expect(admin.locator('.codigos li')).toHaveCount(10); await admin.getByRole('button', { name: 'Los he guardado' }).click(); await expect(admin.getByRole('heading', { name: /Quedan 5 pasos|Hola/ }).first()).toBeVisible();
  });
  await test.step('la cartera abre vacía y la puesta en marcha indica lo que falta', async () => {
    await admin.goto('/administracion/puesta-en-marcha'); await expect(admin.getByText('0 de 5 pasos completados')).toBeVisible(); await admin.getByRole('button', { name: 'Configurar' }).click();
    await admin.getByLabel('Nombre de la organización').fill('Organización de ensayo'); await admin.getByRole('button', { name: 'Guardar y continuar' }).click(); await expect(admin.getByText('Organización guardada')).toBeVisible();
    await admin.goto('/administracion/estructura'); await expect(admin.getByText('Todavía no hay programas')).toBeVisible(); await admin.getByRole('button', { name: 'Crear primer programa' }).click(); await dialogo(admin).getByLabel('Código').fill('ENS'); await dialogo(admin).getByLabel('Nombre').fill('Programa de ensayo'); await dialogo(admin).getByRole('button', { name: 'Crear programa' }).click();
    await admin.getByRole('button', { name: 'Añadir frentes' }).click(); await dialogo(admin).getByRole('checkbox').first().check(); await dialogo(admin).getByLabel('Otros frentes').fill('Frente de ensayo'); await dialogo(admin).getByRole('button', { name: 'Añadir frentes' }).click(); await expect(admin.getByText('2 frentes creados')).toBeVisible();
  });
  const invitar = async (nombre: string, correo: string, perfil: string) => {
    await admin.goto('/administracion/equipo'); await admin.getByRole('button', { name: 'Invitar', exact: true }).click(); await dialogo(admin).getByLabel('Nombre').fill(nombre); await dialogo(admin).getByLabel('Correo').fill(correo); await dialogo(admin).getByLabel('Perfil 1').selectOption({ label: perfil }); await dialogo(admin).getByRole('button', { name: 'Crear cuenta e invitar' }).click();
    const enlace = await admin.getByLabel('Enlace de invitación').inputValue(); await dialogo(admin).getByRole('button', { name: 'Cerrar', exact: true }).last().click(); return enlace;
  };
  const enlace = await invitar('Oficina de ensayo', 'oficina@lacasa.prueba', 'Transformación'); const pmo = await aceptar(enlace);
  await test.step('Transformación ve una cartera vacía y crea la primera iniciativa', async () => {
    await expect(pmo.getByRole('navigation', { name: 'Principal' })).toBeVisible(); await pmo.goto('/libro/iniciativas'); await expect(pmo.getByText('Todavía no hay iniciativas').first()).toBeVisible(); expect((await (await pmo.request.get('/api/cartera')).json()).filas).toEqual([]);
    await pmo.getByRole('banner').getByRole('button', { name: 'Crear', exact: true }).click(); await pmo.locator('.menu').getByRole('button', { name: 'Nueva iniciativa' }).click(); await dialogo(pmo).getByLabel('Título').fill('Primera idea de ensayo'); await dialogo(pmo).getByLabel('Frente contable principal').selectOption({ index: 1 }); await dialogo(pmo).getByRole('button', { name: 'Crear iniciativa' }).click(); await expect(pmo.getByText('LAC-0001 creada')).toBeVisible();
  });
  await test.step('importa una cartera, rechaza la repetición y un archivo con errores no cambia nada', async () => {
    const csv = (filas: string[]) => ({ name: 'cartera.csv', mimeType: 'text/csv', buffer: Buffer.from(`Referencia;Título;Programa;Frente\n${filas.join('\n')}\n`) }); const buenas = csv(['R-1;Idea importada uno;Programa de ensayo;Frente de ensayo', 'R-2;Idea importada dos;Programa de ensayo;Frente de ensayo']);
    await pmo.goto('/importar'); await pmo.getByLabel('Archivo CSV').setInputFiles(buenas); await expect(pmo.getByText('2 filas: 2 nuevas')).toBeVisible(); await pmo.getByRole('button', { name: 'Confirmar importación' }).click(); await expect(pmo.getByText('Idea importada dos')).toBeVisible();
    await pmo.goto('/importar'); await pmo.getByLabel('Archivo CSV').setInputFiles(buenas); await expect(pmo.getByText('2 sin cambios')).toBeVisible(); await expect(pmo.getByRole('button', { name: 'Confirmar importación' })).toBeDisabled();
    await pmo.getByLabel('Archivo CSV').setInputFiles(csv(['R-3;Idea correcta;Programa de ensayo;Frente de ensayo', 'R-4;Frente inexistente;Programa de ensayo;Otro frente'])); await expect(pmo.getByText('1 con errores')).toBeVisible(); await expect(pmo.getByRole('button', { name: 'Confirmar importación' })).toBeDisabled(); expect((await (await pmo.request.get('/api/cartera')).json()).filas).toHaveLength(3);
  });
  await test.step('el enlace usado no sirve otra vez y una baja corta la sesión abierta', async () => {
    const otra = await abrir(); await otra.goto(enlace); await expect(otra.getByRole('heading', { name: 'Enlace no disponible' })).toBeVisible();
    await admin.goto('/administracion/equipo'); await admin.getByRole('row', { name: /Oficina de ensayo/ }).getByRole('button').last().click(); await admin.locator('.menu').getByRole('button', { name: /Desactivar/ }).click(); await dialogo(admin).getByRole('textbox').fill('Baja de ensayo'); await dialogo(admin).getByRole('button', { name: 'Desactivar' }).click(); await expect(admin.getByText('Cuenta desactivada')).toBeVisible();
    await expect(async () => expect((await pmo.request.get('/api/cartera')).status()).toBe(401)).toPass({ timeout: 8000 }); await pmo.reload(); await expect(pmo.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible();
  });
});
