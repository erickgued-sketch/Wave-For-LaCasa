#!/usr/bin/env bash
# Copias cifradas de la base y de las evidencias, restauración y ensayo aislado.
#   copias crear                 copia ahora la base y las evidencias
#   copias programar             copia cada día a COPIAS_HORA y ensaya la restauración el día ENSAYO_DIA de cada mes
#   copias listar                enumera las copias disponibles
#   copias ensayar [marca]       restaura en una base temporal y aislada, y verifica la integridad
#   copias restaurar <marca>     restaura en una instalación VACÍA (recuperación real)
set -Eeuo pipefail
umask 077

: "${BD_URL_MIGRACION:?Falta BD_URL_MIGRACION}" "${COPIAS_CLAVE:?Falta COPIAS_CLAVE}"
DESTINO=${COPIAS_RUTA:-/copias}; EVIDENCIAS=${ALMACEN_RUTA:-/datos/evidencias}; ALMACEN=${ALMACEN:-archivos}
HORA=${COPIAS_HORA:-02:30}; DIARIAS=${COPIAS_DIARIAS:-30}; MENSUALES=${COPIAS_MENSUALES:-12}; ENSAYO_DIA=${ENSAYO_DIA:-1}
BASE_DIR=$DESTINO/base; EVI_DIR=$DESTINO/evidencias; ENSAYOS=$DESTINO/ensayos
export GNUPGHOME; GNUPGHOME=$(mktemp -d); TEMPORAL=''
anotar() { printf '{"momento":"%s","evento":"%s"%s}\n' "$(date -Iseconds)" "$1" "${2:+,\"detalle\":\"$2\"}"; }
limpiar() { [[ -n $TEMPORAL && -f $TEMPORAL/pg/postmaster.pid ]] && pg_ctl -D "$TEMPORAL/pg" -m immediate stop >/dev/null 2>&1; rm -rf "$GNUPGHOME" "$TEMPORAL"; }
trap limpiar EXIT

cifrar() { gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 3 --symmetric --cipher-algo AES256 --compress-algo none -o "$1" 3<<<"$COPIAS_CLAVE"; }
descifrar() { gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt "$1" 3<<<"$COPIAS_CLAVE"; }
sql() { psql "$1" -XqAt -v ON_ERROR_STOP=1 "${@:2}"; }

# Deja constancia en Supervisión. Si la base no responde, al menos queda en el registro del contenedor.
registrar() { # tipo estado inicio detalle
  anotar "$1_$2" "$4"
  sql "$BD_URL_MIGRACION" -v tipo="$1" -v estado="$2" -v inicio="$3" -v detalle="$4" >/dev/null <<<"INSERT INTO app.operaciones (tipo, estado, inicio, fin, detalle) VALUES (:'tipo', :'estado', :'inicio', clock_timestamp(), :'detalle');" || anotar registro_no_disponible
}

# Una línea por tabla: nombre, filas y huella del contenido completo.
HUELLAS="SET timezone = 'UTC'; SET datestyle = 'ISO'; SELECT format('SELECT %L, count(*), md5(coalesce(string_agg(md5(t::text), '''' ORDER BY md5(t::text)), '''')) FROM %I.%I t', schemaname || '.' || tablename, schemaname, tablename) FROM pg_tables WHERE schemaname = 'app' OR (schemaname = 'public' AND tablename = 'lacasa_migraciones') ORDER BY schemaname, tablename COLLATE \"C\" \\gexec"

copiar_base() { # marca
  local d=$BASE_DIR/$1 t instantanea linea; t=$(mktemp -d "$DESTINO/.base.XXXXXX"); mkdir -p "$BASE_DIR"
  # Una única instantánea sirve para el volcado y para el manifiesto, aunque haya personas trabajando.
  coproc SESION { psql "$BD_URL_MIGRACION" -XqAt -v ON_ERROR_STOP=1; }
  local pid=$SESION_PID; exec 4>&"${SESION[1]}" 5<&"${SESION[0]}"
  echo "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT pg_export_snapshot();" >&4; read -r -t 30 instantanea <&5
  pg_dump "$BD_URL_MIGRACION" --format=custom --no-owner --snapshot="$instantanea" --exclude-table-data=app.sesiones | cifrar "$t/base.dump.gpg"
  { echo "$HUELLAS"; echo '\echo FIN'; } >&4
  while read -r -t 120 linea <&5; do [[ $linea == FIN ]] && break; echo "$linea"; done >"$t/manifiesto"
  echo '\q' >&4; exec 4>&- 5<&-; wait "$pid"
  grep -q '^app.usuarios|' "$t/manifiesto"
  printf 'marca=%s\nrevision=%s\nsha256=%s\n' "$1" "${REVISION:-}" "$(sha256sum "$t/base.dump.gpg" | cut -d' ' -f1)" >"$t/datos"
  # Se comprueba que el archivo se descifra y es un volcado legible antes de darlo por bueno.
  descifrar "$t/base.dump.gpg" | pg_restore --list | grep -c 'TABLE DATA app usuarios' >/dev/null
  sync -f "$t"; mv "$t" "$d"
}
copiar_evidencias() { # marca
  local d=$EVI_DIR/$1 t; t=$(mktemp -d "$DESTINO/.evidencias.XXXXXX"); mkdir -p "$EVI_DIR"
  tar -C "$EVIDENCIAS" --exclude='*.tmp' -cf - . | cifrar "$t/evidencias.tar.gpg"
  printf 'marca=%s\nsha256=%s\narchivos=%s\n' "$1" "$(sha256sum "$t/evidencias.tar.gpg" | cut -d' ' -f1)" "$(descifrar "$t/evidencias.tar.gpg" | tar -tf - | grep -vc '/$' || true)" >"$t/datos"
  sync -f "$t"; mv "$t" "$d"
}
# Conserva las últimas DIARIAS copias y la primera de cada uno de los últimos MENSUALES meses.
retener() { # carpeta
  local l conservar m; mapfile -t l < <(find "$1" -mindepth 1 -maxdepth 1 -type d -name '20*' -printf '%f\n' | sort)
  conservar=$(printf '%s\n' "${l[@]}" | tail -n "$DIARIAS"; printf '%s\n' "${l[@]}" | awk '{m=substr($0,1,6)} m!=p {print; p=m}' | tail -n "$MENSUALES")
  for m in "${l[@]}"; do grep -qx "$m" <<<"$conservar" || rm -rf "${1:?}/$m"; done
}
paso() { # tipo función marca detalle
  local inicio; inicio=$(date -Iseconds)
  # En otro proceso para que cualquier error interrumpa el paso; bash lo ignoraría dentro de un «if».
  if "$0" _interno "$2" "$3"; then registrar "$1" correcta "$inicio" "$3 · cifrada y verificada · $(du -sh "$4/$3" | cut -f1)"; retener "$4"
  else registrar "$1" fallida "$inicio" "$3 · la copia no se completó"; return 1; fi
}
crear() {
  local marca r=0; marca=$(date +%Y%m%dT%H%M%S); mkdir -p "$DESTINO"; find "$DESTINO" -maxdepth 1 \( -name '.base.*' -o -name '.evidencias.*' \) -mmin +720 -exec rm -rf {} +
  # Primero la base: así toda evidencia citada en ella ya está en el almacén cuando se copia.
  set +e
  paso copia_base copiar_base "$marca" "$BASE_DIR" || r=1
  if [[ $ALMACEN == archivos ]]; then paso copia_evidencias copiar_evidencias "$marca" "$EVI_DIR" || r=1; fi
  set -e; [[ $r == 0 ]] && echo "$marca"; return $r
}

verificar_archivo() { [[ $(sha256sum "$1" | cut -d' ' -f1) == $(sed -n 's/^sha256=//p' "$(dirname "$1")/datos") ]] || { echo "El archivo $1 no coincide con su huella." >&2; return 1; }; }
restaurar_base() { # marca url
  local a=$BASE_DIR/$1/base.dump.gpg; verificar_archivo "$a"
  sql "$2" >/dev/null <<<"DO \$\$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['lacasa_app','lacasa_auth','lacasa_tareas'] LOOP IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I NOLOGIN', r); END IF; END LOOP; END \$\$;"
  descifrar "$a" | pg_restore --no-owner --exit-on-error --single-transaction -d "$2"
  diff <(sql "$2" <<<"$HUELLAS" | grep -v '^app.sesiones|') <(grep -v '^app.sesiones|' "$BASE_DIR/$1/manifiesto") >&2 || { echo 'El contenido restaurado no coincide con el manifiesto.' >&2; return 1; }
}
restaurar_evidencias() { # marca carpeta url
  local a=$EVI_DIR/$1/evidencias.tar.gpg clave huella n=0; verificar_archivo "$a"; mkdir -p "$2"; descifrar "$a" | tar -C "$2" -xf -
  while IFS='|' read -r clave huella; do [[ $(sha256sum "$2/$clave" | cut -d' ' -f1) == "$huella" ]] || { echo "Evidencia ausente o alterada: $clave" >&2; return 1; }; n=$((n+1)); done < <(sql "$3" -c 'SELECT clave_almacen, sha256 FROM app.evidencias')
  echo "$n"
}
ultima() { find "$BASE_DIR" -mindepth 1 -maxdepth 1 -type d -name '20*' -printf '%f\n' 2>/dev/null | sort | tail -n 1; }

restaurar_aislado() { # marca carpeta
  local url="host=$2 user=postgres dbname=ensayo"
  # Servidor temporal, sin red: solo escucha en un archivo dentro de este contenedor.
  initdb -D "$2/pg" -U postgres --auth=trust -E UTF8 >/dev/null; pg_ctl -D "$2/pg" -w -l "$2/registro" -o "-c listen_addresses='' -k $2" start >/dev/null
  createdb -h "$2" -U postgres ensayo; restaurar_base "$1" "$url"
  if [[ $ALMACEN == archivos ]]; then restaurar_evidencias "$1" "$2/evidencias" "$url" >"$2/n_evidencias"; fi
}
ensayar() {
  local marca=${1:-$(ultima)} inicio t0 acta filas ev='no aplica'; [[ -n $marca && -d $BASE_DIR/$marca ]] || { echo 'No existe esa copia.' >&2; return 1; }
  inicio=$(date -Iseconds); t0=$(date +%s%N); TEMPORAL=$(mktemp -d); mkdir -p "$ENSAYOS"
  if "$0" _interno restaurar_aislado "$marca" "$TEMPORAL"; then
    filas=$(awk -F'|' '{s+=$2} END {print s}' "$BASE_DIR/$marca/manifiesto"); [[ -f $TEMPORAL/n_evidencias ]] && ev=$(<"$TEMPORAL/n_evidencias")
    local s; s=$(awk -v a="$t0" -v b="$(date +%s%N)" 'BEGIN {printf "%.1f", (b-a)/1e9}'); acta=$ENSAYOS/$(date +%Y%m%dT%H%M%S).txt
    printf 'Ensayo de restauración en destino aislado\nFecha: %s\nCopia: %s\nRevisión de la copia: %s\nDuración: %s s\nTablas verificadas: %s\nFilas verificadas: %s\nEvidencias verificadas por huella: %s\nResultado: correcto\n' "$inicio" "$marca" "$(sed -n 's/^revision=//p' "$BASE_DIR/$marca/datos")" "$s" "$(wc -l <"$BASE_DIR/$marca/manifiesto")" "$filas" "$ev" | tee "$acta"
    registrar restauracion correcta "$inicio" "Copia $marca · $s s · $filas filas y $ev evidencias verificadas"
  else registrar restauracion fallida "$inicio" "Copia $marca · no superó la verificación"; limpiar; return 1; fi
  pg_ctl -D "$TEMPORAL/pg" -m fast stop >/dev/null; rm -rf "$TEMPORAL"; TEMPORAL=''
}

restaurar() {
  local marca=${1:?Indica la marca de la copia}; [[ -d $BASE_DIR/$marca ]] || { echo 'No existe esa copia.' >&2; return 1; }
  [[ $(sql "$BD_URL_MIGRACION" -c "SELECT count(*) FROM pg_namespace WHERE nspname = 'app'") == 0 ]] || { echo 'La base de destino ya contiene una instalación. No se ha cambiado nada: restaura siempre en una base vacía.' >&2; return 1; }
  if [[ $ALMACEN == archivos ]]; then [[ -d $EVI_DIR/$marca ]] || { echo 'Falta la copia de evidencias de esa marca.' >&2; return 1; }; [[ -z $(ls -A "$EVIDENCIAS" 2>/dev/null) ]] || { echo 'El almacén de evidencias no está vacío. No se ha cambiado nada.' >&2; return 1; }; fi
  local inicio; inicio=$(date -Iseconds); restaurar_base "$marca" "$BD_URL_MIGRACION"
  if [[ $ALMACEN == archivos ]]; then restaurar_evidencias "$marca" "$EVIDENCIAS" "$BD_URL_MIGRACION" >/dev/null; fi
  registrar restauracion correcta "$inicio" "Recuperación real desde la copia $marca"; echo "Restaurada la copia $marca. Ejecuta ahora las migraciones de la revisión $(sed -n 's/^revision=//p' "$BASE_DIR/$marca/datos") o posterior."
}

programar() {
  local hoy proxima; trap 'exit 0' TERM INT; anotar copias_programadas "cada día a las $HORA"
  while true; do
    hoy=$(date +%s); proxima=$(date -d "today $HORA" +%s); ((proxima > hoy)) || proxima=$(date -d "tomorrow $HORA" +%s)
    sleep $((proxima - hoy)) & wait $!
    crear >/dev/null || true; if [[ $(date +%-d) == "$ENSAYO_DIA" ]]; then ensayar >/dev/null || true; fi
  done
}
case ${1:-} in
  crear) crear ;; programar) programar ;; ensayar) ensayar "${2:-}" ;; restaurar) restaurar "${2:-}" ;;
  listar) find "$BASE_DIR" -mindepth 1 -maxdepth 1 -type d -name '20*' -printf '%f\n' 2>/dev/null | sort ;;
  _interno) "$2" "${@:3}" ;;
  *) sed -n '2,8p' "$0"; exit 1 ;;
esac
