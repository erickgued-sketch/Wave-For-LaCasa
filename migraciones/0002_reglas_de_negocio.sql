-- 0002 · Funciones, disparadores y transiciones protegidas.
-- Códigos propios: LC403 sin permiso · LC404 no encontrado · LC409 conflicto · LC422 regla incumplida

CREATE FUNCTION app.hoy() RETURNS date LANGUAGE sql STABLE
AS $$ SELECT (now() AT TIME ZONE 'Europe/Madrid')::date $$;

CREATE FUNCTION app.usuario_actual() RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.usuario_id', true), '')::uuid $$;

CREATE FUNCTION app.motivo_actual() RETURNS text LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.motivo', true), '') $$;

-- ------------------------------------------------------- Identidad y alcance
-- La persona conectada y, durante una suplencia vigente, sus titulares.
CREATE FUNCTION app.identidades() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT u.id FROM usuarios u WHERE u.id = usuario_actual() AND u.estado = 'activo'
  UNION
  SELECT s.titular_id FROM suplencias s
    JOIN usuarios t ON t.id = s.titular_id AND t.estado = 'activo'
    JOIN usuarios y ON y.id = s.suplente_id AND y.estado = 'activo'
   WHERE s.suplente_id = usuario_actual() AND s.revocada_en IS NULL
     AND hoy() BETWEEN s.desde AND s.hasta
$$;

CREATE FUNCTION app.tiene_rol(p_roles text[], p_programa uuid, p_frente uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM asignaciones a
     WHERE a.usuario_id IN (SELECT identidades())
       AND a.rol = ANY (p_roles)
       AND (a.rol <> 'administrador' OR a.usuario_id = usuario_actual())
       AND ((a.programa_id IS NULL AND a.frente_id IS NULL)
            OR a.frente_id = p_frente
            OR a.programa_id = p_programa))
$$;

CREATE FUNCTION app.es_admin() RETURNS boolean LANGUAGE sql STABLE
AS $$ SELECT app.tiene_rol(ARRAY['administrador'], NULL, NULL) $$;

-- Iniciativas en las que la persona tiene un hito, una acción o una decisión.
CREATE FUNCTION app.iniciativas_por_tarea() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT iniciativa_id FROM hitos WHERE eliminado_en IS NULL AND responsable_id IN (SELECT identidades())
  UNION SELECT iniciativa_id FROM acciones WHERE iniciativa_id IS NOT NULL AND responsable_id IN (SELECT identidades())
  UNION SELECT iniciativa_id FROM decisiones WHERE iniciativa_id IS NOT NULL AND decisor_id IN (SELECT identidades())
$$;

CREATE FUNCTION app.ve_iniciativa(p_id uuid, p_programa uuid, p_frente uuid, p_personas uuid[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT tiene_rol(ARRAY['direccion','transformacion','finanzas','lider_frente','consulta'], p_programa, p_frente)
      OR EXISTS (SELECT 1 FROM identidades() x WHERE x = ANY (p_personas))
      OR p_id IN (SELECT iniciativas_por_tarea())
$$;

CREATE FUNCTION app.edita_iniciativa(p_programa uuid, p_frente uuid, p_responsable uuid, p_suplente uuid, p_proponente uuid, p_etapa integer) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT tiene_rol(ARRAY['transformacion','lider_frente'], p_programa, p_frente)
      OR EXISTS (SELECT 1 FROM identidades() x WHERE x IN (p_responsable, p_suplente))
      OR (p_etapa = 0 AND EXISTS (SELECT 1 FROM identidades() x WHERE x = p_proponente))
$$;

-- Versiones por conjuntos: se evalúan una sola vez por consulta.
CREATE FUNCTION app.iniciativas_con_rol(p_roles text[]) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  WITH mis AS MATERIALIZED (
    SELECT DISTINCT a.programa_id, a.frente_id FROM asignaciones a
     WHERE a.usuario_id IN (SELECT identidades()) AND a.rol = ANY (p_roles))
  SELECT i.id FROM iniciativas i
   WHERE EXISTS (SELECT 1 FROM mis m WHERE (m.programa_id IS NULL AND m.frente_id IS NULL) OR m.frente_id = i.frente_id OR m.programa_id = i.programa_id)
$$;

CREATE FUNCTION app.iniciativas_visibles() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  WITH yo AS MATERIALIZED (SELECT identidades() AS id)
  SELECT iniciativas_con_rol(ARRAY['direccion','transformacion','finanzas','lider_frente','consulta'])
  UNION
  SELECT i.id FROM iniciativas i
   WHERE i.responsable_id IN (SELECT id FROM yo) OR i.suplente_id IN (SELECT id FROM yo) OR i.proponente_id IN (SELECT id FROM yo)
      OR i.patrocinador_id IN (SELECT id FROM yo) OR i.sostenimiento_id IN (SELECT id FROM yo)
  UNION SELECT iniciativas_por_tarea()
  UNION SELECT i.id FROM iniciativas i WHERE current_setting('role', true) = 'lacasa_tareas'
$$;

CREATE FUNCTION app.iniciativas_editables() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  WITH yo AS MATERIALIZED (SELECT identidades() AS id),
       rol AS MATERIALIZED (SELECT iniciativas_con_rol(ARRAY['transformacion','lider_frente']) AS id)
  SELECT i.id FROM iniciativas i
   WHERE i.archivada_en IS NULL
     AND (i.id IN (SELECT id FROM rol) OR i.responsable_id IN (SELECT id FROM yo) OR i.suplente_id IN (SELECT id FROM yo)
          OR (i.etapa = 0 AND i.proponente_id IN (SELECT id FROM yo)))
$$;

CREATE FUNCTION app.iniciativas_de_finanzas() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT iniciativas_con_rol(ARRAY['finanzas'])
$$;

-- ----------------------------------------------------------- Reglas vigentes
CREATE FUNCTION app.regla(p_clave text, p_defecto jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT coalesce((SELECT r.contenido -> p_clave FROM reglas r
                    WHERE r.confirmada_en IS NOT NULL AND r.vigente_desde <= hoy()
                    ORDER BY r.vigente_desde DESC, r.numero DESC LIMIT 1), p_defecto)
$$;

CREATE FUNCTION app.periodo_cerrado(p_ejercicio integer, p_mes integer) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM periodos WHERE ejercicio = p_ejercicio AND mes = p_mes AND estado = 'cerrado')
$$;

-- -------------------------------------------------------------------- Avisos
-- Devuelve true solo cuando el aviso es nuevo.
CREATE FUNCTION app.avisar(p_usuario uuid, p_tipo text, p_titulo text, p_cuerpo text, p_enlace text, p_clave text) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = app, pg_temp AS $$
  INSERT INTO avisos (usuario_id, tipo, titulo, cuerpo, enlace, clave)
  SELECT p_usuario, p_tipo, p_titulo, p_cuerpo, p_enlace, p_clave
   WHERE p_usuario IS NOT NULL
  ON CONFLICT (usuario_id, clave) DO NOTHING RETURNING true
$$;

-- Número de objetivos asignados, sin importes: la puesta en marcha lo muestra a perfiles que no ven la cartera.
CREATE FUNCTION app.objetivos_asignados() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$ SELECT count(*)::integer FROM objetivos WHERE ambito <> 'iniciativa' $$;

-- Avisa a las pantallas abiertas de que algo ha cambiado, sin decir qué ni a quién afecta.
CREATE FUNCTION app.marca_de_cambios() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT (SELECT coalesce(max(id), 0) FROM auditoria) || '.' || (SELECT count(*) FROM comentarios)
$$;

-- Personas activas que pueden ejercer un rol en un ámbito, incluidas suplencias vigentes.
CREATE FUNCTION app.personas_con_rol(p_rol text, p_programa uuid, p_frente uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  WITH titulares AS (
    SELECT DISTINCT a.usuario_id FROM asignaciones a JOIN usuarios u ON u.id = a.usuario_id AND u.estado = 'activo'
     WHERE a.rol = p_rol AND ((a.programa_id IS NULL AND a.frente_id IS NULL) OR a.frente_id = p_frente OR a.programa_id = p_programa))
  SELECT usuario_id FROM titulares
  UNION
  SELECT s.suplente_id FROM suplencias s JOIN titulares t ON t.usuario_id = s.titular_id
    JOIN usuarios u ON u.id = s.suplente_id AND u.estado = 'activo'
   WHERE p_rol <> 'administrador' AND s.revocada_en IS NULL AND hoy() BETWEEN s.desde AND s.hasta
$$;

-- ----------------------------------------------------------------- Auditoría
CREATE FUNCTION app.auditar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_ant jsonb; v_nue jsonb; v_fila jsonb; v_a jsonb; v_n jsonb; v_accion text;
BEGIN
  IF TG_OP <> 'INSERT' THEN v_ant := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN v_nue := to_jsonb(NEW); END IF;
  v_fila := coalesce(v_nue, v_ant);
  v_accion := CASE TG_OP WHEN 'INSERT' THEN 'alta' WHEN 'UPDATE' THEN 'cambio' ELSE 'baja' END;
  IF TG_OP = 'UPDATE' THEN
    SELECT jsonb_object_agg(n.key, v_ant -> n.key), jsonb_object_agg(n.key, n.value) INTO v_a, v_n
      FROM jsonb_each(v_nue) n
     WHERE n.value IS DISTINCT FROM v_ant -> n.key AND n.key NOT IN ('version','actualizado_en');
    IF v_n IS NULL THEN RETURN NULL; END IF;
  ELSE
    v_a := v_ant; v_n := v_nue;
  END IF;
  IF TG_TABLE_NAME = 'valores_impacto' AND TG_OP = 'INSERT' THEN
    SELECT jsonb_build_object('importe_cts', p.importe_cts, 'version', p.version, 'estado', p.estado) INTO v_a
      FROM valores_impacto p
     WHERE p.linea_id = NEW.linea_id AND p.ejercicio = NEW.ejercicio AND p.mes = NEW.mes
       AND p.escenario = NEW.escenario AND p.version = NEW.version - 1;
  END IF;
  INSERT INTO auditoria (usuario_id, entidad, entidad_id, iniciativa_id, accion, motivo, anterior, nuevo)
  VALUES (usuario_actual(), TG_TABLE_NAME,
          coalesce(v_fila ->> 'id', v_fila ->> 'hito_id', v_fila ->> 'reparto_id', concat_ws('-', v_fila ->> 'ejercicio', v_fila ->> 'mes')),
          CASE WHEN TG_TABLE_NAME = 'iniciativas' THEN (v_fila ->> 'id')::uuid ELSE (v_fila ->> 'iniciativa_id')::uuid END,
          v_accion, coalesce(motivo_actual(), v_fila ->> 'motivo'), v_a, v_n);
  RETURN NULL;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['usuarios','organizacion','programas','frentes','catalogos','asignaciones','suplencias','reglas','iniciativas','casos_negocio','evidencias','lineas_impacto','valores_impacto','repartos','repartos_detalle','objetivos','periodos','excepciones_cierre','conciliaciones','hitos','hitos_dependencias','indicadores','indicadores_valores','riesgos','actualizaciones','reuniones','decisiones','acciones','solicitudes','firmas','importaciones']
  LOOP
    EXECUTE format('CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON app.%I FOR EACH ROW EXECUTE FUNCTION app.auditar()', t);
  END LOOP;
END $$;

-- El historial no se modifica ni se borra, tampoco por el propietario del esquema.
CREATE FUNCTION app.bloquear_historial() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'El historial no se puede modificar ni borrar.' USING ERRCODE = 'LC403';
END $$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['auditoria','etapas_historial','firmas','cierres','cierres_detalle','cortes','cortes_detalle','indicadores_valores','actualizaciones','comentarios']
  LOOP
    EXECUTE format('CREATE TRIGGER a_inmutable BEFORE UPDATE OR DELETE ON app.%I FOR EACH ROW EXECUTE FUNCTION app.bloquear_historial()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['valores_impacto','casos_negocio','solicitudes','reuniones','iniciativas','usuarios','lineas_impacto','evidencias','objetivos','reglas','repartos']
  LOOP
    EXECUTE format('CREATE TRIGGER a_sin_borrado BEFORE DELETE ON app.%I FOR EACH ROW EXECUTE FUNCTION app.bloquear_historial()', t);
  END LOOP;
END $$;

-- --------------------------------------------------------------- Iniciativas
ALTER TABLE app.casos_negocio ADD COLUMN aprobado_en timestamptz;

CREATE FUNCTION app.iniciativa_antes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE v_programa uuid;
BEGIN
  SELECT programa_id INTO v_programa FROM frentes WHERE id = NEW.frente_id;
  IF NEW.programa_id IS DISTINCT FROM v_programa THEN
    RAISE EXCEPTION 'El frente no pertenece al programa indicado.' USING ERRCODE = 'LC422';
  END IF;
  IF TG_OP = 'INSERT' THEN
    -- La vista previa de una importación se deshace siempre: no consume identificadores.
    NEW.codigo := CASE WHEN current_setting('app.simulacion', true) = 'si' THEN 'VISTA-' || NEW.id
                       ELSE 'LAC-' || lpad(nextval('secuencia_iniciativa')::text, 4, '0') END;
    NEW.etapa := 0; NEW.situacion := 'activa'; NEW.version := 1; NEW.version_contenido := 1;
    NEW.archivada_en := NULL; NEW.cancelada_en := NULL; NEW.creado_en := now(); NEW.actualizado_en := now();
    RETURN NEW;
  END IF;
  IF NEW.codigo <> OLD.codigo THEN
    RAISE EXCEPTION 'El identificador de la iniciativa no se puede cambiar.' USING ERRCODE = 'LC422';
  END IF;
  IF NEW.frente_id <> OLD.frente_id AND OLD.etapa >= 3 THEN
    RAISE EXCEPTION 'El frente contable no se puede cambiar desde L3, porque movería resultados ya comprometidos.' USING ERRCODE = 'LC422';
  END IF;
  NEW.actualizado_en := now();
  IF (NEW.problema, NEW.propuesta, NEW.alcance, NEW.exclusiones, NEW.resultado_esperado, NEW.indicador_inicial, NEW.dependencias, NEW.frente_id, NEW.tipo_beneficio, NEW.responsable_id, NEW.sostenimiento_id, NEW.fecha_analisis, NEW.fecha_inicio, NEW.fecha_fin, NEW.estimacion_cts)
     IS DISTINCT FROM
     (OLD.problema, OLD.propuesta, OLD.alcance, OLD.exclusiones, OLD.resultado_esperado, OLD.indicador_inicial, OLD.dependencias, OLD.frente_id, OLD.tipo_beneficio, OLD.responsable_id, OLD.sostenimiento_id, OLD.fecha_analisis, OLD.fecha_inicio, OLD.fecha_fin, OLD.estimacion_cts)
  THEN NEW.version_contenido := OLD.version_contenido + 1; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER b_iniciativa_antes BEFORE INSERT OR UPDATE ON app.iniciativas FOR EACH ROW EXECUTE FUNCTION app.iniciativa_antes();

CREATE FUNCTION app.iniciativa_despues() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE s record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO etapas_historial (iniciativa_id, etapa_antes, etapa, situacion, motivo, usuario_id)
    VALUES (NEW.id, NULL, 0, 'activa', 'Alta de la idea', usuario_actual());
    RETURN NULL;
  END IF;
  IF NEW.version_contenido <> OLD.version_contenido THEN
    FOR s IN UPDATE solicitudes SET estado = 'anulada', resuelto_en = now(),
               motivo_resolucion = 'Se modificó un dato relevante después de solicitar la aprobación. Hay que revisar la nueva versión y volver a solicitarla.'
              WHERE iniciativa_id = NEW.id AND estado = 'en_revision' AND tipo IN ('etapa','plan')
              RETURNING id, solicitante_id
    LOOP
      PERFORM avisar(s.solicitante_id, 'solicitud', NEW.codigo || ' · Solicitud anulada por cambios',
        'La iniciativa cambió después de solicitar la aprobación. Revisa la nueva versión y vuelve a solicitarla.',
        '/libro/iniciativas?ficha=' || NEW.codigo || '&seccion=requisitos', 'anulada-' || s.id);
    END LOOP;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER c_iniciativa_despues AFTER INSERT OR UPDATE ON app.iniciativas FOR EACH ROW EXECUTE FUNCTION app.iniciativa_despues();

CREATE FUNCTION app.tocar_contenido(p_iniciativa uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = app, pg_temp AS $$
  UPDATE iniciativas SET version_contenido = version_contenido + 1 WHERE id = p_iniciativa
$$;

CREATE FUNCTION app.contenido_cambiado() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND to_jsonb(NEW) - ARRAY['version','aprobado_en','en_ebitda','clasificado_por'] = to_jsonb(OLD) - ARRAY['version','aprobado_en','en_ebitda','clasificado_por'] THEN
    RETURN NULL;
  END IF;
  PERFORM tocar_contenido(CASE WHEN TG_OP = 'DELETE' THEN OLD.iniciativa_id ELSE NEW.iniciativa_id END);
  RETURN NULL;
END $$;
CREATE TRIGGER d_contenido AFTER INSERT OR UPDATE ON app.casos_negocio FOR EACH ROW EXECUTE FUNCTION app.contenido_cambiado();
CREATE TRIGGER d_contenido AFTER INSERT OR UPDATE ON app.lineas_impacto FOR EACH ROW EXECUTE FUNCTION app.contenido_cambiado();
CREATE TRIGGER d_contenido AFTER INSERT OR UPDATE ON app.hitos FOR EACH ROW EXECUTE FUNCTION app.contenido_cambiado();
CREATE TRIGGER d_contenido AFTER INSERT OR DELETE ON app.hitos_dependencias FOR EACH ROW EXECUTE FUNCTION app.contenido_cambiado();
CREATE TRIGGER d_contenido AFTER INSERT OR UPDATE ON app.indicadores FOR EACH ROW EXECUTE FUNCTION app.contenido_cambiado();
CREATE TRIGGER d_contenido AFTER INSERT ON app.valores_impacto FOR EACH ROW WHEN (NEW.escenario = 'plan') EXECUTE FUNCTION app.contenido_cambiado();

CREATE FUNCTION app.frente_antes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.programa_id <> OLD.programa_id AND EXISTS (SELECT 1 FROM iniciativas WHERE frente_id = OLD.id) THEN
    RAISE EXCEPTION 'El frente ya tiene iniciativas y no se puede mover de programa.' USING ERRCODE = 'LC422';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER b_frente BEFORE UPDATE ON app.frentes FOR EACH ROW EXECUTE FUNCTION app.frente_antes();

-- --------------------------------------------- Usuarios, roles y suplencias
-- Evita la recursión entre las políticas de repartos y de su detalle.
CREATE FUNCTION app.reparto_me_incluye(p_reparto uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM repartos_detalle d WHERE d.reparto_id = p_reparto AND d.iniciativa_id IN (SELECT iniciativas_visibles()))
$$;

CREATE FUNCTION app.exigir_administrador() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('lacasa.administradores'));
  IF NOT EXISTS (SELECT 1 FROM asignaciones a JOIN usuarios u ON u.id = a.usuario_id
                  WHERE a.rol = 'administrador' AND u.estado = 'activo')
     AND EXISTS (SELECT 1 FROM usuarios WHERE estado <> 'invitado') THEN
    RAISE EXCEPTION 'Debe quedar al menos una persona administradora activa.' USING ERRCODE = 'LC422';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER y_admin_asignaciones AFTER DELETE OR UPDATE ON app.asignaciones DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.exigir_administrador();
CREATE CONSTRAINT TRIGGER y_admin_usuarios AFTER UPDATE OF estado ON app.usuarios DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.estado = 'desactivado') EXECUTE FUNCTION app.exigir_administrador();

CREATE FUNCTION app.asignacion_antes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.rol = 'finanzas' AND NEW.usuario_id = usuario_actual() THEN
    RAISE EXCEPTION 'Nadie puede asignarse a sí mismo facultades financieras. Debe hacerlo otra persona administradora.' USING ERRCODE = 'LC403';
  END IF;
  NEW.creado_por := coalesce(usuario_actual(), NEW.creado_por);
  RETURN NEW;
END $$;
CREATE TRIGGER b_asignacion BEFORE INSERT ON app.asignaciones FOR EACH ROW EXECUTE FUNCTION app.asignacion_antes();

CREATE FUNCTION app.suplencia_antes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.suplente_id = usuario_actual() THEN
    RAISE EXCEPTION 'No puedes nombrarte suplente. Debe hacerlo el titular u otra persona administradora.' USING ERRCODE = 'LC403';
  END IF;
  NEW.creado_por := usuario_actual();
  RETURN NEW;
END $$;
CREATE TRIGGER b_suplencia BEFORE INSERT ON app.suplencias FOR EACH ROW EXECUTE FUNCTION app.suplencia_antes();

-- Una baja corta el acceso en la misma transacción.
CREATE FUNCTION app.usuario_despues() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  UPDATE sesiones SET revocada_en = now() WHERE usuario_id = NEW.id AND revocada_en IS NULL;
  UPDATE invitaciones SET anulada_en = now() WHERE usuario_id = NEW.id AND usada_en IS NULL AND anulada_en IS NULL;
  UPDATE suplencias SET revocada_en = now() WHERE NEW.id IN (titular_id, suplente_id) AND revocada_en IS NULL AND hasta >= hoy() AND NEW.estado = 'desactivado';
  RETURN NULL;
END $$;
CREATE TRIGGER e_usuario AFTER UPDATE ON app.usuarios FOR EACH ROW
  WHEN (NEW.estado IS DISTINCT FROM OLD.estado AND NEW.estado <> 'activo' OR NEW.correo IS DISTINCT FROM OLD.correo) EXECUTE FUNCTION app.usuario_despues();

CREATE FUNCTION app.revocar_accesos(p_usuario uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE n integer;
BEGIN
  IF NOT es_admin() THEN RAISE EXCEPTION 'Sin permiso.' USING ERRCODE = 'LC403'; END IF;
  UPDATE sesiones SET revocada_en = now() WHERE usuario_id = p_usuario AND revocada_en IS NULL AND caduca_en > now();
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO auditoria (usuario_id, entidad, entidad_id, accion, motivo) VALUES (usuario_actual(), 'accesos', p_usuario::text, 'sesiones revocadas', motivo_actual());
  RETURN n;
END $$;

-- Retirar el segundo factor deja rastro y avisa a Administración y Finanzas.
CREATE FUNCTION app.reiniciar_segundo_factor(p_usuario uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE v_nombre text; d record;
BEGIN
  IF NOT es_admin() THEN RAISE EXCEPTION 'Sin permiso.' USING ERRCODE = 'LC403'; END IF;
  IF p_usuario = usuario_actual() THEN RAISE EXCEPTION 'Tu segundo factor debe reiniciarlo otra persona administradora.' USING ERRCODE = 'LC403'; END IF;
  IF length(coalesce(motivo_actual(), '')) < 5 THEN RAISE EXCEPTION 'Explica el motivo.' USING ERRCODE = 'LC422'; END IF;
  SELECT nombre INTO v_nombre FROM usuarios WHERE id = p_usuario;
  UPDATE credenciales SET mfa_activo = false, mfa_secreto = NULL, mfa_ultimo_paso = 0, codigos_recuperacion = '{}', actualizado_en = now() WHERE usuario_id = p_usuario;
  UPDATE sesiones SET revocada_en = now() WHERE usuario_id = p_usuario AND revocada_en IS NULL;
  INSERT INTO auditoria (usuario_id, entidad, entidad_id, accion, motivo) VALUES (usuario_actual(), 'accesos', p_usuario::text, 'segundo factor reiniciado', motivo_actual());
  FOR d IN SELECT DISTINCT a.usuario_id FROM asignaciones a JOIN usuarios u ON u.id = a.usuario_id AND u.estado = 'activo'
            WHERE a.rol IN ('administrador','finanzas') AND a.usuario_id <> usuario_actual() LOOP
    PERFORM avisar(d.usuario_id, 'seguridad', 'Segundo factor reiniciado: ' || v_nombre, 'Si no esperabas este cambio, avisa a Administración.', '/administracion/equipo', 'mfa-' || p_usuario || '-' || extract(epoch FROM now()));
  END LOOP;
END $$;

-- Estado de acceso de cada persona, sin exponer credenciales.
CREATE FUNCTION app.estado_accesos() RETURNS TABLE (usuario_id uuid, mfa boolean, ultimo_acceso timestamptz, sesiones integer, invitacion_caduca timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT u.id, coalesce(c.mfa_activo, false), (SELECT max(ultima_en) FROM sesiones s WHERE s.usuario_id = u.id),
         (SELECT count(*)::int FROM sesiones s WHERE s.usuario_id = u.id AND s.revocada_en IS NULL AND s.caduca_en > now()),
         (SELECT max(caduca_en) FROM invitaciones i WHERE i.usuario_id = u.id AND i.usada_en IS NULL AND i.anulada_en IS NULL)
    FROM usuarios u LEFT JOIN credenciales c ON c.usuario_id = u.id WHERE es_admin()
$$;

-- --------------------------------------------------------- Líneas y valores
CREATE FUNCTION app.linea_antes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE v_codigo text;
BEGIN
  NEW.clave_atribucion := nullif(upper(regexp_replace(trim(coalesce(NEW.clave_atribucion, '')), '\s+', ' ', 'g')), '');
  IF TG_OP = 'INSERT' THEN
    NEW.creado_por := usuario_actual(); NEW.creado_en := now(); NEW.version := 1;
    NEW.clasificado_por := NULL;
    NEW.en_ebitda := CASE WHEN NEW.concepto IN ('margen_incremental','ahorro_operativo','coste_operativo') THEN true
                          WHEN NEW.concepto IN ('efecto_puntual','coste_implantacion') THEN NULL ELSE false END;
  ELSE
    IF (NEW.concepto, NEW.centro_id, NEW.sociedad_id, NEW.cuenta_id, NEW.centro_coste_id, NEW.clave_atribucion, NEW.activa)
       IS DISTINCT FROM (OLD.concepto, OLD.centro_id, OLD.sociedad_id, OLD.cuenta_id, OLD.centro_coste_id, OLD.clave_atribucion, OLD.activa)
       AND EXISTS (SELECT 1 FROM valores_impacto WHERE linea_id = OLD.id AND estado IN ('aprobado','validado')) THEN
      RAISE EXCEPTION 'La línea ya tiene importes aprobados o validados. Crea una línea nueva y rectifica los importes.' USING ERRCODE = 'LC422';
    END IF;
    IF NEW.iniciativa_id <> OLD.iniciativa_id THEN
      RAISE EXCEPTION 'Una línea no puede cambiar de iniciativa.' USING ERRCODE = 'LC422';
    END IF;
  END IF;
  IF NEW.activa AND NEW.clave_atribucion IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('lacasa.clave.' || NEW.clave_atribucion));
    SELECT i.codigo INTO v_codigo FROM lineas_impacto l JOIN iniciativas i ON i.id = l.iniciativa_id
     WHERE l.activa AND l.clave_atribucion = NEW.clave_atribucion AND l.iniciativa_id <> NEW.iniciativa_id
       AND i.archivada_en IS NULL AND i.situacion <> 'cancelada' LIMIT 1;
    IF v_codigo IS NOT NULL THEN
      RAISE EXCEPTION 'El beneficio «%» ya está registrado en %. Para compartirlo, propón un reparto y espera la validación de Finanzas.', NEW.clave_atribucion, v_codigo USING ERRCODE = 'LC422';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER b_linea BEFORE INSERT OR UPDATE ON app.lineas_impacto FOR EACH ROW EXECUTE FUNCTION app.linea_antes();

CREATE FUNCTION app.valor_antes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE l lineas_impacto; i iniciativas; v_max integer; v_cerrado boolean; v_mes date;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF to_jsonb(NEW) - ARRAY['estado','resuelto_por','resuelto_en','motivo_resolucion'] IS DISTINCT FROM to_jsonb(OLD) - ARRAY['estado','resuelto_por','resuelto_en','motivo_resolucion'] THEN
      RAISE EXCEPTION 'Un importe registrado no se modifica: se crea una versión nueva.' USING ERRCODE = 'LC403';
    END IF;
    RETURN NEW;
  END IF;
  SELECT * INTO l FROM lineas_impacto WHERE id = NEW.linea_id FOR UPDATE;
  SELECT * INTO i FROM iniciativas WHERE id = l.iniciativa_id;
  IF NOT l.activa OR i.archivada_en IS NOT NULL THEN
    RAISE EXCEPTION 'La línea o la iniciativa no admite importes.' USING ERRCODE = 'LC422';
  END IF;
  NEW.iniciativa_id := l.iniciativa_id;
  NEW.creado_por := usuario_actual(); NEW.creado_en := now(); NEW.unidad := 'EUR';
  NEW.resuelto_por := NULL; NEW.resuelto_en := NULL; NEW.motivo_resolucion := NULL;
  NEW.fecha_corte := coalesce(NEW.fecha_corte, hoy());
  SELECT coalesce(max(version), 0) INTO v_max FROM valores_impacto
   WHERE linea_id = NEW.linea_id AND ejercicio = NEW.ejercicio AND mes = NEW.mes AND escenario = NEW.escenario;
  IF NEW.version <> v_max + 1 THEN
    RAISE EXCEPTION 'Otra persona cambió este importe mientras lo editabas.' USING ERRCODE = 'LC409';
  END IF;
  v_cerrado := periodo_cerrado(NEW.ejercicio, NEW.mes);
  v_mes := make_date(NEW.ejercicio, NEW.mes, 1);
  IF i.situacion = 'cancelada' AND NOT (NEW.escenario = 'real' AND v_mes <= i.cancelada_en) THEN
    RAISE EXCEPTION 'La iniciativa está cancelada. Solo admite reales de meses anteriores a la cancelación.' USING ERRCODE = 'LC422';
  END IF;
  IF NEW.escenario = 'plan' THEN
    NEW.estado := 'borrador'; NEW.rectificacion := false;
    IF v_cerrado AND (coalesce(NEW.importe_cts, 0) <> 0 OR EXISTS (SELECT 1 FROM valores_impacto WHERE linea_id = NEW.linea_id AND ejercicio = NEW.ejercicio AND mes = NEW.mes AND escenario = 'plan' AND estado = 'aprobado')) THEN
      RAISE EXCEPTION 'El mes % de % está cerrado. El plan de un mes cerrado no se modifica; en un alta a mitad de ejercicio debe figurar 0 €.', NEW.mes, NEW.ejercicio USING ERRCODE = 'LC422';
    END IF;
  ELSIF NEW.escenario = 'prevision' THEN
    NEW.estado := 'vigente'; NEW.rectificacion := false;
    IF v_cerrado THEN RAISE EXCEPTION 'El mes % de % está cerrado y no admite previsión.', NEW.mes, NEW.ejercicio USING ERRCODE = 'LC422'; END IF;
    IF v_max > 0 AND length(trim(coalesce(NEW.motivo, ''))) = 0 THEN
      RAISE EXCEPTION 'Indica el motivo del cambio de previsión.' USING ERRCODE = 'LC422';
    END IF;
  ELSIF NEW.estado = 'validado' AND NEW.importe_cts = 0 AND v_cerrado AND v_max = 0
        AND EXISTS (SELECT 1 FROM valores_impacto WHERE linea_id = NEW.linea_id AND ejercicio = NEW.ejercicio AND mes = NEW.mes
                       AND escenario = 'plan' AND estado = 'aprobado' AND importe_cts = 0) THEN
    -- Alta a mitad de ejercicio: cero explícito en un mes cerrado cuyo plan aprobado es cero.
    NEW.rectificacion := false; NEW.resuelto_por := NEW.creado_por; NEW.resuelto_en := now();
  ELSE
    NEW.estado := 'declarado';
    IF i.etapa < 3 THEN RAISE EXCEPTION 'Los resultados reales se declaran a partir de L3.' USING ERRCODE = 'LC422'; END IF;
    IF v_mes > hoy() THEN RAISE EXCEPTION 'No se puede declarar un real de un mes futuro.' USING ERRCODE = 'LC422'; END IF;
    IF length(trim(coalesce(NEW.referencia_origen, ''))) = 0 THEN
      RAISE EXCEPTION 'Indica la referencia de origen del real declarado.' USING ERRCODE = 'LC422';
    END IF;
    NEW.rectificacion := v_cerrado;
    IF v_cerrado AND length(trim(coalesce(NEW.motivo, ''))) < 5 THEN
      RAISE EXCEPTION 'El mes % de % está cerrado. Para rectificarlo hay que justificar el cambio.', NEW.mes, NEW.ejercicio USING ERRCODE = 'LC422';
    END IF;
  END IF;
  IF NEW.evidencia_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM evidencias WHERE id = NEW.evidencia_id AND iniciativa_id = NEW.iniciativa_id) THEN
    RAISE EXCEPTION 'La evidencia no pertenece a la iniciativa.' USING ERRCODE = 'LC422';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER b_valor BEFORE INSERT OR UPDATE ON app.valores_impacto FOR EACH ROW EXECUTE FUNCTION app.valor_antes();

CREATE FUNCTION app.clasificar_linea(p_linea uuid, p_en_ebitda boolean, p_version integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE l lineas_impacto; i iniciativas;
BEGIN
  SELECT * INTO l FROM lineas_impacto WHERE id = p_linea FOR UPDATE;
  SELECT * INTO i FROM iniciativas WHERE id = l.iniciativa_id;
  IF i.id IS NULL OR NOT tiene_rol(ARRAY['finanzas'], i.programa_id, i.frente_id) THEN
    RAISE EXCEPTION 'Solo Finanzas puede clasificar un efecto puntual.' USING ERRCODE = 'LC403';
  END IF;
  IF l.version <> p_version THEN RAISE EXCEPTION 'Otra persona cambió la línea.' USING ERRCODE = 'LC409'; END IF;
  IF l.concepto NOT IN ('efecto_puntual','coste_implantacion') THEN
    RAISE EXCEPTION 'Este concepto tiene un destino fijo y no se clasifica.' USING ERRCODE = 'LC422';
  END IF;
  IF EXISTS (SELECT 1 FROM valores_impacto v JOIN periodos p USING (ejercicio, mes)
              WHERE v.linea_id = p_linea AND v.estado = 'validado' AND p.estado = 'cerrado' AND v.importe_cts <> 0) THEN
    RAISE EXCEPTION 'La línea tiene importes en meses cerrados y su clasificación ya no se puede cambiar.' USING ERRCODE = 'LC422';
  END IF;
  UPDATE lineas_impacto SET en_ebitda = p_en_ebitda, clasificado_por = usuario_actual(), version = version + 1 WHERE id = p_linea;
END $$;

-- Valores vigentes por mes con el reparto aprobado ya identificado. El importe
-- completo y los límites del tramo permiten repartir en céntimos sin pérdidas.
CREATE FUNCTION app.valores_atribuidos(p_ejercicio integer)
RETURNS TABLE (iniciativa_id uuid, origen_id uuid, origen_codigo text, linea_id uuid, valor_id uuid, concepto text, en_ebitda boolean,
               descripcion text, clave text, centro_id uuid, sociedad_id uuid, cuenta_id uuid, centro_coste_id uuid,
               mes integer, medida text, version integer, importe_cts bigint, desde_pb integer, hasta_pb integer,
               evidencia_id uuid, origen_cancelada date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  WITH visibles AS MATERIALIZED (SELECT iniciativas_visibles() AS id),
  base AS (SELECT v.* FROM valores_impacto v JOIN lineas_impacto l ON l.id = v.linea_id AND l.activa WHERE v.ejercicio = p_ejercicio),
  efectivos AS (
    SELECT * FROM (SELECT DISTINCT ON (b.linea_id, b.mes) b.*, 'plan'::text AS medida FROM base b WHERE b.escenario = 'plan' AND b.estado = 'aprobado' ORDER BY b.linea_id, b.mes, b.version DESC) a
    UNION ALL
    SELECT * FROM (SELECT DISTINCT ON (b.linea_id, b.mes) b.*, 'plan_original'::text FROM base b WHERE b.escenario = 'plan' AND b.estado = 'aprobado' ORDER BY b.linea_id, b.mes, b.version) a
    UNION ALL
    SELECT * FROM (SELECT DISTINCT ON (b.linea_id, b.mes) b.*, 'plan_borrador'::text FROM base b WHERE b.escenario = 'plan' ORDER BY b.linea_id, b.mes, b.version DESC) a WHERE estado = 'borrador'
    UNION ALL
    SELECT * FROM (SELECT DISTINCT ON (b.linea_id, b.mes) b.*, 'prevision'::text FROM base b WHERE b.escenario = 'prevision' ORDER BY b.linea_id, b.mes, b.version DESC) a
    UNION ALL
    SELECT * FROM (SELECT DISTINCT ON (b.linea_id, b.mes) b.*, 'real'::text FROM base b WHERE b.escenario = 'real' AND b.estado = 'validado' ORDER BY b.linea_id, b.mes, b.version DESC) a
    UNION ALL
    SELECT * FROM (SELECT DISTINCT ON (b.linea_id, b.mes) b.*, 'declarado'::text FROM base b WHERE b.escenario = 'real' ORDER BY b.linea_id, b.mes, b.version DESC) a WHERE estado = 'declarado'
  )
  SELECT coalesce(d.iniciativa_id, e.iniciativa_id), e.iniciativa_id, o.codigo, e.linea_id, e.id, l.concepto, l.en_ebitda,
         l.descripcion, l.clave_atribucion, l.centro_id, l.sociedad_id, l.cuenta_id, l.centro_coste_id,
         e.mes, e.medida, e.version, e.importe_cts, coalesce(d.desde_pb, 0)::integer, coalesce(d.hasta_pb, 10000)::integer,
         e.evidencia_id, CASE WHEN o.situacion = 'cancelada' THEN o.cancelada_en END
    FROM efectivos e
    JOIN lineas_impacto l ON l.id = e.linea_id
    JOIN iniciativas o ON o.id = e.iniciativa_id AND o.archivada_en IS NULL
    LEFT JOIN LATERAL (
      SELECT r.id FROM repartos r WHERE r.linea_id = e.linea_id AND r.estado = 'aprobado'
         AND (r.desde_ejercicio, r.desde_mes) <= (e.ejercicio, e.mes)
       ORDER BY r.desde_ejercicio DESC, r.desde_mes DESC, r.resuelto_en DESC LIMIT 1) r ON true
    LEFT JOIN LATERAL (
      SELECT x.iniciativa_id,
             (sum(x.porcentaje_pb) OVER (ORDER BY x.orden) - x.porcentaje_pb) AS desde_pb,
             sum(x.porcentaje_pb) OVER (ORDER BY x.orden) AS hasta_pb
        FROM repartos_detalle x WHERE x.reparto_id = r.id) d ON r.id IS NOT NULL
   WHERE e.importe_cts IS NOT NULL
     AND coalesce(d.iniciativa_id, e.iniciativa_id) IN (SELECT id FROM visibles)
$$;

CREATE FUNCTION app.resolver_reparto(p_reparto uuid, p_decision text, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE r repartos; v_suma integer;
BEGIN
  SELECT * INTO r FROM repartos WHERE id = p_reparto FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'No se encuentra el reparto.' USING ERRCODE = 'LC404'; END IF;
  IF r.estado <> 'propuesto' THEN RAISE EXCEPTION 'El reparto ya está resuelto.' USING ERRCODE = 'LC409'; END IF;
  IF EXISTS (SELECT 1 FROM repartos_detalle d JOIN iniciativas i ON i.id = d.iniciativa_id
              WHERE d.reparto_id = r.id AND NOT tiene_rol(ARRAY['finanzas'], i.programa_id, i.frente_id)) THEN
    RAISE EXCEPTION 'Necesitas facultades de Finanzas en todas las iniciativas del reparto.' USING ERRCODE = 'LC403';
  END IF;
  IF r.propuesto_por = usuario_actual() THEN
    RAISE EXCEPTION 'Quien propone un reparto no puede validarlo.' USING ERRCODE = 'LC403';
  END IF;
  IF p_decision = 'aprobado' THEN
    SELECT sum(porcentaje_pb) INTO v_suma FROM repartos_detalle WHERE reparto_id = r.id;
    IF v_suma IS DISTINCT FROM 10000 THEN RAISE EXCEPTION 'El reparto debe sumar exactamente 100 %%.' USING ERRCODE = 'LC422'; END IF;
    IF periodo_cerrado(r.desde_ejercicio, r.desde_mes) THEN
      RAISE EXCEPTION 'El reparto empieza en un mes cerrado. Propónlo desde el primer mes abierto.' USING ERRCODE = 'LC422';
    END IF;
  ELSIF length(trim(coalesce(p_motivo, ''))) < 5 THEN
    RAISE EXCEPTION 'Explica el motivo de la devolución.' USING ERRCODE = 'LC422';
  END IF;
  UPDATE repartos SET estado = p_decision, resuelto_por = usuario_actual(), resuelto_en = now(), motivo_resolucion = p_motivo WHERE id = r.id;
END $$;

-- ------------------------------------------------------- Validación y cierre
CREATE FUNCTION app.lineas_cierre(p_ejercicio integer, p_mes integer)
RETURNS TABLE (linea_id uuid, iniciativa_id uuid, plan_cts bigint, valor_id uuid, real_cts bigint, declarado_id uuid, declarado_cts bigint, excepcion text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT l.id, i.id, p.importe_cts, r.id, r.importe_cts, d.id, d.importe_cts, x.motivo
    FROM lineas_impacto l
    JOIN iniciativas i ON i.id = l.iniciativa_id AND i.archivada_en IS NULL
    LEFT JOIN LATERAL (SELECT v.importe_cts FROM valores_impacto v WHERE v.linea_id = l.id AND v.ejercicio = p_ejercicio AND v.mes = p_mes AND v.escenario = 'plan' AND v.estado = 'aprobado' ORDER BY v.version DESC LIMIT 1) p ON true
    LEFT JOIN LATERAL (SELECT v.id, v.importe_cts FROM valores_impacto v WHERE v.linea_id = l.id AND v.ejercicio = p_ejercicio AND v.mes = p_mes AND v.escenario = 'real' AND v.estado = 'validado' ORDER BY v.version DESC LIMIT 1) r ON true
    LEFT JOIN LATERAL (SELECT z.id, z.importe_cts FROM (SELECT v.id, v.importe_cts, v.estado FROM valores_impacto v WHERE v.linea_id = l.id AND v.ejercicio = p_ejercicio AND v.mes = p_mes AND v.escenario = 'real' ORDER BY v.version DESC LIMIT 1) z WHERE z.estado = 'declarado') d ON true
    LEFT JOIN excepciones_cierre x ON x.linea_id = l.id AND x.ejercicio = p_ejercicio AND x.mes = p_mes
   WHERE l.activa
     AND (r.id IS NOT NULL OR d.id IS NOT NULL
          OR (p.importe_cts IS NOT NULL AND (i.situacion <> 'cancelada' OR make_date(p_ejercicio, p_mes, 1) <= i.cancelada_en)))
$$;

CREATE FUNCTION app.registrar_cierre(p_ejercicio integer, p_mes integer, p_motivo text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO cierres (ejercicio, mes, version, motivo, creado_por)
  VALUES (p_ejercicio, p_mes, (SELECT coalesce(max(version), 0) + 1 FROM cierres WHERE ejercicio = p_ejercicio AND mes = p_mes), p_motivo, usuario_actual())
  RETURNING id INTO v_id;
  INSERT INTO cierres_detalle (cierre_id, linea_id, iniciativa_id, valor_id, plan_cts, real_cts, excepcion)
  SELECT v_id, c.linea_id, c.iniciativa_id, c.valor_id, c.plan_cts, c.real_cts, c.excepcion FROM lineas_cierre(p_ejercicio, p_mes) c;
  RETURN v_id;
END $$;

CREATE FUNCTION app.validar_real(p_valor uuid, p_decision text, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE v valores_impacto; i iniciativas;
BEGIN
  PERFORM 1 FROM lineas_impacto WHERE id = (SELECT linea_id FROM valores_impacto WHERE id = p_valor) FOR UPDATE;
  SELECT * INTO v FROM valores_impacto WHERE id = p_valor FOR UPDATE;
  IF v.id IS NULL THEN RAISE EXCEPTION 'No se encuentra el importe.' USING ERRCODE = 'LC404'; END IF;
  SELECT * INTO i FROM iniciativas WHERE id = v.iniciativa_id;
  IF NOT tiene_rol(ARRAY['finanzas'], i.programa_id, i.frente_id) THEN
    RAISE EXCEPTION 'Solo Finanzas puede validar resultados reales.' USING ERRCODE = 'LC403';
  END IF;
  IF usuario_actual() IN (v.creado_por, i.responsable_id) THEN
    RAISE EXCEPTION 'No puedes validar un importe que has declarado o del que eres responsable.' USING ERRCODE = 'LC403';
  END IF;
  IF v.estado <> 'declarado' OR EXISTS (SELECT 1 FROM valores_impacto x WHERE x.linea_id = v.linea_id AND x.ejercicio = v.ejercicio AND x.mes = v.mes AND x.escenario = 'real' AND x.version > v.version) THEN
    RAISE EXCEPTION 'El importe ya está resuelto o existe una versión posterior.' USING ERRCODE = 'LC409';
  END IF;
  IF p_decision = 'devuelto' THEN
    IF length(trim(coalesce(p_motivo, ''))) < 5 THEN RAISE EXCEPTION 'Explica el motivo de la devolución.' USING ERRCODE = 'LC422'; END IF;
  ELSIF p_decision = 'validado' THEN
    IF NOT v.rectificacion AND periodo_cerrado(v.ejercicio, v.mes) THEN
      RAISE EXCEPTION 'El periodo se cerró después de la declaración. Presenta una rectificación.' USING ERRCODE = 'LC422';
    END IF;
    IF v.importe_cts <> 0 AND v.evidencia_id IS NULL AND regla('exige_archivo_real', 'true') = 'true' THEN
      RAISE EXCEPTION 'Falta el archivo de evidencia. Devuélvelo para que lo adjunten.' USING ERRCODE = 'LC422';
    END IF;
    IF v.evidencia_id IS NOT NULL THEN
      UPDATE evidencias SET estado = 'aceptada', revisado_por = usuario_actual(), revisado_en = now() WHERE id = v.evidencia_id AND estado = 'pendiente';
    END IF;
  ELSE
    RAISE EXCEPTION 'Decisión no reconocida.' USING ERRCODE = 'LC422';
  END IF;
  UPDATE valores_impacto SET estado = p_decision, resuelto_por = usuario_actual(), resuelto_en = now(), motivo_resolucion = p_motivo WHERE id = v.id;
  IF p_decision = 'validado' AND v.rectificacion THEN
    PERFORM registrar_cierre(v.ejercicio, v.mes, 'Rectificación de ' || i.codigo || ': ' || v.motivo);
  END IF;
  IF p_decision = 'devuelto' THEN
    PERFORM avisar(v.creado_por, 'devolucion', i.codigo || ' · Real devuelto por Finanzas', p_motivo,
      '/libro/iniciativas?ficha=' || i.codigo || '&seccion=impactos', 'real-' || v.id);
  END IF;
END $$;

CREATE FUNCTION app.pendientes_cierre(p_ejercicio integer, p_mes integer)
RETURNS TABLE (tipo text, iniciativa_id uuid, linea_id uuid, detalle text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT 'declarado', c.iniciativa_id, c.linea_id, 'Hay un real declarado sin validar.'
    FROM lineas_cierre(p_ejercicio, p_mes) c WHERE c.declarado_id IS NOT NULL
  UNION ALL
  SELECT 'sin_real', c.iniciativa_id, c.linea_id, 'Falta el real del mes o una excepción justificada.'
    FROM lineas_cierre(p_ejercicio, p_mes) c WHERE c.declarado_id IS NULL AND c.valor_id IS NULL AND c.excepcion IS NULL
  UNION ALL
  SELECT 'conciliacion', NULL, NULL,
         CASE WHEN k.id IS NULL THEN 'Falta conciliar con la fuente: ' ELSE 'Diferencia sin explicar: ' END
         || concat_ws(' · ', g.concepto, s.codigo, cc.codigo, cu.codigo)
    FROM (SELECT l.sociedad_id, l.centro_coste_id, l.cuenta_id, l.concepto, sum(c.real_cts) AS total
            FROM lineas_cierre(p_ejercicio, p_mes) c JOIN lineas_impacto l ON l.id = c.linea_id
           WHERE c.real_cts IS NOT NULL GROUP BY 1, 2, 3, 4 HAVING bool_or(c.real_cts <> 0)) g
    LEFT JOIN conciliaciones k ON k.ejercicio = p_ejercicio AND k.mes = p_mes AND k.concepto = g.concepto
          AND k.sociedad_id IS NOT DISTINCT FROM g.sociedad_id AND k.centro_coste_id IS NOT DISTINCT FROM g.centro_coste_id AND k.cuenta_id IS NOT DISTINCT FROM g.cuenta_id
    LEFT JOIN catalogos s ON s.id = g.sociedad_id LEFT JOIN catalogos cc ON cc.id = g.centro_coste_id LEFT JOIN catalogos cu ON cu.id = g.cuenta_id
   WHERE regla('exige_conciliacion', 'true') = 'true'
     AND (k.id IS NULL OR (k.importe_fuente_cts <> g.total AND length(trim(coalesce(k.explicacion, ''))) < 5))
$$;

CREATE FUNCTION app.cerrar_periodo(p_ejercicio integer, p_mes integer) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE v_pendientes integer;
BEGIN
  IF NOT tiene_rol(ARRAY['finanzas'], NULL, NULL) THEN
    RAISE EXCEPTION 'Solo Finanzas con alcance de Grupo puede cerrar un periodo.' USING ERRCODE = 'LC403';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('lacasa.cierre'));
  IF periodo_cerrado(p_ejercicio, p_mes) THEN RAISE EXCEPTION 'El periodo ya está cerrado.' USING ERRCODE = 'LC409'; END IF;
  IF (make_date(p_ejercicio, p_mes, 1) + interval '1 month')::date > hoy() THEN
    RAISE EXCEPTION 'El mes todavía no ha terminado.' USING ERRCODE = 'LC422';
  END IF;
  IF p_mes > 1 AND NOT periodo_cerrado(p_ejercicio, p_mes - 1) THEN
    RAISE EXCEPTION 'Cierra antes el mes anterior.' USING ERRCODE = 'LC422';
  END IF;
  SELECT count(*) INTO v_pendientes FROM pendientes_cierre(p_ejercicio, p_mes);
  IF v_pendientes > 0 THEN
    RAISE EXCEPTION 'No se puede cerrar: quedan % puntos pendientes de resolver.', v_pendientes USING ERRCODE = 'LC422';
  END IF;
  INSERT INTO periodos (ejercicio, mes, estado, cerrado_por, cerrado_en) VALUES (p_ejercicio, p_mes, 'cerrado', usuario_actual(), now())
  ON CONFLICT (ejercicio, mes) DO UPDATE SET estado = 'cerrado', cerrado_por = usuario_actual(), cerrado_en = now();
  RETURN registrar_cierre(p_ejercicio, p_mes, 'Cierre mensual');
END $$;

CREATE FUNCTION app.conciliacion_antes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF periodo_cerrado(NEW.ejercicio, NEW.mes) THEN
    RAISE EXCEPTION 'El periodo está cerrado.' USING ERRCODE = 'LC422';
  END IF;
  NEW.creado_por := usuario_actual();
  RETURN NEW;
END $$;
CREATE TRIGGER b_conciliacion BEFORE INSERT OR UPDATE ON app.conciliaciones FOR EACH ROW EXECUTE FUNCTION app.conciliacion_antes();
CREATE TRIGGER b_excepcion BEFORE INSERT OR UPDATE ON app.excepciones_cierre FOR EACH ROW EXECUTE FUNCTION app.conciliacion_antes();

-- -------------------------------------------------- Solicitudes y transiciones
CREATE FUNCTION app.solicitud_antes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE i iniciativas;
BEGIN
  SELECT * INTO i FROM iniciativas WHERE id = NEW.iniciativa_id FOR UPDATE;
  NEW.solicitante_id := usuario_actual(); NEW.estado := 'en_revision'; NEW.creado_en := now();
  NEW.version_contenido := i.version_contenido;
  IF i.archivada_en IS NOT NULL THEN RAISE EXCEPTION 'La iniciativa está archivada.' USING ERRCODE = 'LC422'; END IF;
  IF NEW.tipo = 'etapa' THEN
    IF i.situacion <> 'activa' THEN RAISE EXCEPTION 'La iniciativa no está activa.' USING ERRCODE = 'LC422'; END IF;
    IF NEW.etapa_destino <> i.etapa + 1 THEN
      RAISE EXCEPTION 'No se pueden saltar etapas: la siguiente es L%.', i.etapa + 1 USING ERRCODE = 'LC422';
    END IF;
  ELSIF NEW.tipo = 'plan' THEN
    IF i.situacion <> 'activa' OR i.etapa < 2 THEN RAISE EXCEPTION 'Solo se revisa el caso o el plan de iniciativas activas desde L2.' USING ERRCODE = 'LC422'; END IF;
  ELSE
    IF (NEW.accion = 'pausar' AND i.situacion <> 'activa') OR (NEW.accion = 'cancelar' AND i.situacion = 'cancelada')
       OR (NEW.accion = 'reabrir' AND i.situacion = 'activa')
       OR (NEW.accion = 'retroceder' AND (NEW.etapa_destino >= i.etapa OR i.situacion <> 'activa')) THEN
      RAISE EXCEPTION 'La acción no es posible en la situación actual.' USING ERRCODE = 'LC422';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER b_solicitud BEFORE INSERT ON app.solicitudes FOR EACH ROW EXECUTE FUNCTION app.solicitud_antes();

-- El aviso de una solicitud deja de estar pendiente cuando la persona firma o la solicitud se resuelve.
CREATE FUNCTION app.solicitud_atendida() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'firmas' THEN
    UPDATE avisos SET leido_en = now() WHERE usuario_id = NEW.usuario_id AND clave = 'solicitud-' || NEW.solicitud_id AND leido_en IS NULL;
  ELSIF NEW.estado <> 'en_revision' THEN
    UPDATE avisos SET leido_en = now() WHERE clave = 'solicitud-' || NEW.id AND leido_en IS NULL;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER z_atendida AFTER INSERT ON app.firmas FOR EACH ROW EXECUTE FUNCTION app.solicitud_atendida();
CREATE TRIGGER z_atendida AFTER UPDATE OF estado ON app.solicitudes FOR EACH ROW EXECUTE FUNCTION app.solicitud_atendida();

CREATE FUNCTION app.aprobar_plan(p_iniciativa uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  UPDATE valores_impacto v SET estado = 'aprobado', resuelto_por = usuario_actual(), resuelto_en = now()
   WHERE v.iniciativa_id = p_iniciativa AND v.escenario = 'plan' AND v.estado = 'borrador'
     AND v.version = (SELECT max(x.version) FROM valores_impacto x WHERE x.linea_id = v.linea_id AND x.ejercicio = v.ejercicio AND x.mes = v.mes AND x.escenario = 'plan');
  UPDATE casos_negocio c SET aprobado_en = now()
   WHERE c.iniciativa_id = p_iniciativa AND c.aprobado_en IS NULL
     AND c.version = (SELECT max(version) FROM casos_negocio WHERE iniciativa_id = p_iniciativa);
END $$;

-- Meses ya cerrados en un alta a mitad de ejercicio: 0 € explícito y trazable.
CREATE FUNCTION app.registrar_meses_previos(p_iniciativa uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  INSERT INTO valores_impacto (linea_id, iniciativa_id, ejercicio, mes, escenario, version, importe_cts, estado, motivo, referencia_origen, fecha_corte, creado_por, resuelto_por, resuelto_en)
  SELECT v.linea_id, v.iniciativa_id, v.ejercicio, v.mes, 'real', 1, 0, 'validado', 'Mes sin actividad anterior al alta de la iniciativa', 'Alta a mitad de ejercicio', hoy(), usuario_actual(), usuario_actual(), now()
    FROM valores_impacto v JOIN periodos p ON p.ejercicio = v.ejercicio AND p.mes = v.mes AND p.estado = 'cerrado'
   WHERE v.iniciativa_id = p_iniciativa AND v.escenario = 'plan' AND v.estado = 'aprobado' AND v.importe_cts = 0
     AND NOT EXISTS (SELECT 1 FROM valores_impacto r WHERE r.linea_id = v.linea_id AND r.ejercicio = v.ejercicio AND r.mes = v.mes AND r.escenario = 'real');
END $$;

CREATE FUNCTION app.firmar_solicitud(p_solicitud uuid, p_rol text, p_decision text, p_motivo text, p_confirmaciones text[], p_requisitos text[]) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE s solicitudes; i iniciativas; u uuid := usuario_actual(); v_titular uuid; v_firmas integer; v_enlace text;
BEGIN
  SELECT * INTO s FROM solicitudes WHERE id = p_solicitud FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'No se encuentra la solicitud.' USING ERRCODE = 'LC404'; END IF;
  SELECT * INTO i FROM iniciativas WHERE id = s.iniciativa_id FOR UPDATE;
  SELECT * INTO s FROM solicitudes WHERE id = p_solicitud;
  IF s.estado <> 'en_revision' THEN RAISE EXCEPTION 'La solicitud ya está resuelta.' USING ERRCODE = 'LC409'; END IF;
  IF s.tipo IN ('etapa','plan') AND s.version_contenido <> i.version_contenido THEN
    RAISE EXCEPTION 'La iniciativa cambió después de la solicitud. Hay que revisar la nueva versión.' USING ERRCODE = 'LC409';
  END IF;
  IF NOT p_rol = ANY (s.firmas_requeridas) THEN RAISE EXCEPTION 'Esta solicitud no requiere esa firma.' USING ERRCODE = 'LC422'; END IF;
  IF NOT tiene_rol(ARRAY[p_rol], i.programa_id, i.frente_id) THEN
    RAISE EXCEPTION 'No tienes facultades para firmar en este ámbito.' USING ERRCODE = 'LC403';
  END IF;
  SELECT a.usuario_id INTO v_titular FROM asignaciones a
   WHERE a.usuario_id IN (SELECT identidades()) AND a.rol = p_rol
     AND ((a.programa_id IS NULL AND a.frente_id IS NULL) OR a.frente_id = i.frente_id OR a.programa_id = i.programa_id)
   ORDER BY (a.usuario_id = u) DESC, (a.usuario_id IN (s.solicitante_id, coalesce(i.responsable_id, s.solicitante_id))) LIMIT 1;
  IF u IN (s.solicitante_id, coalesce(i.responsable_id, s.solicitante_id)) OR v_titular IN (s.solicitante_id, coalesce(i.responsable_id, s.solicitante_id)) THEN
    RAISE EXCEPTION 'No se admite la autoaprobación: quien solicita o es responsable de la iniciativa no puede firmar.' USING ERRCODE = 'LC403';
  END IF;
  IF EXISTS (SELECT 1 FROM firmas WHERE solicitud_id = s.id AND (usuario_id = u OR en_nombre_de = u OR usuario_id = v_titular)) THEN
    RAISE EXCEPTION 'Cada firma debe corresponder a una persona distinta.' USING ERRCODE = 'LC403';
  END IF;
  IF EXISTS (SELECT 1 FROM firmas WHERE solicitud_id = s.id AND rol = p_rol) THEN
    RAISE EXCEPTION 'Esa firma ya consta en la solicitud.' USING ERRCODE = 'LC409';
  END IF;
  IF p_decision = 'devuelta' AND length(trim(coalesce(p_motivo, ''))) < 5 THEN
    RAISE EXCEPTION 'Explica el motivo de la devolución.' USING ERRCODE = 'LC422';
  END IF;
  INSERT INTO firmas (solicitud_id, iniciativa_id, rol, usuario_id, en_nombre_de, decision, motivo, confirmaciones, version_contenido)
  VALUES (s.id, i.id, p_rol, u, nullif(v_titular, u), p_decision, p_motivo, coalesce(p_confirmaciones, '{}'), i.version_contenido);
  v_enlace := '/libro/iniciativas?ficha=' || i.codigo || '&seccion=requisitos';

  IF p_decision = 'devuelta' THEN
    UPDATE solicitudes SET estado = 'devuelta', resuelto_en = now(), motivo_resolucion = p_motivo, requisitos_devueltos = coalesce(p_requisitos, '{}') WHERE id = s.id;
    PERFORM avisar(p, 'devolucion', i.codigo || ' · Solicitud devuelta', p_motivo, v_enlace, 'devuelta-' || s.id)
       FROM (SELECT DISTINCT unnest(ARRAY[s.solicitante_id, i.responsable_id]) AS p) x WHERE p IS NOT NULL;
    RETURN 'devuelta';
  END IF;

  SELECT count(*) INTO v_firmas FROM firmas WHERE solicitud_id = s.id AND decision = 'aprobada';
  IF v_firmas < cardinality(s.firmas_requeridas) THEN RETURN 'en_revision'; END IF;

  UPDATE solicitudes SET estado = 'aprobada', resuelto_en = now(), motivo_resolucion = p_motivo WHERE id = s.id;
  IF s.tipo = 'etapa' THEN
    IF s.etapa_destino <> i.etapa + 1 OR i.situacion <> 'activa' THEN RAISE EXCEPTION 'La iniciativa ya no está en la etapa de origen.' USING ERRCODE = 'LC409'; END IF;
    IF s.etapa_destino IN (2, 3) THEN
      IF s.etapa_destino = 3 THEN
        PERFORM aprobar_plan(i.id);
        PERFORM registrar_meses_previos(i.id);
      ELSE
        UPDATE casos_negocio c SET aprobado_en = now() WHERE c.iniciativa_id = i.id AND c.aprobado_en IS NULL
           AND c.version = (SELECT max(version) FROM casos_negocio WHERE iniciativa_id = i.id);
      END IF;
    END IF;
    UPDATE iniciativas SET etapa = s.etapa_destino, version = version + 1 WHERE id = i.id;
  ELSIF s.tipo = 'plan' THEN
    IF i.etapa >= 3 THEN
      PERFORM aprobar_plan(i.id);
    ELSE
      UPDATE casos_negocio c SET aprobado_en = now() WHERE c.iniciativa_id = i.id AND c.aprobado_en IS NULL
         AND c.version = (SELECT max(version) FROM casos_negocio WHERE iniciativa_id = i.id);
    END IF;
  ELSE
    UPDATE iniciativas SET
      situacion = CASE s.accion WHEN 'pausar' THEN 'pausada' WHEN 'cancelar' THEN 'cancelada' ELSE 'activa' END,
      cancelada_en = CASE WHEN s.accion = 'cancelar' THEN hoy() ELSE NULL END,
      etapa = CASE WHEN s.accion = 'retroceder' THEN s.etapa_destino ELSE etapa END,
      version = version + 1
    WHERE id = i.id;
    UPDATE solicitudes SET estado = 'anulada', resuelto_en = now(), motivo_resolucion = 'Cambió la situación de la iniciativa.'
     WHERE iniciativa_id = i.id AND estado = 'en_revision';
  END IF;
  INSERT INTO etapas_historial (iniciativa_id, etapa_antes, etapa, situacion, motivo, usuario_id)
  SELECT i.id, i.etapa, n.etapa, n.situacion, coalesce(s.motivo, CASE s.tipo WHEN 'plan' THEN 'Nueva versión de caso y plan aprobada' ELSE 'Etapa aprobada' END), u
    FROM iniciativas n WHERE n.id = i.id;
  PERFORM avisar(p, 'aprobacion', i.codigo || ' · Solicitud aprobada',
      CASE s.tipo WHEN 'etapa' THEN 'La iniciativa pasa a L' || s.etapa_destino WHEN 'plan' THEN 'Nueva versión del caso y del plan aprobada' ELSE 'Situación actualizada: ' || s.accion END,
      v_enlace, 'aprobada-' || s.id)
     FROM (SELECT DISTINCT unnest(ARRAY[s.solicitante_id, i.responsable_id]) AS p) x WHERE p IS NOT NULL;
  RETURN 'aprobada';
END $$;

CREATE FUNCTION app.anular_solicitud(p_solicitud uuid, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE s solicitudes; i iniciativas;
BEGIN
  SELECT * INTO s FROM solicitudes WHERE id = p_solicitud FOR UPDATE;
  SELECT * INTO i FROM iniciativas WHERE id = s.iniciativa_id;
  IF s.id IS NULL OR NOT (s.solicitante_id = usuario_actual() OR tiene_rol(ARRAY['transformacion'], i.programa_id, i.frente_id)) THEN
    RAISE EXCEPTION 'Solo quien la presentó o Transformación puede anular la solicitud.' USING ERRCODE = 'LC403';
  END IF;
  IF s.estado <> 'en_revision' THEN RAISE EXCEPTION 'La solicitud ya está resuelta.' USING ERRCODE = 'LC409'; END IF;
  UPDATE solicitudes SET estado = 'anulada', resuelto_en = now(), motivo_resolucion = coalesce(p_motivo, 'Retirada por quien la presentó') WHERE id = s.id;
END $$;

CREATE FUNCTION app.archivar_iniciativa(p_iniciativa uuid, p_motivo text, p_archivar boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE i iniciativas;
BEGIN
  SELECT * INTO i FROM iniciativas WHERE id = p_iniciativa FOR UPDATE;
  IF i.id IS NULL OR NOT edita_iniciativa(i.programa_id, i.frente_id, i.responsable_id, i.suplente_id, i.proponente_id, i.etapa) THEN
    RAISE EXCEPTION 'No puedes archivar ni restaurar esta iniciativa.' USING ERRCODE = 'LC403';
  END IF;
  IF length(trim(coalesce(p_motivo, ''))) < 5 THEN RAISE EXCEPTION 'Indica el motivo.' USING ERRCODE = 'LC422'; END IF;
  IF p_archivar THEN
    IF i.archivada_en IS NOT NULL THEN RAISE EXCEPTION 'La iniciativa ya está archivada.' USING ERRCODE = 'LC409'; END IF;
    IF EXISTS (SELECT 1 FROM valores_impacto WHERE iniciativa_id = i.id AND estado IN ('aprobado','validado')) THEN
      RAISE EXCEPTION 'La iniciativa tiene plan aprobado o resultados validados. Cancélala: así sus importes siguen explicando la desviación.' USING ERRCODE = 'LC422';
    END IF;
    UPDATE solicitudes SET estado = 'anulada', resuelto_en = now(), motivo_resolucion = 'Iniciativa archivada' WHERE iniciativa_id = i.id AND estado = 'en_revision';
    UPDATE iniciativas SET archivada_en = now(), archivada_motivo = p_motivo, version = version + 1 WHERE id = i.id;
  ELSE
    IF i.archivada_en IS NULL THEN RAISE EXCEPTION 'La iniciativa no está archivada.' USING ERRCODE = 'LC409'; END IF;
    IF EXISTS (SELECT 1 FROM lineas_impacto a JOIN lineas_impacto b ON b.clave_atribucion = a.clave_atribucion AND b.iniciativa_id <> a.iniciativa_id AND b.activa
                 JOIN iniciativas o ON o.id = b.iniciativa_id AND o.archivada_en IS NULL AND o.situacion <> 'cancelada'
                WHERE a.iniciativa_id = i.id AND a.activa) THEN
      RAISE EXCEPTION 'Otra iniciativa ya usa la misma clave de atribución. Resuelve el reparto antes de restaurar.' USING ERRCODE = 'LC422';
    END IF;
    UPDATE iniciativas SET archivada_en = NULL, archivada_motivo = NULL, version = version + 1 WHERE id = i.id;
  END IF;
  INSERT INTO etapas_historial (iniciativa_id, etapa_antes, etapa, situacion, motivo, usuario_id)
  VALUES (i.id, i.etapa, i.etapa, CASE WHEN p_archivar THEN 'archivada' ELSE i.situacion END, p_motivo, usuario_actual());
END $$;

CREATE FUNCTION app.revisar_evidencia(p_evidencia uuid, p_estado text, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE e evidencias; i iniciativas; v_roles text[];
BEGIN
  SELECT * INTO e FROM evidencias WHERE id = p_evidencia FOR UPDATE;
  SELECT * INTO i FROM iniciativas WHERE id = e.iniciativa_id;
  v_roles := CASE WHEN e.tipo IN ('caso','real','continuidad','comprobante') AND i.tipo_beneficio <> 'no_financiero' THEN ARRAY['finanzas'] ELSE ARRAY['lider_frente','transformacion'] END;
  IF e.id IS NULL OR NOT tiene_rol(v_roles, i.programa_id, i.frente_id) THEN
    RAISE EXCEPTION 'No tienes facultades para revisar esta evidencia.' USING ERRCODE = 'LC403';
  END IF;
  IF usuario_actual() = e.subido_por THEN
    RAISE EXCEPTION 'Quien aporta una evidencia no puede aceptarla.' USING ERRCODE = 'LC403';
  END IF;
  IF p_estado = 'rechazada' AND length(trim(coalesce(p_motivo, ''))) < 5 THEN RAISE EXCEPTION 'Explica el motivo.' USING ERRCODE = 'LC422'; END IF;
  UPDATE evidencias SET estado = p_estado, motivo = p_motivo, revisado_por = usuario_actual(), revisado_en = now() WHERE id = e.id;
  IF p_estado = 'rechazada' THEN
    PERFORM avisar(e.subido_por, 'devolucion', i.codigo || ' · Evidencia rechazada', p_motivo, '/libro/iniciativas?ficha=' || i.codigo || '&seccion=evidencias', 'evidencia-' || e.id || '-' || extract(epoch FROM now()));
  END IF;
END $$;

CREATE FUNCTION app.confirmar_reglas(p_reglas uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE r reglas;
BEGIN
  IF NOT tiene_rol(ARRAY['finanzas'], NULL, NULL) THEN RAISE EXCEPTION 'Solo Finanzas con alcance de Grupo confirma las reglas.' USING ERRCODE = 'LC403'; END IF;
  SELECT * INTO r FROM reglas WHERE id = p_reglas FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'No se encuentra la propuesta.' USING ERRCODE = 'LC404'; END IF;
  IF r.confirmada_en IS NOT NULL THEN RAISE EXCEPTION 'La propuesta ya está confirmada.' USING ERRCODE = 'LC409'; END IF;
  IF r.creado_por = usuario_actual() THEN RAISE EXCEPTION 'Quien propone las reglas no puede confirmarlas.' USING ERRCODE = 'LC403'; END IF;
  UPDATE reglas SET confirmada_por = usuario_actual(), confirmada_en = now() WHERE id = r.id;
END $$;

CREATE FUNCTION app.posibles_solapamientos(p_iniciativa uuid) RETURNS TABLE (codigo text, titulo text, clave text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT DISTINCT o.codigo, CASE WHEN o.id IN (SELECT iniciativas_visibles()) THEN o.titulo ELSE 'Iniciativa de otro ámbito' END, b.clave_atribucion
    FROM lineas_impacto a JOIN iniciativas i ON i.id = a.iniciativa_id
    JOIN lineas_impacto b ON b.concepto = a.concepto AND b.iniciativa_id <> a.iniciativa_id AND b.activa
         AND b.centro_id IS NOT DISTINCT FROM a.centro_id AND b.cuenta_id IS NOT DISTINCT FROM a.cuenta_id
    JOIN iniciativas o ON o.id = b.iniciativa_id AND o.archivada_en IS NULL AND o.situacion <> 'cancelada'
         AND o.marca_id IS NOT DISTINCT FROM i.marca_id AND o.canal_id IS NOT DISTINCT FROM i.canal_id
   -- Sin ninguna dimensión informada no hay base para sospechar que se trate del mismo beneficio.
   WHERE a.iniciativa_id = p_iniciativa AND a.activa AND p_iniciativa IN (SELECT iniciativas_visibles())
     AND coalesce(a.centro_id, a.cuenta_id, i.marca_id, i.canal_id) IS NOT NULL
$$;

-- ----------------------------------------------- Seguimiento, reuniones, cortes
CREATE FUNCTION app.dependencia_antes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF (SELECT count(*) FROM hitos WHERE id IN (NEW.hito_id, NEW.predecesora_id) AND iniciativa_id = NEW.iniciativa_id) <> 2 THEN
    RAISE EXCEPTION 'Los dos hitos deben ser de la misma iniciativa.' USING ERRCODE = 'LC422';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('lacasa.hitos.' || NEW.iniciativa_id));
  IF EXISTS (WITH RECURSIVE antes(id) AS (
               SELECT predecesora_id FROM hitos_dependencias WHERE hito_id = NEW.predecesora_id
               UNION SELECT d.predecesora_id FROM hitos_dependencias d JOIN antes a ON d.hito_id = a.id)
             SELECT 1 FROM antes WHERE id = NEW.hito_id) THEN
    RAISE EXCEPTION 'La dependencia crearía un ciclo entre hitos.' USING ERRCODE = 'LC422';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER b_dependencia BEFORE INSERT ON app.hitos_dependencias FOR EACH ROW EXECUTE FUNCTION app.dependencia_antes();

CREATE FUNCTION app.reunion_antes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.estado = 'cerrada' THEN
    RAISE EXCEPTION 'La reunión está cerrada y su acta no se modifica.' USING ERRCODE = 'LC422';
  END IF;
  IF NEW.frente_id IS NOT NULL THEN SELECT programa_id INTO NEW.programa_id FROM frentes WHERE id = NEW.frente_id; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER b_reunion BEFORE INSERT OR UPDATE ON app.reuniones FOR EACH ROW EXECUTE FUNCTION app.reunion_antes();

CREATE FUNCTION app.registrar_corte(p_tipo text, p_fecha date, p_ejercicio integer, p_reunion uuid, p_ultimo integer, p_detalle jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  IF p_tipo = 'semanal' AND current_setting('role', true) IS DISTINCT FROM 'lacasa_tareas' THEN
    RAISE EXCEPTION 'El corte semanal lo genera la tarea programada.' USING ERRCODE = 'LC403';
  END IF;
  IF p_tipo = 'reunion' AND NOT EXISTS (SELECT 1 FROM reuniones r WHERE r.id = p_reunion AND r.estado = 'preparacion' AND tiene_rol(ARRAY['transformacion','lider_frente'], r.programa_id, r.frente_id)) THEN
    RAISE EXCEPTION 'No puedes cerrar esta reunión.' USING ERRCODE = 'LC403';
  END IF;
  INSERT INTO cortes (tipo, fecha, ejercicio, reunion_id, ultimo_mes_cerrado) VALUES (p_tipo, p_fecha, p_ejercicio, p_reunion, p_ultimo)
  ON CONFLICT DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN RETURN NULL; END IF;
  INSERT INTO cortes_detalle (corte_id, iniciativa_id, codigo, titulo, programa_id, frente_id, responsable_id, etapa, situacion, estado_semanal, valor_etapa_cts, plan_anual_cts, plan_acum_cts, real_acum_cts, prevision_cts, riesgo_cts)
  SELECT v_id, d.iniciativa_id, d.codigo, d.titulo, d.programa_id, d.frente_id, d.responsable_id, d.etapa, d.situacion, d.estado_semanal, d.valor_etapa_cts, d.plan_anual_cts, d.plan_acum_cts, d.real_acum_cts, d.prevision_cts, d.riesgo_cts
    FROM jsonb_populate_recordset(NULL::cortes_detalle, p_detalle) d;
  RETURN v_id;
END $$;

-- ------------------------------------------------ Bajas y reasignación de trabajo
CREATE FUNCTION app.trabajo_de(p_usuario uuid) RETURNS TABLE (tipo text, id uuid, codigo text, titulo text, papel text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF NOT (es_admin() OR tiene_rol(ARRAY['transformacion'], NULL, NULL)) THEN RAISE EXCEPTION 'Sin permiso.' USING ERRCODE = 'LC403'; END IF;
  RETURN QUERY
  SELECT 'iniciativa', i.id, i.codigo, i.titulo, x.papel FROM iniciativas i
    CROSS JOIN LATERAL (VALUES ('Responsable', i.responsable_id), ('Suplente', i.suplente_id), ('Patrocinador', i.patrocinador_id), ('Sostenimiento', i.sostenimiento_id)) x(papel, persona)
   WHERE x.persona = p_usuario AND i.archivada_en IS NULL AND i.situacion <> 'cancelada'
  UNION ALL SELECT 'hito', h.id, i.codigo, h.titulo, 'Responsable del hito' FROM hitos h JOIN iniciativas i ON i.id = h.iniciativa_id
   WHERE h.responsable_id = p_usuario AND h.fecha_real IS NULL AND h.eliminado_en IS NULL AND i.archivada_en IS NULL
  UNION ALL SELECT 'accion', a.id, i.codigo, a.titulo, 'Responsable de la acción' FROM acciones a LEFT JOIN iniciativas i ON i.id = a.iniciativa_id
   WHERE a.responsable_id = p_usuario AND a.estado IN ('pendiente','en_curso')
  UNION ALL SELECT 'riesgo', r.id, i.codigo, r.titulo, 'Responsable del riesgo' FROM riesgos r JOIN iniciativas i ON i.id = r.iniciativa_id
   WHERE r.responsable_id = p_usuario AND r.estado = 'abierto' AND i.archivada_en IS NULL
  UNION ALL SELECT 'decision', d.id, i.codigo, d.decision, 'Debe decidir' FROM decisiones d LEFT JOIN iniciativas i ON i.id = d.iniciativa_id
   WHERE d.decisor_id = p_usuario AND d.estado = 'pendiente';
END $$;

CREATE FUNCTION app.reasignar_trabajo(p_de uuid, p_a uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE n integer; t integer := 0;
BEGIN
  IF NOT (es_admin() OR tiene_rol(ARRAY['transformacion'], NULL, NULL)) THEN RAISE EXCEPTION 'Sin permiso.' USING ERRCODE = 'LC403'; END IF;
  IF p_de = p_a OR NOT EXISTS (SELECT 1 FROM usuarios WHERE id = p_a AND estado IN ('activo','invitado')) THEN
    RAISE EXCEPTION 'Elige una persona activa distinta.' USING ERRCODE = 'LC422';
  END IF;
  UPDATE iniciativas SET responsable_id  = CASE WHEN responsable_id = p_de THEN p_a ELSE responsable_id END,
                         suplente_id     = CASE WHEN suplente_id = p_de THEN p_a ELSE suplente_id END,
                         patrocinador_id = CASE WHEN patrocinador_id = p_de THEN p_a ELSE patrocinador_id END,
                         sostenimiento_id = CASE WHEN sostenimiento_id = p_de THEN p_a ELSE sostenimiento_id END,
                         version = version + 1
   WHERE p_de IN (responsable_id, suplente_id, patrocinador_id, sostenimiento_id) AND archivada_en IS NULL AND situacion <> 'cancelada';
  GET DIAGNOSTICS n = ROW_COUNT; t := t + n;
  UPDATE hitos SET responsable_id = p_a, version = version + 1 WHERE responsable_id = p_de AND fecha_real IS NULL AND eliminado_en IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT; t := t + n;
  UPDATE acciones SET responsable_id = p_a, version = version + 1 WHERE responsable_id = p_de AND estado IN ('pendiente','en_curso');
  GET DIAGNOSTICS n = ROW_COUNT; t := t + n;
  UPDATE riesgos SET responsable_id = p_a, version = version + 1 WHERE responsable_id = p_de AND estado = 'abierto';
  GET DIAGNOSTICS n = ROW_COUNT; t := t + n;
  UPDATE decisiones SET decisor_id = p_a, version = version + 1 WHERE decisor_id = p_de AND estado = 'pendiente';
  GET DIAGNOSTICS n = ROW_COUNT; t := t + n;
  IF t > 0 THEN PERFORM avisar(p_a, 'reasignacion', 'Tienes trabajo reasignado', t || ' elementos pasan a tu cargo.', '/paneles/mi-trabajo', 'reasignado-' || p_de || '-' || extract(epoch FROM now())); END IF;
  RETURN t;
END $$;

-- ------------------------------------------------------- Autoría y versiones
CREATE FUNCTION app.poner_autor() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.creado_por := app.usuario_actual(); NEW.creado_en := now();
  RETURN NEW;
END $$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['iniciativas','casos_negocio','hitos','indicadores','indicadores_valores','riesgos','actualizaciones','reuniones','decisiones','acciones','comentarios','objetivos','reglas']
  LOOP
    EXECUTE format('CREATE TRIGGER a_autor BEFORE INSERT ON app.%I FOR EACH ROW EXECUTE FUNCTION app.poner_autor()', t);
  END LOOP;
END $$;

-- La versión recibida debe ser exactamente la siguiente a la que vio la persona.
CREATE FUNCTION app.version_siguiente() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE v_cond text; v_sig integer; c text;
BEGIN
  FOREACH c IN ARRAY TG_ARGV LOOP
    v_cond := concat_ws(' AND ', v_cond, format('t.%I IS NOT DISTINCT FROM ($1).%I', c, c));
  END LOOP;
  EXECUTE format('SELECT coalesce(max(version), 0) + 1 FROM app.%I t WHERE %s', TG_TABLE_NAME, v_cond) INTO v_sig USING NEW;
  IF NEW.version IS NOT NULL AND NEW.version <> v_sig THEN
    RAISE EXCEPTION 'Otra persona guardó una versión posterior.' USING ERRCODE = 'LC409';
  END IF;
  NEW.version := v_sig;
  RETURN NEW;
END $$;
CREATE TRIGGER b_version BEFORE INSERT ON app.casos_negocio FOR EACH ROW EXECUTE FUNCTION app.version_siguiente('iniciativa_id');
CREATE TRIGGER b_version BEFORE INSERT ON app.actualizaciones FOR EACH ROW EXECUTE FUNCTION app.version_siguiente('iniciativa_id','semana');
CREATE TRIGGER b_version BEFORE INSERT ON app.indicadores_valores FOR EACH ROW EXECUTE FUNCTION app.version_siguiente('indicador_id','fecha');
CREATE TRIGGER b_version BEFORE INSERT ON app.objetivos FOR EACH ROW EXECUTE FUNCTION app.version_siguiente('ejercicio','ambito','programa_id','frente_id','iniciativa_id');

CREATE FUNCTION app.revisar_cierre(p_ejercicio integer, p_mes integer)
RETURNS TABLE (tipo text, iniciativa_id uuid, linea_id uuid, detalle text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT p.* FROM pendientes_cierre(p_ejercicio, p_mes) p
   WHERE tiene_rol(ARRAY['finanzas'], NULL, NULL) OR p.iniciativa_id IN (SELECT iniciativas_visibles())
$$;
CREATE FUNCTION app.lineas_cierre_visibles(p_ejercicio integer, p_mes integer)
RETURNS TABLE (linea_id uuid, iniciativa_id uuid, plan_cts bigint, valor_id uuid, real_cts bigint, declarado_id uuid, declarado_cts bigint, excepcion text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT c.* FROM lineas_cierre(p_ejercicio, p_mes) c WHERE c.iniciativa_id IN (SELECT iniciativas_visibles())
$$;

-- Accesos y cambios de credenciales: quedan en el historial sin exponer secretos.
CREATE FUNCTION app.registrar_acceso(p_usuario uuid, p_accion text, p_autor uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = app, pg_temp AS $$
  INSERT INTO auditoria (usuario_id, entidad, entidad_id, accion) VALUES (coalesce(p_autor, p_usuario), 'accesos', p_usuario::text, p_accion)
$$;
