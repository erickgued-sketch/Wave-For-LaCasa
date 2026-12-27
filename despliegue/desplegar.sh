#!/usr/bin/env bash
# Despliegue repetible de una revisión exacta. Se ejecuta en el servidor de destino, dentro del repositorio.
#   despliegue/desplegar.sh <pruebas|produccion> [revisión]     despliega (por defecto, la revisión actual)
#   despliegue/desplegar.sh <pruebas|produccion> --revertir     vuelve a la versión anterior, sin tocar los datos
#   despliegue/desplegar.sh <pruebas|produccion> --estado       muestra la versión y el estado de los servicios
#   despliegue/desplegar.sh <pruebas|produccion> --invitar <correo> "<nombre>"   primera persona administradora
#   despliegue/desplegar.sh <pruebas|produccion> --copiar | --ensayar [marca]
#   despliegue/desplegar.sh <pruebas|produccion> --recuperar <marca> [revisión]  instalación VACÍA a partir de una copia
set -Eeuo pipefail
cd "$(dirname "$0")/.."
entorno=${1:-}; orden=${2:-}; [[ $entorno =~ ^(pruebas|produccion)$ ]] || { sed -n '3,8p' "$0"; exit 1; }
export ARCHIVO_ENV=.env.$entorno; ESTADO=despliegue/estado; mkdir -p "$ESTADO"
fallo() { echo "ERROR: $*" >&2; exit 1; }
[[ -f $ARCHIVO_ENV ]] || fallo "Falta $ARCHIVO_ENV. Créalo con despliegue/preparar.sh $entorno <dominio>."
[[ $(stat -c %a "$ARCHIVO_ENV") == 600 ]] || fallo "$ARCHIVO_ENV debe ser legible solo por su propietario: chmod 600 $ARCHIVO_ENV"
git ls-files --error-unmatch "$ARCHIVO_ENV" >/dev/null 2>&1 && fallo "$ARCHIVO_ENV está en el repositorio. Retíralo y cambia todas sus claves."
valor() { sed -n "s/^$1=//p" "$ARCHIVO_ENV" | tail -n 1; }
proyecto=$(valor PROYECTO); [[ -n $proyecto ]] || fallo 'Falta PROYECTO.'
for otro in pruebas produccion; do [[ $otro == "$entorno" || ! -f .env.$otro ]] || [[ $(sed -n 's/^PROYECTO=//p' ".env.$otro") != "$proyecto" ]] || fallo 'Pruebas y producción comparten PROYECTO: mezclarían sus datos.'; done
exec 9>"$ESTADO/$proyecto.bloqueo"; flock -n 9 || fallo 'Ya hay otra operación en curso en este entorno.'
leer() { cat "$ESTADO/$proyecto.$1" 2>/dev/null || true; }
con() { IMAGEN="lacasa:$rev" IMAGEN_COPIAS="lacasa-copias:$rev" docker compose --env-file "$ARCHIVO_ENV" "$@"; }
constancia() { # tipo estado detalle
  printf '%s\t%s\t%s\t%s\n' "$(date -Iseconds)" "$1" "$2" "$3" >>"$ESTADO/$proyecto.registro"
  con exec -T base psql -U lacasa_propietario -d lacasa -Xq -v tipo="$1" -v estado="$2" -v detalle="$3" >/dev/null 2>&1 <<<"INSERT INTO app.operaciones (tipo, estado, fin, detalle) VALUES (:'tipo', :'estado', clock_timestamp(), :'detalle');" || true
}
arrancar() { con up -d --wait --wait-timeout 180 --remove-orphans; }
# La versión se comprueba por dentro y a través de HTTPS, como la verá una persona.
causa=
comprobar() {
  [[ $(con exec -T aplicacion printenv REVISION) == "$rev" ]] || return 1
  local puerto; puerto=$(valor PUERTO_HTTPS); local d; d=$(valor DOMINIO); local r c
  # Un certificado público puede tardar en emitirse la primera vez (error 35: todavía no hay certificado).
  for _ in $(seq 1 "${ESPERA_CERTIFICADO:-90}"); do c=0; curl -ks --max-time 5 -o /dev/null --resolve "$d:${puerto:-443}:127.0.0.1" "https://$d:${puerto:-443}/salud" || c=$?; [[ $c == 35 ]] || break; sleep 2; done
  [[ $c != 35 ]] || { con logs --no-log-prefix --tail 200 proxy 2>/dev/null | grep -o '"error":"[^"]*"' | tail -n 3 >&2 || true; causa="No se ha podido obtener el certificado de $d. Comprueba que ese nombre apunta a este servidor y que el cortafuegos del proveedor permite los puertos 80 y 443. Si usas la dirección gratuita y todo es correcto, puede haber agotado su cupo de certificados: usa un dominio propio."; return 1; }
  r=$(curl -ksS --max-time 15 --resolve "$d:${puerto:-443}:127.0.0.1" "https://$d:${puerto:-443}/salud/dependencias") && [[ $r == '{"estado":"correcta"}' ]] || return 1
  [[ $(curl -ksS --max-time 15 -o /dev/null -w '%{http_code}' --resolve "$d:${puerto:-443}:127.0.0.1" "https://$d:${puerto:-443}/api/cartera") == 401 ]]
}

rev=$(leer actual); actual=$rev
case $orden in
  --recuperar) ;;
  --*) [[ -n $rev ]] || fallo 'Todavía no hay ninguna versión desplegada en este entorno.' ;;
esac
case $orden in
  --estado) echo "Versión: $rev"; echo "Anterior: $(leer anterior)"; con ps --format 'table {{.Service}}\t{{.Status}}'; exit ;;
  --copiar) con exec -T copias copias crear; exit ;;
  --ensayar) con exec -T copias copias ensayar "${3:-}"; exit ;;
  --invitar) [[ -n ${3:-} && -n ${4:-} ]] || fallo 'Indica el correo y el nombre.'
    if [[ -n $(valor SMTP_URL) ]]; then con run --rm operador node dist/servidor/admin.js invitar-administrador --correo "$3" --nombre "$4"
    else [[ -t 1 ]] || fallo 'Sin correo configurado, ejecuta esta orden en una consola privada: mostrará el enlace.'; con run --rm operador node dist/servidor/admin.js invitar-administrador --correo "$3" --nombre "$4" --mostrar-enlace; fi; exit ;;
  --revertir) destino=$(leer anterior); [[ -n $destino && $destino != "$rev" ]] || fallo 'No hay una versión anterior a la que volver.'
    docker image inspect "lacasa:$destino" "lacasa-copias:$destino" >/dev/null 2>&1 || fallo "Ya no existe la imagen de $destino. Despliega esa revisión de nuevo."
    rev=$destino; arrancar && comprobar || fallo 'La versión anterior no responde. Consulta docs/RECUPERACION.md.'
    echo "$destino" >"$ESTADO/$proyecto.actual"; echo "$actual" >"$ESTADO/$proyecto.anterior"; constancia reversion correcta "De ${actual:0:12} a ${destino:0:12}. Datos sin cambios."; echo "Versión activa: $destino"; exit ;;
  --recuperar) marca=${3:-}; [[ -n $marca ]] || fallo 'Indica la marca de la copia.'; pedida=${4:-HEAD} ;;
  --*) fallo "Orden desconocida: $orden" ;;
  *) pedida=${orden:-HEAD} ;;
esac

rev=$(git rev-parse --verify --quiet "$pedida^{commit}") || fallo "La revisión $pedida no existe en este repositorio."
echo "1/6 Construyendo la revisión $rev"
secreto=(); [[ -n ${CA_CORPORATIVA:-} ]] && secreto=(--secret "id=ca,src=$CA_CORPORATIVA")
# Se construye desde Git, no desde la carpeta: los cambios sin confirmar nunca llegan al servidor.
for objetivo in aplicacion copias; do
  imagen=lacasa; [[ $objetivo == copias ]] && imagen=lacasa-copias
  docker image inspect "$imagen:$rev" >/dev/null 2>&1 || git archive --format=tar "$rev" | docker buildx build --load --quiet ${CONSTRUCCION:-} "${secreto[@]}" --target "$objetivo" --build-arg "REVISION=$rev" -t "$imagen:$rev" - >/dev/null
done
echo '2/6 Comprobando la configuración'
con config --quiet; con up -d --wait base
hay_datos() { [[ $(con exec -T base psql -U lacasa_propietario -d lacasa -XqAtc "SELECT count(*) FROM pg_namespace WHERE nspname = 'app'") == 1 ]]; }
[[ $orden != --recuperar ]] || ! hay_datos || fallo 'La base de destino ya contiene una instalación. No se ha cambiado nada. Recupera la copia en una instalación vacía.'
salida=$(con run --rm operador node dist/servidor/admin.js comprobar); echo "    $salida"
if [[ $orden == --recuperar ]]; then
  echo "3/6 Restauración de la copia $marca"; con run --rm restauracion restaurar "$marca"; marca="recuperada desde $marca"
elif echo '3/6 Copia previa'; hay_datos; then
  marca=$(con run --rm copias crear | tail -n 1); [[ $marca == 20* ]] || fallo 'La copia previa no se completó. No se ha cambiado nada.'; echo "    Copia $marca"
else marca='no necesaria: instalación nueva'; echo '    Instalación nueva: no hay datos que copiar'; fi
echo '4/6 Migraciones'
migraciones=$(con run --rm operador node dist/servidor/migrar.js | tail -n 1) || fallo "Las migraciones han fallado y no se han aplicado. Sigue activa la versión anterior. Copia: $marca"; echo "    $migraciones"
echo '5/6 Arranque'
if arrancar && comprobar; then
  echo "$rev" >"$ESTADO/$proyecto.actual"; [[ -z $actual || $actual == "$rev" ]] || echo "$actual" >"$ESTADO/$proyecto.anterior"
  constancia despliegue correcta "Revisión ${rev:0:12} · $migraciones · Copia previa: $marca"
  # Solo quedan las imágenes activas y las que permiten revertir, en cualquiera de los entornos de este servidor.
  docker images --format '{{.Repository}}:{{.Tag}}' | grep -E '^lacasa(-copias)?:[0-9a-f]{40}$' | grep -vFf <(cat "$ESTADO"/*.actual "$ESTADO"/*.anterior 2>/dev/null) | xargs -r docker rmi >/dev/null 2>&1 || true
  echo "6/6 Desplegada y comprobada la revisión $rev en https://$(valor DOMINIO)$(valor PUERTO_EN_URL)"
else
  [[ -n $causa ]] || con logs --tail 30 aplicacion >&2 || true
  if [[ -n $actual && $actual != "$rev" ]]; then
    fallida=$rev; rev=$actual; arrancar && comprobar || fallo "Tampoco responde la versión anterior. Restaura la copia $marca: docs/RECUPERACION.md"
    constancia despliegue fallida "Revisión ${fallida:0:12} no superó la comprobación. Activa de nuevo ${actual:0:12}. Copia previa: $marca"; fallo "La revisión nueva no superó la comprobación. Vuelve a estar activa $actual."
  fi
  constancia despliegue fallida "Revisión ${rev:0:12} no superó la comprobación"; fallo "La instalación no superó la comprobación. $causa"
fi
