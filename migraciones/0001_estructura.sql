-- LACASA · Oficina de Transformación
-- 0001 · Estructura de datos. No contiene ni debe contener registros de negocio.

CREATE SCHEMA IF NOT EXISTS app;

-- ---------------------------------------------------------------- Identidad
CREATE TABLE app.usuarios (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  correo         text NOT NULL CHECK (correo ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  nombre         text NOT NULL CHECK (length(trim(nombre)) > 0),
  cargo          text,
  estado         text NOT NULL DEFAULT 'invitado' CHECK (estado IN ('invitado','activo','desactivado')),
  creado_en      timestamptz NOT NULL DEFAULT now(),
  desactivado_en timestamptz,
  version        integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX usuarios_correo_unico ON app.usuarios (lower(correo));

CREATE TABLE app.credenciales (
  usuario_id           uuid PRIMARY KEY REFERENCES app.usuarios(id),
  clave_hash           text,
  mfa_secreto          text,
  mfa_activo           boolean NOT NULL DEFAULT false,
  mfa_ultimo_paso      bigint NOT NULL DEFAULT 0,
  codigos_recuperacion text[] NOT NULL DEFAULT '{}',
  actualizado_en       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.invitaciones (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id  uuid NOT NULL REFERENCES app.usuarios(id),
  tipo        text NOT NULL CHECK (tipo IN ('alta','recuperacion')),
  token_hash  text NOT NULL UNIQUE,
  caduca_en   timestamptz NOT NULL,
  usada_en    timestamptz,
  anulada_en  timestamptz,
  creada_por  uuid REFERENCES app.usuarios(id),
  creada_en   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.sesiones (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id     uuid NOT NULL REFERENCES app.usuarios(id),
  token_hash     text NOT NULL UNIQUE,
  mfa_verificado boolean NOT NULL DEFAULT false,
  agente         text,
  creada_en      timestamptz NOT NULL DEFAULT now(),
  ultima_en      timestamptz NOT NULL DEFAULT now(),
  caduca_en      timestamptz NOT NULL,
  revocada_en    timestamptz
);
CREATE INDEX sesiones_usuario ON app.sesiones (usuario_id) WHERE revocada_en IS NULL;

CREATE TABLE app.intentos_acceso (
  id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clave   text NOT NULL,
  momento timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX intentos_clave ON app.intentos_acceso (clave, momento);

-- ------------------------------------------------------------- Organización
CREATE TABLE app.organizacion (
  id           integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  nombre       text NOT NULL CHECK (length(trim(nombre)) > 0),
  ejercicio    integer NOT NULL CHECK (ejercicio BETWEEN 2000 AND 2100),
  fecha_inicio date NOT NULL,
  dia_cierre   integer NOT NULL DEFAULT 10 CHECK (dia_cierre BETWEEN 1 AND 28),
  moneda       text NOT NULL DEFAULT 'EUR' CHECK (moneda = 'EUR'),
  zona         text NOT NULL DEFAULT 'Europe/Madrid' CHECK (zona = 'Europe/Madrid'),
  pasos        jsonb NOT NULL DEFAULT '{}',
  version      integer NOT NULL DEFAULT 1
);

CREATE TABLE app.programas (
  id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo  text NOT NULL UNIQUE CHECK (length(trim(codigo)) > 0),
  nombre  text NOT NULL CHECK (length(trim(nombre)) > 0),
  activo  boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1
);

CREATE TABLE app.frentes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  programa_id uuid NOT NULL REFERENCES app.programas(id),
  nombre      text NOT NULL CHECK (length(trim(nombre)) > 0),
  activo      boolean NOT NULL DEFAULT true,
  version     integer NOT NULL DEFAULT 1,
  UNIQUE (programa_id, nombre)
);

CREATE TABLE app.catalogos (
  id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo    text NOT NULL CHECK (tipo IN ('sociedad','cuenta','centro','centro_coste','marca','canal','pais')),
  codigo  text NOT NULL CHECK (length(trim(codigo)) > 0),
  nombre  text NOT NULL CHECK (length(trim(nombre)) > 0),
  activo  boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  UNIQUE (tipo, codigo)
);

CREATE TABLE app.asignaciones (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id  uuid NOT NULL REFERENCES app.usuarios(id),
  rol         text NOT NULL CHECK (rol IN ('administrador','direccion','transformacion','finanzas','lider_frente','responsable','consulta')),
  programa_id uuid REFERENCES app.programas(id),
  frente_id   uuid REFERENCES app.frentes(id),
  creado_por  uuid REFERENCES app.usuarios(id),
  creado_en   timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT (programa_id IS NOT NULL AND frente_id IS NOT NULL)),
  CHECK (rol <> 'administrador' OR (programa_id IS NULL AND frente_id IS NULL)),
  UNIQUE NULLS NOT DISTINCT (usuario_id, rol, programa_id, frente_id)
);

CREATE TABLE app.suplencias (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titular_id  uuid NOT NULL REFERENCES app.usuarios(id),
  suplente_id uuid NOT NULL REFERENCES app.usuarios(id),
  desde       date NOT NULL,
  hasta       date NOT NULL,
  motivo      text NOT NULL CHECK (length(trim(motivo)) > 0),
  revocada_en timestamptz,
  creado_por  uuid REFERENCES app.usuarios(id),
  creado_en   timestamptz NOT NULL DEFAULT now(),
  CHECK (titular_id <> suplente_id),
  CHECK (hasta >= desde)
);

CREATE TABLE app.reglas (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero         integer GENERATED ALWAYS AS IDENTITY,
  vigente_desde  date NOT NULL,
  contenido      jsonb NOT NULL,
  motivo         text NOT NULL CHECK (length(trim(motivo)) > 0),
  creado_por     uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en      timestamptz NOT NULL DEFAULT now(),
  confirmada_por uuid REFERENCES app.usuarios(id),
  confirmada_en  timestamptz
);

-- -------------------------------------------------------------- Iniciativas
CREATE SEQUENCE app.secuencia_iniciativa;

CREATE TABLE app.iniciativas (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo              text NOT NULL UNIQUE,
  referencia_externa  text UNIQUE,
  titulo              text NOT NULL CHECK (length(trim(titulo)) BETWEEN 3 AND 200),
  problema            text,
  propuesta           text,
  alcance             text,
  exclusiones         text,
  resultado_esperado  text,
  apoyo_requerido     text,
  indicador_inicial   text,
  dependencias        text,
  programa_id         uuid NOT NULL REFERENCES app.programas(id),
  frente_id           uuid NOT NULL REFERENCES app.frentes(id),
  pais_id             uuid REFERENCES app.catalogos(id),
  centro_id           uuid REFERENCES app.catalogos(id),
  marca_id            uuid REFERENCES app.catalogos(id),
  canal_id            uuid REFERENCES app.catalogos(id),
  etiquetas           text[] NOT NULL DEFAULT '{}',
  tipo_beneficio      text NOT NULL DEFAULT 'recurrente' CHECK (tipo_beneficio IN ('recurrente','puntual','no_financiero')),
  proponente_id       uuid NOT NULL REFERENCES app.usuarios(id),
  patrocinador_id     uuid REFERENCES app.usuarios(id),
  responsable_id      uuid REFERENCES app.usuarios(id),
  suplente_id         uuid REFERENCES app.usuarios(id),
  sostenimiento_id    uuid REFERENCES app.usuarios(id),
  fecha_analisis      date,
  fecha_inicio        date,
  fecha_fin           date,
  estimacion_cts      bigint,
  etapa               integer NOT NULL DEFAULT 0 CHECK (etapa BETWEEN 0 AND 5),
  situacion           text NOT NULL DEFAULT 'activa' CHECK (situacion IN ('activa','pausada','cancelada')),
  cancelada_en        date,
  archivada_en        timestamptz,
  archivada_motivo    text,
  origen_duplicado    uuid REFERENCES app.iniciativas(id),
  creado_por          uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en           timestamptz NOT NULL DEFAULT now(),
  actualizado_en      timestamptz NOT NULL DEFAULT now(),
  version             integer NOT NULL DEFAULT 1,
  version_contenido   integer NOT NULL DEFAULT 1,
  CHECK (fecha_fin IS NULL OR fecha_inicio IS NULL OR fecha_fin >= fecha_inicio)
);
CREATE INDEX iniciativas_frente ON app.iniciativas (frente_id);
CREATE INDEX iniciativas_responsable ON app.iniciativas (responsable_id);

CREATE TABLE app.etapas_historial (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  iniciativa_id uuid NOT NULL REFERENCES app.iniciativas(id),
  etapa_antes   integer,
  etapa         integer NOT NULL,
  situacion     text NOT NULL,
  motivo        text,
  usuario_id    uuid REFERENCES app.usuarios(id),
  momento       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX etapas_historial_iniciativa ON app.etapas_historial (iniciativa_id, momento);

CREATE TABLE app.casos_negocio (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iniciativa_id       uuid NOT NULL REFERENCES app.iniciativas(id),
  version             integer NOT NULL,
  linea_base          text,
  fuente              text,
  periodo_referencia  text,
  hipotesis           text,
  plantilla           text CHECK (plantilla IN ('volumen_margen','precio_neto','merma','compras','manual')),
  parametros          jsonb NOT NULL DEFAULT '{}',
  estacional          boolean NOT NULL DEFAULT false,
  estacionalidad      text,
  efecto_mix          text,
  canibalizacion      text,
  canibalizacion_cts  bigint,
  costes_adicionales_cts bigint,
  coste_implantacion_cts bigint,
  impacto_neto_cts    bigint,
  solapamientos       text,
  solapamientos_revisados boolean NOT NULL DEFAULT false,
  motivo              text,
  creado_por          uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (iniciativa_id, version)
);

-- ------------------------------------------------------------- Evidencias
CREATE TABLE app.evidencias (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iniciativa_id  uuid NOT NULL REFERENCES app.iniciativas(id),
  tipo           text NOT NULL CHECK (tipo IN ('caso','hito','real','continuidad','comprobante','indicador','otro')),
  hito_id        uuid,
  nombre         text NOT NULL,
  descripcion    text,
  clave_almacen  text NOT NULL UNIQUE,
  tipo_mime      text NOT NULL,
  tamano         bigint NOT NULL CHECK (tamano > 0),
  sha256         text NOT NULL,
  estado         text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','aceptada','rechazada')),
  motivo         text,
  subido_por     uuid NOT NULL REFERENCES app.usuarios(id),
  subido_en      timestamptz NOT NULL DEFAULT now(),
  revisado_por   uuid REFERENCES app.usuarios(id),
  revisado_en    timestamptz
);
CREATE INDEX evidencias_iniciativa ON app.evidencias (iniciativa_id);

-- --------------------------------------------------- Impactos (modelo mensual)
CREATE TABLE app.lineas_impacto (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iniciativa_id    uuid NOT NULL REFERENCES app.iniciativas(id),
  concepto         text NOT NULL CHECK (concepto IN ('ventas_netas','margen_incremental','ahorro_operativo','coste_operativo','efecto_puntual','coste_implantacion','inversion','capital_circulante','caja')),
  descripcion      text,
  centro_id        uuid REFERENCES app.catalogos(id),
  sociedad_id      uuid REFERENCES app.catalogos(id),
  cuenta_id        uuid REFERENCES app.catalogos(id),
  centro_coste_id  uuid REFERENCES app.catalogos(id),
  clave_atribucion text,
  en_ebitda        boolean,
  clasificado_por  uuid REFERENCES app.usuarios(id),
  activa           boolean NOT NULL DEFAULT true,
  creado_por       uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en        timestamptz NOT NULL DEFAULT now(),
  version          integer NOT NULL DEFAULT 1
);
CREATE INDEX lineas_iniciativa ON app.lineas_impacto (iniciativa_id);
CREATE INDEX lineas_clave ON app.lineas_impacto (upper(clave_atribucion)) WHERE activa;
CREATE UNIQUE INDEX lineas_unicas ON app.lineas_impacto (iniciativa_id, concepto, centro_id, sociedad_id, cuenta_id, centro_coste_id, upper(clave_atribucion)) NULLS NOT DISTINCT WHERE activa;

CREATE TABLE app.valores_impacto (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  linea_id          uuid NOT NULL REFERENCES app.lineas_impacto(id),
  iniciativa_id     uuid NOT NULL REFERENCES app.iniciativas(id),
  ejercicio         integer NOT NULL CHECK (ejercicio BETWEEN 2000 AND 2100),
  mes               integer NOT NULL CHECK (mes BETWEEN 1 AND 12),
  escenario         text NOT NULL CHECK (escenario IN ('plan','prevision','real')),
  version           integer NOT NULL,
  importe_cts       bigint,
  unidad            text NOT NULL DEFAULT 'EUR' CHECK (unidad = 'EUR'),
  estado            text NOT NULL CHECK (estado IN ('borrador','aprobado','vigente','declarado','validado','devuelto')),
  motivo            text,
  referencia_origen text,
  evidencia_id      uuid REFERENCES app.evidencias(id),
  fecha_corte       date NOT NULL,
  rectificacion     boolean NOT NULL DEFAULT false,
  creado_por        uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en         timestamptz NOT NULL DEFAULT now(),
  resuelto_por      uuid REFERENCES app.usuarios(id),
  resuelto_en       timestamptz,
  motivo_resolucion text,
  UNIQUE (linea_id, ejercicio, mes, escenario, version),
  CHECK ((escenario = 'plan' AND estado IN ('borrador','aprobado'))
      OR (escenario = 'prevision' AND estado = 'vigente')
      OR (escenario = 'real' AND estado IN ('declarado','validado','devuelto'))),
  CHECK (escenario <> 'real' OR importe_cts IS NOT NULL)
);
CREATE INDEX valores_iniciativa ON app.valores_impacto (iniciativa_id, ejercicio, escenario);
CREATE INDEX valores_periodo ON app.valores_impacto (ejercicio, mes, escenario, estado);

CREATE TABLE app.repartos (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  linea_id          uuid NOT NULL REFERENCES app.lineas_impacto(id),
  iniciativa_id     uuid NOT NULL REFERENCES app.iniciativas(id),
  desde_ejercicio   integer NOT NULL,
  desde_mes         integer NOT NULL CHECK (desde_mes BETWEEN 1 AND 12),
  estado            text NOT NULL DEFAULT 'propuesto' CHECK (estado IN ('propuesto','aprobado','devuelto')),
  motivo            text NOT NULL CHECK (length(trim(motivo)) > 0),
  propuesto_por     uuid NOT NULL REFERENCES app.usuarios(id),
  propuesto_en      timestamptz NOT NULL DEFAULT now(),
  resuelto_por      uuid REFERENCES app.usuarios(id),
  resuelto_en       timestamptz,
  motivo_resolucion text
);
CREATE TABLE app.repartos_detalle (
  reparto_id    uuid NOT NULL REFERENCES app.repartos(id),
  iniciativa_id uuid NOT NULL REFERENCES app.iniciativas(id),
  porcentaje_pb integer NOT NULL CHECK (porcentaje_pb BETWEEN 1 AND 10000),
  orden         integer NOT NULL,
  PRIMARY KEY (reparto_id, iniciativa_id),
  UNIQUE (reparto_id, orden)
);

CREATE TABLE app.objetivos (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ejercicio     integer NOT NULL CHECK (ejercicio BETWEEN 2000 AND 2100),
  ambito        text NOT NULL CHECK (ambito IN ('grupo','programa','frente','iniciativa')),
  programa_id   uuid REFERENCES app.programas(id),
  frente_id     uuid REFERENCES app.frentes(id),
  iniciativa_id uuid REFERENCES app.iniciativas(id),
  importe_cts   bigint,
  version       integer NOT NULL,
  vigente_desde date NOT NULL,
  motivo        text NOT NULL CHECK (length(trim(motivo)) > 0),
  creado_por    uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en     timestamptz NOT NULL DEFAULT now(),
  CHECK ((ambito = 'grupo'      AND programa_id IS NULL AND frente_id IS NULL AND iniciativa_id IS NULL)
      OR (ambito = 'programa'   AND programa_id IS NOT NULL AND frente_id IS NULL AND iniciativa_id IS NULL)
      OR (ambito = 'frente'     AND programa_id IS NOT NULL AND frente_id IS NOT NULL AND iniciativa_id IS NULL)
      OR (ambito = 'iniciativa' AND iniciativa_id IS NOT NULL)),
  UNIQUE NULLS NOT DISTINCT (ejercicio, ambito, programa_id, frente_id, iniciativa_id, version)
);

-- -------------------------------------------------------- Cierres mensuales
CREATE TABLE app.periodos (
  ejercicio   integer NOT NULL CHECK (ejercicio BETWEEN 2000 AND 2100),
  mes         integer NOT NULL CHECK (mes BETWEEN 1 AND 12),
  estado      text NOT NULL DEFAULT 'abierto' CHECK (estado IN ('abierto','cerrado')),
  cerrado_por uuid REFERENCES app.usuarios(id),
  cerrado_en  timestamptz,
  PRIMARY KEY (ejercicio, mes)
);
CREATE TABLE app.cierres (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ejercicio  integer NOT NULL,
  mes        integer NOT NULL,
  version    integer NOT NULL,
  motivo     text,
  creado_por uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (ejercicio, mes) REFERENCES app.periodos (ejercicio, mes),
  UNIQUE (ejercicio, mes, version)
);
CREATE TABLE app.cierres_detalle (
  cierre_id     uuid NOT NULL REFERENCES app.cierres(id),
  linea_id      uuid NOT NULL REFERENCES app.lineas_impacto(id),
  iniciativa_id uuid NOT NULL REFERENCES app.iniciativas(id),
  valor_id      uuid REFERENCES app.valores_impacto(id),
  plan_cts      bigint,
  real_cts      bigint,
  excepcion     text,
  PRIMARY KEY (cierre_id, linea_id)
);
CREATE TABLE app.excepciones_cierre (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ejercicio     integer NOT NULL,
  mes           integer NOT NULL CHECK (mes BETWEEN 1 AND 12),
  linea_id      uuid NOT NULL REFERENCES app.lineas_impacto(id),
  iniciativa_id uuid NOT NULL REFERENCES app.iniciativas(id),
  motivo        text NOT NULL CHECK (length(trim(motivo)) >= 5),
  creado_por    uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ejercicio, mes, linea_id)
);
CREATE TABLE app.conciliaciones (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ejercicio          integer NOT NULL,
  mes                integer NOT NULL CHECK (mes BETWEEN 1 AND 12),
  sociedad_id        uuid REFERENCES app.catalogos(id),
  centro_coste_id    uuid REFERENCES app.catalogos(id),
  cuenta_id          uuid REFERENCES app.catalogos(id),
  concepto           text NOT NULL,
  importe_fuente_cts bigint NOT NULL,
  referencia         text NOT NULL CHECK (length(trim(referencia)) > 0),
  explicacion        text,
  version            integer NOT NULL DEFAULT 1,
  creado_por         uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en          timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (ejercicio, mes, sociedad_id, centro_coste_id, cuenta_id, concepto)
);

-- --------------------------------------------------- Seguimiento operativo
CREATE TABLE app.hitos (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iniciativa_id      uuid NOT NULL REFERENCES app.iniciativas(id),
  referencia_externa text,
  titulo             text NOT NULL CHECK (length(trim(titulo)) > 0),
  fecha_inicio       date,
  fecha_comprometida date,
  fecha_prevista     date,
  fecha_real         date,
  responsable_id     uuid REFERENCES app.usuarios(id),
  peso               numeric(6,2) CHECK (peso IS NULL OR peso >= 0),
  critico            boolean NOT NULL DEFAULT false,
  imprescindible     boolean NOT NULL DEFAULT true,
  avance             integer NOT NULL DEFAULT 0 CHECK (avance BETWEEN 0 AND 100),
  eliminado_en       timestamptz,
  creado_por         uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en          timestamptz NOT NULL DEFAULT now(),
  version            integer NOT NULL DEFAULT 1,
  UNIQUE (iniciativa_id, referencia_externa),
  CHECK (fecha_real IS NULL OR avance = 100)
);
CREATE INDEX hitos_iniciativa ON app.hitos (iniciativa_id);
ALTER TABLE app.evidencias ADD CONSTRAINT evidencias_hito FOREIGN KEY (hito_id) REFERENCES app.hitos(id);

CREATE TABLE app.hitos_dependencias (
  hito_id        uuid NOT NULL REFERENCES app.hitos(id),
  predecesora_id uuid NOT NULL REFERENCES app.hitos(id),
  iniciativa_id  uuid NOT NULL REFERENCES app.iniciativas(id),
  PRIMARY KEY (hito_id, predecesora_id),
  CHECK (hito_id <> predecesora_id)
);

CREATE TABLE app.indicadores (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iniciativa_id uuid NOT NULL REFERENCES app.iniciativas(id),
  nombre        text NOT NULL CHECK (length(trim(nombre)) > 0),
  tipo          text NOT NULL DEFAULT 'otro' CHECK (tipo IN ('distribucion_numerica','margen_kilo','merma','oee','otif','dias_inventario','otro')),
  unidad        text NOT NULL,
  origen        text,
  frecuencia    text NOT NULL DEFAULT 'mensual' CHECK (frecuencia IN ('semanal','mensual','trimestral')),
  sentido       text NOT NULL CHECK (sentido IN ('subir','bajar')),
  base          numeric(18,4),
  objetivo      numeric(18,4),
  eliminado_en  timestamptz,
  creado_por    uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en     timestamptz NOT NULL DEFAULT now(),
  version       integer NOT NULL DEFAULT 1
);
CREATE INDEX indicadores_iniciativa ON app.indicadores (iniciativa_id);
CREATE TABLE app.indicadores_valores (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  indicador_id  uuid NOT NULL REFERENCES app.indicadores(id),
  iniciativa_id uuid NOT NULL REFERENCES app.iniciativas(id),
  fecha         date NOT NULL,
  valor         numeric(18,4) NOT NULL,
  version       integer NOT NULL,
  nota          text,
  creado_por    uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (indicador_id, fecha, version)
);

CREATE TABLE app.riesgos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iniciativa_id  uuid NOT NULL REFERENCES app.iniciativas(id),
  tipo           text NOT NULL DEFAULT 'riesgo' CHECK (tipo IN ('riesgo','bloqueo','dependencia')),
  titulo         text NOT NULL CHECK (length(trim(titulo)) > 0),
  probabilidad   integer NOT NULL DEFAULT 3 CHECK (probabilidad BETWEEN 1 AND 5),
  impacto        integer NOT NULL DEFAULT 3 CHECK (impacto BETWEEN 1 AND 5),
  expuesto_cts   bigint,
  mitigacion     text,
  responsable_id uuid REFERENCES app.usuarios(id),
  fecha_limite   date,
  estado         text NOT NULL DEFAULT 'abierto' CHECK (estado IN ('abierto','mitigado','cerrado')),
  creado_por     uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en      timestamptz NOT NULL DEFAULT now(),
  version        integer NOT NULL DEFAULT 1
);
CREATE INDEX riesgos_iniciativa ON app.riesgos (iniciativa_id);

CREATE TABLE app.actualizaciones (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iniciativa_id         uuid NOT NULL REFERENCES app.iniciativas(id),
  semana                date NOT NULL CHECK (extract(isodow FROM semana) = 1),
  version               integer NOT NULL,
  estado                text NOT NULL CHECK (estado IN ('verde','ambar','rojo')),
  logros                text NOT NULL CHECK (length(trim(logros)) > 0),
  proxima_accion        text NOT NULL CHECK (length(trim(proxima_accion)) > 0),
  bloqueo               text,
  decision_solicitada   text,
  decisor_id            uuid REFERENCES app.usuarios(id),
  fecha_limite          date,
  expuesto_cts          bigint,
  prevision_antes_cts   bigint,
  prevision_despues_cts bigint,
  prevision_motivo      text,
  creado_por            uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (iniciativa_id, semana, version),
  CHECK (decision_solicitada IS NULL OR (decisor_id IS NOT NULL AND fecha_limite IS NOT NULL))
);

CREATE TABLE app.reuniones (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  programa_id uuid REFERENCES app.programas(id),
  frente_id   uuid REFERENCES app.frentes(id),
  fecha       date NOT NULL,
  titulo      text NOT NULL,
  estado      text NOT NULL DEFAULT 'preparacion' CHECK (estado IN ('preparacion','cerrada')),
  notas       text,
  acta        jsonb,
  corte_id    uuid,
  creado_por  uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en   timestamptz NOT NULL DEFAULT now(),
  cerrada_por uuid REFERENCES app.usuarios(id),
  cerrada_en  timestamptz,
  version     integer NOT NULL DEFAULT 1
);

CREATE TABLE app.decisiones (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iniciativa_id    uuid REFERENCES app.iniciativas(id),
  programa_id      uuid REFERENCES app.programas(id),
  frente_id        uuid REFERENCES app.frentes(id),
  actualizacion_id uuid REFERENCES app.actualizaciones(id),
  causa            text NOT NULL CHECK (length(trim(causa)) > 0),
  decision         text NOT NULL CHECK (length(trim(decision)) > 0),
  decisor_id       uuid NOT NULL REFERENCES app.usuarios(id),
  fecha_limite     date NOT NULL,
  expuesto_cts     bigint,
  estado           text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','tomada','descartada')),
  resolucion       text,
  reunion_id       uuid REFERENCES app.reuniones(id),
  resuelta_por     uuid REFERENCES app.usuarios(id),
  resuelta_en      timestamptz,
  creado_por       uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en        timestamptz NOT NULL DEFAULT now(),
  version          integer NOT NULL DEFAULT 1,
  CHECK (estado = 'pendiente' OR resolucion IS NOT NULL)
);

CREATE TABLE app.acciones (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iniciativa_id  uuid REFERENCES app.iniciativas(id),
  programa_id    uuid REFERENCES app.programas(id),
  frente_id      uuid REFERENCES app.frentes(id),
  hito_id        uuid REFERENCES app.hitos(id),
  decision_id    uuid REFERENCES app.decisiones(id),
  reunion_id     uuid REFERENCES app.reuniones(id),
  titulo         text NOT NULL CHECK (length(trim(titulo)) > 0),
  responsable_id uuid NOT NULL REFERENCES app.usuarios(id),
  fecha          date NOT NULL,
  estado         text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','en_curso','completada','cancelada')),
  comentario     text,
  creado_por     uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en      timestamptz NOT NULL DEFAULT now(),
  version        integer NOT NULL DEFAULT 1
);
CREATE INDEX acciones_iniciativa ON app.acciones (iniciativa_id);
CREATE INDEX acciones_responsable ON app.acciones (responsable_id) WHERE estado IN ('pendiente','en_curso');

CREATE TABLE app.reuniones_acciones (
  reunion_id uuid NOT NULL REFERENCES app.reuniones(id),
  accion_id  uuid NOT NULL REFERENCES app.acciones(id),
  arrastrada boolean NOT NULL DEFAULT false,
  PRIMARY KEY (reunion_id, accion_id)
);

CREATE TABLE app.comentarios (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iniciativa_id uuid NOT NULL REFERENCES app.iniciativas(id),
  texto         text NOT NULL CHECK (length(trim(texto)) BETWEEN 1 AND 4000),
  creado_por    uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en     timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------- Solicitudes y aprobaciones
CREATE TABLE app.solicitudes (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iniciativa_id        uuid NOT NULL REFERENCES app.iniciativas(id),
  tipo                 text NOT NULL CHECK (tipo IN ('etapa','plan','situacion')),
  etapa_destino        integer CHECK (etapa_destino BETWEEN 0 AND 5),
  accion               text CHECK (accion IN ('pausar','cancelar','reabrir','retroceder')),
  version_contenido    integer NOT NULL,
  firmas_requeridas    text[] NOT NULL CHECK (cardinality(firmas_requeridas) > 0),
  estado               text NOT NULL DEFAULT 'en_revision' CHECK (estado IN ('en_revision','aprobada','devuelta','anulada')),
  motivo               text,
  instantanea          jsonb NOT NULL DEFAULT '{}',
  requisitos_devueltos text[] NOT NULL DEFAULT '{}',
  motivo_resolucion    text,
  solicitante_id       uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en            timestamptz NOT NULL DEFAULT now(),
  resuelto_en          timestamptz,
  CHECK (tipo <> 'etapa' OR etapa_destino BETWEEN 1 AND 5),
  CHECK (tipo <> 'situacion' OR (accion IS NOT NULL AND length(trim(motivo)) > 0)),
  CHECK (accion IS DISTINCT FROM 'retroceder' OR etapa_destino IS NOT NULL)
);
CREATE UNIQUE INDEX solicitudes_una_abierta ON app.solicitudes (iniciativa_id, tipo) WHERE estado = 'en_revision';

CREATE TABLE app.firmas (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  solicitud_id   uuid NOT NULL REFERENCES app.solicitudes(id),
  iniciativa_id  uuid NOT NULL REFERENCES app.iniciativas(id),
  rol            text NOT NULL,
  usuario_id     uuid NOT NULL REFERENCES app.usuarios(id),
  en_nombre_de   uuid REFERENCES app.usuarios(id),
  decision       text NOT NULL CHECK (decision IN ('aprobada','devuelta')),
  motivo         text,
  confirmaciones text[] NOT NULL DEFAULT '{}',
  version_contenido integer NOT NULL,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (solicitud_id, rol),
  UNIQUE (solicitud_id, usuario_id),
  CHECK (decision <> 'devuelta' OR length(trim(motivo)) >= 5)
);

-- ------------------------------------------------------- Cortes históricos
CREATE TABLE app.cortes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo        text NOT NULL CHECK (tipo IN ('semanal','reunion')),
  fecha       date NOT NULL,
  ejercicio   integer NOT NULL,
  reunion_id  uuid REFERENCES app.reuniones(id),
  ultimo_mes_cerrado integer NOT NULL DEFAULT 0,
  creado_en   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX cortes_semanal_unico ON app.cortes (fecha) WHERE tipo = 'semanal';
ALTER TABLE app.reuniones ADD CONSTRAINT reuniones_corte FOREIGN KEY (corte_id) REFERENCES app.cortes(id);
CREATE TABLE app.cortes_detalle (
  corte_id          uuid NOT NULL REFERENCES app.cortes(id),
  iniciativa_id     uuid NOT NULL REFERENCES app.iniciativas(id),
  codigo            text NOT NULL,
  titulo            text NOT NULL,
  programa_id       uuid NOT NULL,
  frente_id         uuid NOT NULL,
  responsable_id    uuid,
  etapa             integer NOT NULL,
  situacion         text NOT NULL,
  estado_semanal    text NOT NULL,
  valor_etapa_cts   bigint,
  plan_anual_cts    bigint,
  plan_acum_cts     bigint,
  real_acum_cts     bigint,
  prevision_cts     bigint,
  riesgo_cts        bigint,
  PRIMARY KEY (corte_id, iniciativa_id)
);

-- --------------------------------------------- Preferencias, avisos y soporte
CREATE TABLE app.vistas (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id    uuid NOT NULL REFERENCES app.usuarios(id),
  ambito        text NOT NULL,
  nombre        text NOT NULL CHECK (length(trim(nombre)) BETWEEN 1 AND 80),
  compartida    boolean NOT NULL DEFAULT false,
  configuracion jsonb NOT NULL,
  creado_en     timestamptz NOT NULL DEFAULT now(),
  version       integer NOT NULL DEFAULT 1,
  UNIQUE (usuario_id, ambito, nombre)
);
CREATE TABLE app.preferencias (
  usuario_id uuid NOT NULL REFERENCES app.usuarios(id),
  clave      text NOT NULL,
  valor      jsonb NOT NULL,
  PRIMARY KEY (usuario_id, clave)
);
CREATE TABLE app.avisos (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id uuid NOT NULL REFERENCES app.usuarios(id),
  tipo       text NOT NULL,
  titulo     text NOT NULL,
  cuerpo     text,
  enlace     text,
  clave      text,
  creado_en  timestamptz NOT NULL DEFAULT now(),
  leido_en   timestamptz,
  UNIQUE (usuario_id, clave)
);
CREATE INDEX avisos_usuario ON app.avisos (usuario_id, creado_en DESC);

CREATE TABLE app.importaciones (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo        text NOT NULL CHECK (tipo IN ('iniciativas','hitos','impactos')),
  archivo     text NOT NULL,
  sha256      text NOT NULL,
  mapeo       jsonb NOT NULL,
  resumen     jsonb NOT NULL,
  usuario_id  uuid NOT NULL REFERENCES app.usuarios(id),
  creado_en   timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE app.idempotencia (
  usuario_id uuid NOT NULL REFERENCES app.usuarios(id),
  clave      text NOT NULL,
  ruta       text NOT NULL,
  estado     integer NOT NULL,
  respuesta  jsonb,
  creado_en  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (usuario_id, clave)
);
CREATE TABLE app.operaciones (
  id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo    text NOT NULL,
  estado  text NOT NULL CHECK (estado IN ('correcta','fallida')),
  inicio  timestamptz NOT NULL DEFAULT now(),
  fin     timestamptz,
  detalle text
);
CREATE INDEX operaciones_tipo ON app.operaciones (tipo, inicio DESC);

CREATE TABLE app.auditoria (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  momento       timestamptz NOT NULL DEFAULT now(),
  usuario_id    uuid,
  entidad       text NOT NULL,
  entidad_id    text NOT NULL,
  iniciativa_id uuid,
  accion        text NOT NULL,
  motivo        text,
  anterior      jsonb,
  nuevo         jsonb
);
CREATE INDEX auditoria_iniciativa ON app.auditoria (iniciativa_id, momento DESC);
CREATE INDEX auditoria_entidad ON app.auditoria (entidad, entidad_id);
