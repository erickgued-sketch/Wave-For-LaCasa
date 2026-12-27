-- 0003 · Roles de base de datos, permisos mínimos y políticas por fila.
-- lacasa_app: solicitudes de personas autenticadas, siempre bajo políticas por fila.
-- lacasa_auth: solo identidad y sesiones. lacasa_tareas: tareas programadas de lectura y mantenimiento.

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['lacasa_app','lacasa_auth','lacasa_tareas'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I NOLOGIN', r); END IF;
  END LOOP;
END $$;

REVOKE ALL ON SCHEMA app FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA app FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE ALL ON FUNCTIONS FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO lacasa_app, lacasa_auth, lacasa_tareas;

DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'app' LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO lacasa_app;
REVOKE EXECUTE ON FUNCTION app.tocar_contenido(uuid), app.aprobar_plan(uuid), app.registrar_meses_previos(uuid),
  app.registrar_cierre(integer, integer, text), app.lineas_cierre(integer, integer), app.pendientes_cierre(integer, integer) FROM lacasa_app;
GRANT EXECUTE ON FUNCTION app.hoy(), app.usuario_actual(), app.motivo_actual(), app.identidades(), app.iniciativas_visibles(), app.iniciativas_con_rol(text[]),
  app.regla(text, jsonb), app.valores_atribuidos(integer), app.registrar_corte(text, date, integer, uuid, integer, jsonb),
  app.avisar(uuid, text, text, text, text, text), app.personas_con_rol(text, uuid, uuid), app.periodo_cerrado(integer, integer),
  app.iniciativas_por_tarea(), app.tiene_rol(text[], uuid, uuid) TO lacasa_tareas;
GRANT EXECUTE ON FUNCTION app.hoy(), app.usuario_actual(), app.motivo_actual(), app.registrar_acceso(uuid, text, uuid), app.avisar(uuid, text, text, text, text, text), app.personas_con_rol(text, uuid, uuid) TO lacasa_auth;
REVOKE EXECUTE ON FUNCTION app.registrar_acceso(uuid, text, uuid) FROM lacasa_app;

-- ------------------------------------------------------------- lacasa_auth
GRANT SELECT, UPDATE (estado) ON app.usuarios TO lacasa_auth;
GRANT SELECT ON app.asignaciones, app.suplencias TO lacasa_auth;
GRANT SELECT, INSERT, UPDATE ON app.credenciales, app.invitaciones, app.sesiones TO lacasa_auth;
GRANT SELECT, INSERT, DELETE ON app.intentos_acceso TO lacasa_auth;
CREATE POLICY auth_usuarios ON app.usuarios TO lacasa_auth USING (true) WITH CHECK (true);
CREATE POLICY auth_asignaciones ON app.asignaciones FOR SELECT TO lacasa_auth USING (true);
CREATE POLICY auth_suplencias ON app.suplencias FOR SELECT TO lacasa_auth USING (true);
CREATE POLICY auth_credenciales ON app.credenciales TO lacasa_auth USING (true) WITH CHECK (true);
CREATE POLICY auth_invitaciones ON app.invitaciones TO lacasa_auth USING (true) WITH CHECK (true);
CREATE POLICY auth_sesiones ON app.sesiones TO lacasa_auth USING (true) WITH CHECK (true);
CREATE POLICY auth_intentos ON app.intentos_acceso TO lacasa_auth USING (true) WITH CHECK (true);

-- ------------------------------------------------------------ lacasa_tareas
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['usuarios','organizacion','programas','frentes','catalogos','asignaciones','suplencias','reglas','iniciativas','casos_negocio','hitos','riesgos','decisiones','acciones','actualizaciones','solicitudes','firmas','periodos','objetivos','lineas_impacto','cortes'] LOOP
    EXECUTE format('GRANT SELECT ON app.%I TO lacasa_tareas', t);
    EXECUTE format('CREATE POLICY tareas_lectura ON app.%I FOR SELECT TO lacasa_tareas USING (true)', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT ON app.operaciones TO lacasa_tareas;
GRANT SELECT, DELETE ON app.idempotencia, app.intentos_acceso TO lacasa_tareas;
CREATE POLICY tareas_operaciones ON app.operaciones TO lacasa_tareas USING (true) WITH CHECK (true);
CREATE POLICY tareas_idempotencia ON app.idempotencia TO lacasa_tareas USING (true);
CREATE POLICY tareas_intentos ON app.intentos_acceso TO lacasa_tareas USING (true);

-- --------------------------------------------------------------- lacasa_app
GRANT SELECT ON ALL TABLES IN SCHEMA app TO lacasa_app;
REVOKE ALL ON app.credenciales, app.invitaciones, app.sesiones, app.intentos_acceso FROM lacasa_app;

-- Organización, estructura y catálogos: los consulta cualquier persona autenticada.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['usuarios','organizacion','programas','frentes','catalogos','reglas','periodos'] LOOP
    EXECUTE format('CREATE POLICY lectura ON app.%I FOR SELECT TO lacasa_app USING (app.usuario_actual() IS NOT NULL)', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['organizacion','programas','frentes','catalogos'] LOOP
    EXECUTE format('GRANT INSERT, UPDATE ON app.%I TO lacasa_app', t);
    EXECUTE format('CREATE POLICY alta ON app.%I FOR INSERT TO lacasa_app WITH CHECK (app.es_admin())', t);
    EXECUTE format('CREATE POLICY cambio ON app.%I FOR UPDATE TO lacasa_app USING (app.es_admin()) WITH CHECK (app.es_admin())', t);
  END LOOP;
END $$;
GRANT INSERT (correo, nombre, cargo), UPDATE (correo, nombre, cargo, estado, desactivado_en, version) ON app.usuarios TO lacasa_app;
CREATE POLICY alta ON app.usuarios FOR INSERT TO lacasa_app WITH CHECK (app.es_admin());
CREATE POLICY cambio ON app.usuarios FOR UPDATE TO lacasa_app USING (app.es_admin()) WITH CHECK (app.es_admin());

GRANT INSERT, DELETE ON app.asignaciones TO lacasa_app;
CREATE POLICY lectura ON app.asignaciones FOR SELECT TO lacasa_app USING (app.usuario_actual() IS NOT NULL);
CREATE POLICY alta ON app.asignaciones FOR INSERT TO lacasa_app WITH CHECK (app.es_admin());
CREATE POLICY baja ON app.asignaciones FOR DELETE TO lacasa_app USING (app.es_admin());

GRANT INSERT, UPDATE (revocada_en) ON app.suplencias TO lacasa_app;
CREATE POLICY lectura ON app.suplencias FOR SELECT TO lacasa_app USING (app.usuario_actual() IS NOT NULL);
CREATE POLICY alta ON app.suplencias FOR INSERT TO lacasa_app WITH CHECK (app.es_admin() OR titular_id = app.usuario_actual());
CREATE POLICY cambio ON app.suplencias FOR UPDATE TO lacasa_app USING (app.es_admin() OR titular_id = app.usuario_actual());

GRANT INSERT (vigente_desde, contenido, motivo, creado_por) ON app.reglas TO lacasa_app;
CREATE POLICY alta ON app.reglas FOR INSERT TO lacasa_app
  WITH CHECK (app.es_admin() OR app.tiene_rol(ARRAY['transformacion','finanzas'], NULL, NULL));

-- Iniciativas. Etapa, situación, código y archivo solo cambian mediante funciones protegidas.
GRANT INSERT ON app.iniciativas TO lacasa_app;
GRANT UPDATE (titulo, problema, propuesta, alcance, exclusiones, resultado_esperado, apoyo_requerido, indicador_inicial, dependencias, programa_id, frente_id, pais_id, centro_id,
  marca_id, canal_id, etiquetas, tipo_beneficio, patrocinador_id, responsable_id, suplente_id, sostenimiento_id, fecha_analisis, fecha_inicio, fecha_fin,
  estimacion_cts, version, referencia_externa) ON app.iniciativas TO lacasa_app;
GRANT USAGE ON SEQUENCE app.secuencia_iniciativa TO lacasa_app;
CREATE POLICY lectura ON app.iniciativas FOR SELECT TO lacasa_app
  USING (app.ve_iniciativa(id, programa_id, frente_id, ARRAY[responsable_id, suplente_id, proponente_id, patrocinador_id, sostenimiento_id]));
CREATE POLICY alta ON app.iniciativas FOR INSERT TO lacasa_app
  WITH CHECK (proponente_id = app.usuario_actual() AND app.tiene_rol(ARRAY['transformacion','lider_frente','responsable','direccion','finanzas'], programa_id, frente_id));
CREATE POLICY cambio ON app.iniciativas FOR UPDATE TO lacasa_app
  USING (archivada_en IS NULL AND situacion <> 'cancelada' AND app.edita_iniciativa(programa_id, frente_id, responsable_id, suplente_id, proponente_id, etapa))
  WITH CHECK (app.ve_iniciativa(id, programa_id, frente_id, ARRAY[responsable_id, suplente_id, proponente_id, patrocinador_id, sostenimiento_id]));

-- Tablas que dependen de una iniciativa: se leen si se ve la iniciativa y se escriben si se puede editar.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['etapas_historial','casos_negocio','evidencias','lineas_impacto','valores_impacto','hitos','hitos_dependencias','indicadores','indicadores_valores','riesgos','actualizaciones','comentarios','solicitudes','firmas','excepciones_cierre','cierres_detalle','repartos_detalle'] LOOP
    EXECUTE format('CREATE POLICY lectura ON app.%I FOR SELECT TO lacasa_app USING (iniciativa_id IN (SELECT app.iniciativas_visibles()))', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['casos_negocio','lineas_impacto','hitos','hitos_dependencias','indicadores','indicadores_valores','riesgos','actualizaciones','solicitudes'] LOOP
    EXECUTE format('GRANT INSERT ON app.%I TO lacasa_app', t);
    EXECUTE format('CREATE POLICY alta ON app.%I FOR INSERT TO lacasa_app WITH CHECK (iniciativa_id IN (SELECT app.iniciativas_editables()))', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['lineas_impacto','indicadores','riesgos'] LOOP
    EXECUTE format('CREATE POLICY cambio ON app.%I FOR UPDATE TO lacasa_app USING (iniciativa_id IN (SELECT app.iniciativas_editables())) WITH CHECK (iniciativa_id IN (SELECT app.iniciativas_editables()))', t);
  END LOOP;
END $$;
GRANT UPDATE (concepto, descripcion, centro_id, sociedad_id, cuenta_id, centro_coste_id, clave_atribucion, activa, version) ON app.lineas_impacto TO lacasa_app;
GRANT UPDATE (nombre, tipo, unidad, origen, frecuencia, sentido, base, objetivo, eliminado_en, version) ON app.indicadores TO lacasa_app;
GRANT UPDATE (tipo, titulo, probabilidad, impacto, expuesto_cts, mitigacion, responsable_id, fecha_limite, estado, version) ON app.riesgos TO lacasa_app;
GRANT UPDATE (titulo, fecha_inicio, fecha_comprometida, fecha_prevista, fecha_real, responsable_id, peso, critico, imprescindible, avance, eliminado_en, version) ON app.hitos TO lacasa_app;
GRANT DELETE ON app.hitos_dependencias TO lacasa_app;
CREATE POLICY cambio ON app.hitos FOR UPDATE TO lacasa_app
  USING (iniciativa_id IN (SELECT app.iniciativas_editables()) OR responsable_id IN (SELECT app.identidades()))
  WITH CHECK (iniciativa_id IN (SELECT app.iniciativas_visibles()));
CREATE POLICY baja ON app.hitos_dependencias FOR DELETE TO lacasa_app USING (iniciativa_id IN (SELECT app.iniciativas_editables()));

GRANT INSERT ON app.comentarios TO lacasa_app;
CREATE POLICY alta ON app.comentarios FOR INSERT TO lacasa_app WITH CHECK (iniciativa_id IN (SELECT app.iniciativas_visibles()));

GRANT INSERT ON app.valores_impacto TO lacasa_app;
CREATE POLICY alta ON app.valores_impacto FOR INSERT TO lacasa_app
  WITH CHECK (iniciativa_id IN (SELECT app.iniciativas_editables()) OR (escenario = 'real' AND iniciativa_id IN (SELECT app.iniciativas_de_finanzas())));

GRANT INSERT ON app.evidencias TO lacasa_app;
CREATE POLICY alta ON app.evidencias FOR INSERT TO lacasa_app
  WITH CHECK (estado = 'pendiente' AND subido_por = app.usuario_actual()
    AND (iniciativa_id IN (SELECT app.iniciativas_editables()) OR iniciativa_id IN (SELECT app.iniciativas_de_finanzas()) OR iniciativa_id IN (SELECT app.iniciativas_por_tarea())));

GRANT INSERT (linea_id, iniciativa_id, desde_ejercicio, desde_mes, motivo, propuesto_por) ON app.repartos TO lacasa_app;
GRANT INSERT ON app.repartos_detalle TO lacasa_app;
CREATE POLICY lectura ON app.repartos FOR SELECT TO lacasa_app
  USING (iniciativa_id IN (SELECT app.iniciativas_visibles()) OR id IN (SELECT d.reparto_id FROM app.repartos_detalle d));
CREATE POLICY alta ON app.repartos FOR INSERT TO lacasa_app
  WITH CHECK (propuesto_por = app.usuario_actual() AND (iniciativa_id IN (SELECT app.iniciativas_editables()) OR iniciativa_id IN (SELECT app.iniciativas_de_finanzas())));
CREATE POLICY alta ON app.repartos_detalle FOR INSERT TO lacasa_app
  WITH CHECK (iniciativa_id IN (SELECT app.iniciativas_visibles())
    AND EXISTS (SELECT 1 FROM app.repartos r WHERE r.id = reparto_id AND r.estado = 'propuesto' AND r.propuesto_por = app.usuario_actual()));

-- Objetivos: el de Grupo solo se ve con alcance de Grupo; así no se compara un ámbito parcial con el total.
GRANT INSERT ON app.objetivos TO lacasa_app;
CREATE POLICY lectura ON app.objetivos FOR SELECT TO lacasa_app USING (
  CASE ambito WHEN 'iniciativa' THEN iniciativa_id IN (SELECT app.iniciativas_visibles())
              ELSE app.tiene_rol(ARRAY['direccion','transformacion','finanzas','lider_frente','consulta'], programa_id, frente_id) END);
CREATE POLICY alta ON app.objetivos FOR INSERT TO lacasa_app WITH CHECK (
  CASE ambito WHEN 'iniciativa' THEN iniciativa_id IN (SELECT app.iniciativas_con_rol(ARRAY['transformacion','finanzas']))
              ELSE app.tiene_rol(ARRAY['transformacion','finanzas'], programa_id, frente_id) END);

-- Cierre mensual.
GRANT INSERT ON app.excepciones_cierre TO lacasa_app;
CREATE POLICY alta ON app.excepciones_cierre FOR INSERT TO lacasa_app WITH CHECK (iniciativa_id IN (SELECT app.iniciativas_de_finanzas()));
GRANT INSERT, UPDATE (importe_fuente_cts, referencia, explicacion, version) ON app.conciliaciones TO lacasa_app;
CREATE POLICY lectura ON app.conciliaciones FOR SELECT TO lacasa_app USING (app.tiene_rol(ARRAY['finanzas','direccion','transformacion'], NULL, NULL));
CREATE POLICY alta ON app.conciliaciones FOR INSERT TO lacasa_app WITH CHECK (app.tiene_rol(ARRAY['finanzas'], NULL, NULL));
CREATE POLICY cambio ON app.conciliaciones FOR UPDATE TO lacasa_app USING (app.tiene_rol(ARRAY['finanzas'], NULL, NULL));
CREATE POLICY lectura ON app.cierres FOR SELECT TO lacasa_app
  USING (app.tiene_rol(ARRAY['finanzas','direccion','transformacion'], NULL, NULL) OR id IN (SELECT d.cierre_id FROM app.cierres_detalle d));

-- Reuniones, decisiones y acciones.
GRANT INSERT, UPDATE (titulo, notas, fecha, estado, acta, corte_id, cerrada_por, cerrada_en, version) ON app.reuniones TO lacasa_app;
CREATE POLICY lectura ON app.reuniones FOR SELECT TO lacasa_app USING (app.tiene_rol(ARRAY['direccion','transformacion','finanzas','lider_frente','consulta'], programa_id, frente_id));
CREATE POLICY alta ON app.reuniones FOR INSERT TO lacasa_app WITH CHECK (estado = 'preparacion' AND app.tiene_rol(ARRAY['transformacion','lider_frente'], programa_id, frente_id));
CREATE POLICY cambio ON app.reuniones FOR UPDATE TO lacasa_app USING (app.tiene_rol(ARRAY['transformacion','lider_frente'], programa_id, frente_id));

GRANT INSERT, UPDATE (causa, decision, decisor_id, fecha_limite, expuesto_cts, estado, resolucion, reunion_id, resuelta_por, resuelta_en, version) ON app.decisiones TO lacasa_app;
CREATE POLICY lectura ON app.decisiones FOR SELECT TO lacasa_app
  USING (iniciativa_id IN (SELECT app.iniciativas_visibles()) OR decisor_id IN (SELECT app.identidades())
      OR (iniciativa_id IS NULL AND app.tiene_rol(ARRAY['direccion','transformacion','finanzas','lider_frente','consulta'], programa_id, frente_id)));
CREATE POLICY alta ON app.decisiones FOR INSERT TO lacasa_app
  WITH CHECK (iniciativa_id IN (SELECT app.iniciativas_editables()) OR (iniciativa_id IS NULL AND app.tiene_rol(ARRAY['transformacion','lider_frente'], programa_id, frente_id)));
CREATE POLICY cambio ON app.decisiones FOR UPDATE TO lacasa_app
  USING (decisor_id IN (SELECT app.identidades()) OR iniciativa_id IN (SELECT app.iniciativas_con_rol(ARRAY['transformacion','lider_frente']))
      OR (iniciativa_id IS NULL AND app.tiene_rol(ARRAY['transformacion','lider_frente'], programa_id, frente_id)));

GRANT INSERT, UPDATE (titulo, responsable_id, fecha, estado, comentario, version) ON app.acciones TO lacasa_app;
CREATE POLICY lectura ON app.acciones FOR SELECT TO lacasa_app
  USING (iniciativa_id IN (SELECT app.iniciativas_visibles()) OR responsable_id IN (SELECT app.identidades())
      OR (iniciativa_id IS NULL AND app.tiene_rol(ARRAY['direccion','transformacion','finanzas','lider_frente','consulta'], programa_id, frente_id)));
CREATE POLICY alta ON app.acciones FOR INSERT TO lacasa_app
  WITH CHECK (iniciativa_id IN (SELECT app.iniciativas_editables()) OR (iniciativa_id IS NULL AND app.tiene_rol(ARRAY['transformacion','lider_frente'], programa_id, frente_id)));
CREATE POLICY cambio ON app.acciones FOR UPDATE TO lacasa_app
  USING (responsable_id IN (SELECT app.identidades()) OR iniciativa_id IN (SELECT app.iniciativas_editables())
      OR (iniciativa_id IS NULL AND app.tiene_rol(ARRAY['transformacion','lider_frente'], programa_id, frente_id)))
  WITH CHECK (true);

GRANT INSERT ON app.reuniones_acciones TO lacasa_app;
CREATE POLICY lectura ON app.reuniones_acciones FOR SELECT TO lacasa_app USING (reunion_id IN (SELECT r.id FROM app.reuniones r));
CREATE POLICY alta ON app.reuniones_acciones FOR INSERT TO lacasa_app
  WITH CHECK (EXISTS (SELECT 1 FROM app.reuniones r WHERE r.id = reunion_id AND r.estado = 'preparacion' AND app.tiene_rol(ARRAY['transformacion','lider_frente'], r.programa_id, r.frente_id)));

CREATE POLICY lectura ON app.cortes FOR SELECT TO lacasa_app USING (reunion_id IS NULL OR reunion_id IN (SELECT r.id FROM app.reuniones r));
CREATE POLICY lectura ON app.cortes_detalle FOR SELECT TO lacasa_app USING (iniciativa_id IN (SELECT app.iniciativas_visibles()));

-- Elementos personales.
GRANT INSERT, UPDATE, DELETE ON app.vistas, app.preferencias TO lacasa_app;
CREATE POLICY lectura ON app.vistas FOR SELECT TO lacasa_app USING (usuario_id = app.usuario_actual() OR (compartida AND app.usuario_actual() IS NOT NULL));
CREATE POLICY propias ON app.vistas TO lacasa_app USING (usuario_id = app.usuario_actual()) WITH CHECK (usuario_id = app.usuario_actual());
CREATE POLICY propias ON app.preferencias TO lacasa_app USING (usuario_id = app.usuario_actual()) WITH CHECK (usuario_id = app.usuario_actual());
GRANT UPDATE (leido_en) ON app.avisos TO lacasa_app;
CREATE POLICY propios ON app.avisos TO lacasa_app USING (usuario_id = app.usuario_actual());
GRANT INSERT ON app.idempotencia TO lacasa_app;
CREATE POLICY propias ON app.idempotencia TO lacasa_app USING (usuario_id = app.usuario_actual()) WITH CHECK (usuario_id = app.usuario_actual());
GRANT INSERT ON app.importaciones TO lacasa_app;
CREATE POLICY lectura ON app.importaciones FOR SELECT TO lacasa_app USING (usuario_id = app.usuario_actual() OR app.tiene_rol(ARRAY['transformacion'], NULL, NULL));
CREATE POLICY alta ON app.importaciones FOR INSERT TO lacasa_app WITH CHECK (usuario_id = app.usuario_actual());

-- Supervisión e historial.
CREATE POLICY lectura ON app.operaciones FOR SELECT TO lacasa_app USING (app.es_admin());
CREATE POLICY lectura ON app.auditoria FOR SELECT TO lacasa_app
  USING (iniciativa_id IN (SELECT app.iniciativas_visibles())
      OR (iniciativa_id IS NULL AND (app.es_admin() OR app.tiene_rol(ARRAY['transformacion','finanzas'], NULL, NULL))));
