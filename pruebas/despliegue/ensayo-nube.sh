#!/usr/bin/env bash
# Ensayo del instalador en la nube en un Ubuntu recién creado: responde a las preguntas como una persona, con un correo cifrado
# que exige contraseña y un certificado emitido por Pebble, el servidor de pruebas de Let's Encrypt.
#   pruebas/despliegue/ensayo-nube.sh [abierta|restringida]     desde cualquier lugar y con correo, o por IP y sin correo
# Usa los puertos 80, 443, 465, 8053 y 14000 de este equipo mientras dura, y necesita permisos de administrador.
set -Eeuo pipefail
modo=${1:-abierta}; [[ $modo =~ ^(abierta|restringida)$ ]] || { sed -n '4p' "$0"; exit 1; }
raiz=$(cd "$(dirname "$0")/../.." && pwd); T=$(mktemp -d); id=$(openssl rand -hex 3); PEBBLE=${PEBBLE:-$(go env GOPATH)/bin}; rev=$(git -C "$raiz" rev-parse HEAD)
[[ $(id -u) == 0 ]] || { echo 'Ejecuta este ensayo como administrador.'; exit 1; }
[[ ${ENTORNO:-} != produccion ]] || { echo 'Ensayo cancelado: ENTORNO=produccion.'; exit 1; }
[[ -z $(docker ps -aq --filter label=com.docker.compose.project=lacasa-produccion; docker volume ls -q --filter label=com.docker.compose.project=lacasa-produccion) ]] || { echo 'Ensayo cancelado: en este equipo ya hay una instalación de producción.'; exit 1; }
limpiar() { local r=$?; set +e; for f in "$T"/*.pid; do kill "$(cat "$f")" 2>/dev/null; done; docker rm -f "ubuntu-$id" >/dev/null 2>&1
  [[ ! -d $T/srv/lacasa ]] || (cd "$T/srv/lacasa" && IMAGEN=x IMAGEN_COPIAS=x COMPOSE_FILE=compose.yaml:$T/ensayo.yaml docker compose --env-file .env.produccion --profile operacion down -v -t 2 >/dev/null 2>&1)
  [[ $r == 0 ]] && echo 'Resultado: superado' || { echo "Ensayo NO superado (código $r)"; tail -n 40 "$T"/*.txt; }; rm -rf "$T"; }
trap limpiar EXIT
export no_proxy="${no_proxy:+$no_proxy,}.lacasa.prueba"; NO_PROXY=$no_proxy
paso() { local t0; t0=$(date +%s); "${@:2}" || { echo "✗ $1"; exit 1; }; echo "- ✓ $1 ($(($(date +%s) - t0)) s)"; }
fondo() { "${@:2}" >"$T/$1.txt" 2>&1 & echo $! >"$T/$1.pid"; }

# Autoridad de pruebas, correo y servidor de certificados.
cd "$T"; openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.crt -days 2 -subj '/CN=Ensayo' 2>/dev/null
openssl req -newkey rsa:2048 -nodes -keyout s.key -out s.csr -subj '/CN=ensayo' 2>/dev/null; openssl x509 -req -in s.csr -CA ca.crt -CAkey ca.key -days 2 -out s.crt -extfile <(echo 'subjectAltName=DNS:correo.lacasa.prueba,DNS:pebble.lacasa.prueba') 2>/dev/null
echo '{"pebble":{"listenAddress":"0.0.0.0:14000","managementListenAddress":"127.0.0.1:15000","certificate":"'"$T"'/s.crt","privateKey":"'"$T"'/s.key","httpPort":80,"tlsPort":443,"ocspResponderURL":"","externalAccountBindingRequired":false}}' >pebble.json
fondo dns "$PEBBLE/pebble-challtestsrv" -defaultIPv4 127.0.0.1 -defaultIPv6 '' -dnsserver 127.0.0.1:8053 -http01 '' -https01 '' -tlsalpn01 '' -doh '' -management 127.0.0.1:8055
# La espera de validación imita lo que tarda un certificado real.
export PEBBLE_VA_SLEEPTIME=5; fondo pebble "$PEBBLE/pebble" -config pebble.json -dnsserver 127.0.0.1:8053
CERTIFICADO=$T/s.crt CLAVE_TLS=$T/s.key CUENTA='avisos@lacasa.prueba:Clave "rara" $1%&\' fondo correo node "$raiz/pruebas/despliegue/receptor.mjs"
{ sed -n '/^{$/,/^}$/p;/^}$/q' "$raiz/despliegue/Caddyfile" | sed '$d'; printf '\tacme_ca https://pebble.lacasa.prueba:14000/dir\n\tacme_ca_root /ca.crt\n}\n'; sed '1,/^}$/d' "$raiz/despliegue/Caddyfile"; } >Caddyfile
nodo='{ environment: { NODE_EXTRA_CA_CERTS: /ca.crt }, volumes: ["'$T'/ca.crt:/ca.crt:ro"], extra_hosts: ["correo.lacasa.prueba:host-gateway"] }'
printf 'services:\n  aplicacion: %s\n  operador: %s\n  vigilancia: %s\n  proxy: { volumes: ["%s/Caddyfile:/etc/caddy/Caddyfile:ro", "%s/ca.crt:/ca.crt:ro"], extra_hosts: ["pebble.lacasa.prueba:host-gateway"] }\n' "$nodo" "$nodo" "$nodo" "$T" "$T" >ensayo.yaml
git init -q --bare repo.git; git -C "$raiz" push -q "$T/repo.git" "$rev:refs/heads/main"; git -C repo.git symbolic-ref HEAD refs/heads/main
for _ in $(seq 1 30); do curl -s --cacert ca.crt --resolve pebble.lacasa.prueba:14000:127.0.0.1 -o /dev/null https://pebble.lacasa.prueba:14000/roots/0 && break; sleep 0.5; done
curl -s --cacert ca.crt --cert-type PEM -k https://127.0.0.1:15000/roots/0 >raiz-web.crt; cat raiz-web.crt ca.crt ${CA_CORPORATIVA:-} >confianza.crt

# Servidor nuevo: Ubuntu sin Docker, con acceso al motor de este equipo.
mkdir srv; docker run -d --name "ubuntu-$id" --network host --add-host lacasa.prueba:203.0.113.9 --add-host correo.lacasa.prueba:127.0.0.1 -v /var/run/docker.sock:/var/run/docker.sock -v "$T:$T" -v "$raiz/despliegue/nube.sh:/root/nube.sh:ro" \
  -e DESTINO="$T/srv/lacasa" -e COPIAS="$T/srv/copias" -e REPOSITORIO="$T/repo.git" -e COMPOSE_FILE="compose.yaml:$T/ensayo.yaml" -e CURL_CA_BUNDLE="$T/confianza.crt" ${CA_CORPORATIVA:+-v "$CA_CORPORATIVA:$CA_CORPORATIVA:ro" -e CA_CORPORATIVA="$CA_CORPORATIVA"} -e CONSTRUCCION="${CONSTRUCCION:-}" -e https_proxy="${https_proxy:-}" -e no_proxy="lacasa.prueba,correo.lacasa.prueba" \
  ubuntu:24.04 sleep infinity >/dev/null
dentro() { docker exec -i "ubuntu-$id" "$@"; }
# Una imagen de servidor ya trae curl: con él se descarga el instalador.
paso 'Servidor Ubuntu nuevo' dentro sh -c 'apt-get update -qq && apt-get install -yqq curl >/dev/null 2>&1'
# Contesta cuando aparece cada pregunta, como en una consola real.
responder() { local a n i; for a; do for i in $(seq 1 600); do [[ $(tail -c 2 "$T/instalacion.txt") != ': ' ]] || break; sleep 0.1; done; n=$(stat -c %s "$T/instalacion.txt"); printf '%s\n' "$a"; for i in $(seq 1 50); do (($(stat -c %s "$T/instalacion.txt") == n)) || break; sleep 0.1; done; done; }
instalar() { docker exec -i ${ESPERA:+-e ESPERA_CERTIFICADO=$ESPERA} "ubuntu-$id" script -qec 'bash /root/nube.sh' /dev/null >"$T/$1.txt"; }
contiene() { grep -qF -- "$2" "$T/$1.txt"; }
primera() { # Incluye errores que cometería una persona: correo mal escrito, contraseña equivocada, dominio sin registro y opción inexistente.
  : >"$T/instalacion.txt"; responder 'persona' 'persona@lacasa.prueba' 'Persona de prueba' 'avisos@lacasa.prueba' 'correo.lacasa.prueba' 'equivocada' "$1" 10.0.0.4 203.0.113.9 'otro.lacasa.prueba' 'lacasa.prueba' '3' "${@:2}" | instalar instalacion; }
if [[ $modo == abierta ]]; then paso 'Instalación completa respondiendo a las preguntas' primera 'Clave "rara" $1%&\' 2; else
  kill -STOP "$(cat pebble.pid)"; sin_certificado() { ! primera '' 1 '198.51.100.999' '198.51.100.7 192.0.2.0/24' && contiene instalacion 'No se ha podido obtener el certificado' && contiene instalacion 'continuará donde estaba'; }
  ESPERA=4 paso 'Sin certificado, se detiene y explica qué comprobar' sin_certificado; kill -CONT "$(cat pebble.pid)"; cp instalacion.txt primer-intento.txt
  repetir() { : >"$T/instalacion.txt"; responder 'persona@lacasa.prueba' 'Persona de prueba' 203.0.113.9 '' | instalar instalacion; }
  paso 'Al repetir la orden, solo pide lo que falta y termina la instalación' repetir; { cat instalacion.txt; } >>primer-intento.txt; mv primer-intento.txt instalacion.txt
fi
paso 'Señala cada respuesta equivocada y deja corregirla' eval 'contiene instalacion "Ese correo no es válido" && contiene instalacion "rechaza esa cuenta" && contiene instalacion "otro.lacasa.prueba no existe todavía" && contiene instalacion "Escribe 1 o 2."'
paso 'Muestra la dirección y no las claves' eval 'contiene instalacion "https://lacasa.prueba" && ! contiene instalacion rara && ! grep -qF "$(sed -n "s/^COPIAS_CLAVE=//p" srv/lacasa/.env.produccion)" instalacion.txt'
web() { curl -s --max-time 10 --cacert raiz-web.crt --resolve lacasa.prueba:443:127.0.0.1 "$@"; }
paso 'HTTPS con certificado emitido para el dominio, sin datos para quien no ha entrado' eval '[[ $(web https://lacasa.prueba/salud/dependencias) == "{\"estado\":\"correcta\"}" && $(web -o /dev/null -w "%{http_code}" https://lacasa.prueba/api/cartera) == 401 ]]'
paso 'Por IPv6 no se atiende: allí no se podría comprobar la red de origen' eval '! docker port lacasa-produccion-proxy-1 | grep -qF "[::]"'
if [[ $modo == abierta ]]; then origen=correo.txt; paso 'La invitación llega por correo a la persona administradora' eval 'grep persona@lacasa.prueba correo.txt | grep -q "https://lacasa.prueba/invitacion#"'
else origen=instalacion.txt; paso 'Sin correo, el enlace de un solo uso se muestra en la consola privada' contiene instalacion 'https://lacasa.prueba/invitacion#'; fi
aceptar() { local t p; t=$(sed 's/=\\n//g' $origen | grep -o 'invitacion#[A-Za-z0-9_-]*' | tail -n 1 | cut -d'#' -f2); p=(-c galletas -b galletas -H 'x-lacasa: 1' -H 'origin: https://lacasa.prueba' -H 'content-type: application/json')
  web "${p[@]}" -d '{"token":"'"$t"'","clave":"Trufa-Nogal-Lluvia-83"}' https://lacasa.prueba/api/acceso/invitacion/aceptar >/dev/null; [[ $(web "${p[@]}" https://lacasa.prueba/api/acceso/estado) == *configurar_segundo_factor* ]]; }
paso 'La persona administradora crea su contraseña y se le exige el segundo factor' aceptar
paso 'Archivo de configuración legible solo por el sistema, y copias en su carpeta' eval '[[ $(stat -c %a srv/lacasa/.env.produccion) == 600 && $(stat -c %u srv/copias) == 1000 ]] && grep -qxF "$([[ $modo == abierta ]] && echo SEGUNDO_FACTOR=todos || echo "REDES_PERMITIDAS=private_ranges 198.51.100.7 192.0.2.0/24")" srv/lacasa/.env.produccion'
actualizar() { git clone -q repo.git nueva; git -C nueva -c user.name=Ensayo -c user.email=ensayo@lacasa.prueba commit -q --allow-empty -m 'Versión posterior'; git -C nueva push -q; instalar actualizacion </dev/null; [[ $(docker exec lacasa-produccion-aplicacion-1 printenv REVISION) == $(git -C nueva rev-parse HEAD) ]] && contiene actualizacion 'Copia 20' && [[ $(web -b galletas https://lacasa.prueba/api/acceso/estado) == *configurar_segundo_factor* && $(cat correo.txt instalacion.txt actualizacion.txt | grep -c 'invitacion#') == 1 ]]; }
paso 'La misma orden actualiza, con copia previa y sin volver a preguntar ni invitar' actualizar
