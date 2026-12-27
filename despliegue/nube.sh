#!/usr/bin/env bash
# Instala LACASA en un servidor nuevo en la nube y muestra la dirección al terminar. Si ya está instalada, la actualiza.
#   sudo bash nube.sh
# Requiere Ubuntu 22.04 o posterior, 4 GB de memoria e IP pública. Primero pregunta; después no hay que intervenir.
# Las claves que se escriben aquí no se muestran y se guardan solo en este servidor.
set -Eeuo pipefail
REPOSITORIO=${REPOSITORIO:-https://github.com/erickgued-sketch/Wave-For-LaCasa.git}; DESTINO=${DESTINO:-/opt/lacasa}; COPIAS=${COPIAS:-/var/backups/lacasa}
fallo() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }
aviso() { printf '  %s\n' "$*"; }
titulo() { printf '\n── %s\n' "$*"; }
preguntar() { # variable texto [valor propuesto]
  local _leido; read -r -u 3 -p "$2${3:+ [$3]}: " _leido || fallo 'No se ha recibido respuesta.'; printf -v "$1" '%s' "${_leido:-${3:-}}"; }
es_correo() { [[ $1 =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$ ]]; }
es_red() { local a b c d m; [[ $1 =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})(/([0-9]{1,2}))?$ ]] || return 1; a=${BASH_REMATCH[1]} b=${BASH_REMATCH[2]} c=${BASH_REMATCH[3]} d=${BASH_REMATCH[4]} m=${BASH_REMATCH[6]:-32}; ((10#$a < 256 && 10#$b < 256 && 10#$c < 256 && 10#$d < 256 && 10#$m <= 32 && 10#$m >= 8)); }
es_privada() { [[ $1 =~ ^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2[0-9]|3[01])\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.) ]]; }
codificar() { printf '%s' "$1" | od -An -v -tx1 | tr -d ' \n' | sed 's/../%&/g'; }
entrecomillar() { local t=${1//\\/\\\\}; printf '"%s"' "${t//\"/\\\"}"; }

# Comprueba el buzón antes de instalar nada. Deja la conexión que funciona en SMTP_URL. La clave no pasa por la lista de procesos.
probar_correo() { # servidor cuenta clave
  local intento esquema puerto c resultado=1
  for intento in 'smtps 465' 'smtp 587'; do
    read -r esquema puerto <<<"$intento"; c=0
    curl -s --max-time 20 --ssl-reqd --url "$esquema://$1:$puerto" --request NOOP -o /dev/null -K - <<<"user = $(entrecomillar "$2:$3")" || c=$?
    case $c in
      0) SMTP_URL="$esquema://$(codificar "$2"):$(codificar "$3")@$1:$puerto"; [[ $esquema == smtps ]] || SMTP_URL+='?requireTLS=true'; return 0 ;;
      67) resultado=2 ;;
    esac
  done; return $resultado
}
pedir_correo() {
  titulo 'Correo que envía las invitaciones y las alertas'
  while :; do preguntar cuenta 'Cuenta de envío' "${correo:-}"; es_correo "$cuenta" && break; aviso 'Ese correo no es válido.'; done
  case ${cuenta##*@} in
    gmail.com|googlemail.com) servidor=smtp.gmail.com
      aviso 'Google exige una «contraseña de aplicación»: 16 letras, distinta de tu contraseña habitual.'; aviso 'Créala en https://myaccount.google.com/apppasswords (antes activa la verificación en dos pasos).' ;;
    *) while :; do preguntar servidor 'Servidor SMTP (por ejemplo, smtp.empresa.es)'; [[ $servidor =~ ^[A-Za-z0-9.-]+$ ]] && break; aviso 'Escribe solo el nombre del servidor.'; done ;;
  esac
  while :; do
    local clave c=0; read -rs -u 3 -p 'Contraseña de esa cuenta (no se ve al escribir; vacía = continuar sin correo): ' clave || fallo 'No se ha recibido respuesta.'; echo
    [[ $servidor != smtp.gmail.com ]] || clave=${clave//[[:space:]]/}
    [[ -n $clave ]] || { SMTP_URL=; cuenta=; aviso 'Sin correo: las invitaciones se mostrarán en pantalla y no habrá alertas por correo.'; return; }
    probar_correo "$servidor" "$cuenta" "$clave" || c=$?
    case $c in 0) aviso 'Correo comprobado.'; return ;; 2) aviso 'El servidor de correo rechaza esa cuenta o esa contraseña. Prueba otra vez.' ;; *) aviso "No hay conexión con $servidor por los puertos 465 y 587. Puede que el proveedor los bloquee: pídele que los abra o continúa sin correo." ;; esac
  done
}
pedir_dominio() {
  titulo 'Dirección de la aplicación'
  local ip propuesto apunta; ip=$(hostname -I | tr ' ' '\n' | grep -m1 -E '^[0-9.]+$' || true)
  [[ -z $ip ]] || ! es_privada "$ip" || ip=
  while :; do preguntar ip 'IP pública de este servidor (aparece en el panel del proveedor)' "$ip"; es_red "$ip" && [[ $ip != */* ]] && ! es_privada "$ip" && break; ip=; aviso 'Escribe una dirección IPv4 pública.'; done
  propuesto=${dominio:-${ip//./-}.sslip.io}; aviso "Si tienes un dominio, crea antes un registro A que apunte a $ip y escríbelo aquí."; aviso 'Si no, pulsa Intro para usar la dirección propuesta: es gratuita y ya apunta a este servidor.'
  while :; do
    preguntar dominio 'Dominio' "$propuesto"; dominio=${dominio,,}; [[ $dominio =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ && ! $dominio =~ ^[0-9.]+$ ]] || { aviso 'Escribe solo el nombre, sin https:// ni barras.'; continue; }
    apunta=$(getent ahostsv4 "$dominio" | awk 'NR == 1 { print $1 }' || true); [[ $apunta != "$ip" ]] || break
    [[ -n $apunta ]] && apunta="apunta a $apunta" || apunta='no existe todavía'
    aviso "$dominio $apunta, y debe apuntar a $ip. Corrige el registro o escribe otro nombre."
  done
}
pedir_acceso() {
  titulo 'Quién puede abrir la dirección'
  aviso '1  Solo las direcciones IP que indiques: oficina, VPN o casa. Es lo más protegido.'; aviso '2  Cualquier lugar. Nadie entra sin invitación y contraseña, y el segundo factor será obligatorio para todas las personas.'
  local r x; while :; do preguntar r 'Elige 1 o 2'; case $r in
    1) while :; do preguntar r 'Direcciones IP separadas por espacios (cada persona ve la suya buscando «mi IP»)'; redes=; for x in $r; do es_red "$x" || { redes=; aviso "$x no es una IP válida."; break; }; redes+=" $x"; done; [[ -z $redes ]] || break; done
      # La comprobación del despliegue llega desde la red interna de Docker.
      redes="private_ranges$redes"; factor=perfiles; return ;;
    2) redes='0.0.0.0/0'; factor=todos; return ;; *) aviso 'Escribe 1 o 2.' ;; esac; done
}

principal() {
  [[ $(id -u) == 0 ]] || fallo 'Ejecuta esta orden como administrador: sudo bash nube.sh'
  . /etc/os-release; [[ $ID == ubuntu && ${VERSION_ID%%.*} -ge 22 ]] || fallo 'Se necesita Ubuntu 22.04 o posterior.'
  if [[ -t 0 ]]; then exec 3<&0; else exec 3</dev/tty; fi
  local configuracion=$DESTINO/.env.produccion invitada=$DESTINO/despliegue/estado/invitada nueva='' correo='' nombre='' cuenta='' servidor='' dominio='' redes='' factor='' SMTP_URL='' primera='' incompleta=''
  [[ -f $configuracion ]] || nueva=si; [[ -f $invitada ]] || primera=si
  # Configurada, pero sin ningún despliegue correcto: suele ser el dominio o los puertos, y hay que poder corregirlo.
  [[ $nueva || -f $DESTINO/despliegue/estado/lacasa-produccion.actual ]] || { incompleta=si; dominio=$(sed -n 's/^DOMINIO=//p' "$configuracion"); }
  trap '[[ $? == 0 ]] || printf "\nNo ha terminado. Corrige lo indicado y repite la misma orden: continuará donde estaba.\n" >&2' EXIT
  if [[ $nueva ]]; then
    echo 'LACASA · Instalación en la nube'
    (($(awk '/^MemTotal/ { print int($2 / 1024) }' /proc/meminfo) >= 3500)) || fallo 'Hacen falta 4 GB de memoria.'
    (($(df -Pm "$(dirname "$DESTINO")" | awk 'NR == 2 { print $4 }') >= 15000)) || fallo 'Hacen falta 15 GB libres en el disco.'
    local p; for p in 80 443; do ! (exec 4<>"/dev/tcp/127.0.0.1/$p") 2>/dev/null || fallo "El puerto $p ya está en uso. Usa un servidor nuevo o detén el programa que lo ocupa."; done
  fi
  if [[ $primera ]]; then
    titulo 'Primera persona administradora'
    while :; do preguntar correo 'Correo'; correo=${correo,,}; es_correo "$correo" && break; aviso 'Ese correo no es válido.'; done
    while :; do preguntar nombre 'Nombre y apellidos'; ((${#nombre} >= 3)) && break; aviso 'Escribe el nombre completo.'; done
  fi
  if [[ $nueva ]]; then pedir_correo; pedir_dominio; pedir_acceso; elif [[ $incompleta ]]; then pedir_dominio; fi

  titulo 'Instalación: entre 5 y 15 minutos, sin más preguntas'
  if ! docker compose version >/dev/null 2>&1 || ! docker buildx version >/dev/null 2>&1 || ! command -v git openssl curl >/dev/null; then
    aviso 'Instalando Docker y las actualizaciones automáticas de seguridad'
    export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
    apt-get -o DPkg::Lock::Timeout=300 update -qq </dev/null >/dev/null; local paquetes=(ca-certificates curl git openssl unattended-upgrades docker-buildx docker-compose-v2)
    command -v docker >/dev/null || paquetes+=(docker.io)
    apt-get -o DPkg::Lock::Timeout=300 install -yqq "${paquetes[@]}" </dev/null >/dev/null 2>&1 || fallo 'No se ha podido instalar Docker. Vuelve a ejecutar esta orden en unos minutos.'
  fi
  docker info >/dev/null 2>&1 || systemctl enable --now docker >/dev/null 2>&1 || true; docker info >/dev/null 2>&1 || fallo 'Docker no arranca. Consulta: systemctl status docker'
  if [[ -d $DESTINO/.git ]]; then aviso 'Descargando la última versión'; git -C "$DESTINO" fetch -q origin && git -C "$DESTINO" checkout -q --detach origin/HEAD; else aviso 'Descargando LACASA'; git clone -q "$REPOSITORIO" "$DESTINO"; fi
  cd "$DESTINO"; export COMPOSE_PROGRESS=quiet
  if [[ $nueva ]]; then
    install -d -m 700 -o 1000 -g 1000 "$COPIAS"; despliegue/preparar.sh produccion "$dominio" >/dev/null
  fi
  poner() { CLAVE=$1 VALOR=$2 awk -F= '$1 == ENVIRON["CLAVE"] { print $1 "=" ENVIRON["VALOR"]; next } { print }' .env.produccion >.env.nuevo && cat .env.nuevo >.env.produccion && rm .env.nuevo; }
  if [[ $nueva ]]; then
    ( umask 077; poner REDES_PERMITIDAS "$redes"; poner SEGUNDO_FACTOR "$factor"; poner TLS "$correo"; poner COPIAS_DESTINO "$COPIAS"; poner ALERTAS_CORREO "$correo"
      [[ -z $SMTP_URL ]] || { poner SMTP_URL "$SMTP_URL"; poner SMTP_REMITENTE "LACASA Transformación <$cuenta>"; } )
  fi
  # Se vuelve a crear el proxy para que pida el certificado en el momento, sin esperar a su siguiente intento.
  [[ -z $incompleta ]] || { ( umask 077; poner DOMINIO "$dominio" ); docker rm -f lacasa-produccion-proxy-1 >/dev/null 2>&1 || true; }
  despliegue/desplegar.sh produccion </dev/null
  dominio=$(sed -n 's/^DOMINIO=//p' .env.produccion)
  curl -fsS --max-time 15 -o /dev/null --resolve "$dominio:443:127.0.0.1" "https://$dominio/salud" || fallo "La aplicación funciona, pero el certificado de $dominio no es válido para los navegadores."
  if [[ $primera ]]; then despliegue/desplegar.sh produccion --invitar "$correo" "$nombre" </dev/null; date -Iseconds >"$invitada"; fi

  printf '\n══ LACASA está en marcha\n\n  https://%s\n\n' "$dominio"
  if [[ $primera ]]; then
    ! grep -q '^SMTP_URL=.' .env.produccion || aviso "Abre la invitación que acaba de llegar a $correo. Caduca en 72 horas y sirve una sola vez."
    aviso 'Guarda ahora en tu gestor de contraseñas las dos claves que muestra esta orden. Sin ellas no se pueden recuperar las copias:'
    aviso "  sudo grep -E '^(COPIAS_CLAVE|CLAVE_CIFRADO)=' $configuracion"
    aviso 'Activa también las copias de seguridad del proveedor: las diarias de LACASA están en este mismo servidor.'
  fi
  aviso "Para actualizar más adelante: sudo bash $DESTINO/despliegue/nube.sh"
}
principal; exit
