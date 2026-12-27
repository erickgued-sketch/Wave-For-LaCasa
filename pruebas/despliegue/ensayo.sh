#!/usr/bin/env bash
# Ensayo completo de operación en este equipo, en instalaciones desechables y con datos de prueba:
# despliegue, uso por HTTPS, copia, restauración, actualización, versión defectuosa, reversión y alertas.
#   pruebas/despliegue/ensayo.sh [archivo-de-resultados]
set -Eeuo pipefail
raiz=$(cd "$(dirname "$0")/../.." && pwd); resultados=$(realpath -m "${1:-$raiz/test-results/ensayo-despliegue.md}")
[[ ${ENTORNO:-} != produccion ]] || { echo 'Ensayo cancelado: ENTORNO=produccion.'; exit 1; }
id=$(openssl rand -hex 3); T=$(mktemp -d); A=lacasa-ensayo-$id-a; B=lacasa-ensayo-$id-b; mkdir -p "$(dirname "$resultados")"
orden() { IMAGEN=x IMAGEN_COPIAS=x docker compose --env-file .env.pruebas "$@"; }
limpiar() { local r=$?; set +e; docker rm -f "receptor-$id" >/dev/null 2>&1; for d in a b; do [[ -d $T/$d ]] && (cd "$T/$d" && IMAGEN=x IMAGEN_COPIAS=x docker compose --env-file .env.pruebas --profile operacion down -v -t 2 >/dev/null 2>&1); done
  docker images --format '{{.Repository}}:{{.Tag}}' | grep -E "^lacasa(-copias)?:($(IFS='|'; echo "${desechables[*]:-ninguna}"))$" | xargs -r docker rmi -f >/dev/null 2>&1; [[ $r == 0 ]] || { echo "Ensayo NO superado (código $r). Registro: $T/registro"; tail -n 25 "$T/registro"; return; }; rm -rf "$T"; }
trap limpiar EXIT; desechables=()
echo "# Ensayo de operación
- Fecha: $(date -Iseconds)
- Revisión: $(git -C "$raiz" rev-parse HEAD)
- Destino: instalaciones desechables en contenedores, con datos de prueba
" >"$resultados"
paso() { local t0 t; t0=$(date +%s%N); echo "▶ $1"; "${@:2}" >>"$T/registro" 2>&1; t=$(awk -v a="$t0" -v b="$(date +%s%N)" 'BEGIN {printf "%.1f", (b-a)/1e9}'); echo "- ✓ $1 (${t} s)" | tee -a "$resultados"; }
preparar() { # carpeta proyecto puerto
  git clone -q "$raiz" "$T/$1"; cd "$T/$1"; git checkout -q --detach "$(git -C "$raiz" rev-parse HEAD)"; git config user.name Ensayo; git config user.email ensayo@lacasa.prueba
  despliegue/preparar.sh pruebas "lacasa-$1.localhost"
  sed -i "s/^PROYECTO=.*/PROYECTO=$2/;s/^PUERTO_HTTPS=.*/PUERTO_HTTPS=$3/;s/^PUERTO_HTTP=.*/PUERTO_HTTP=$(($3+1000))/;s/^PUERTO_EN_URL=.*/PUERTO_EN_URL=:$3/;s|^SMTP_URL=.*|SMTP_URL=smtp://receptor:2525|;s/^SMTP_REMITENTE=.*/SMTP_REMITENTE=ensayo@lacasa.prueba/;s/^ALERTAS_CORREO=.*/ALERTAS_CORREO=sistemas@lacasa.prueba/;s|^ALERTAS_URL=.*|ALERTAS_URL=http://receptor:9000|" .env.pruebas
  printf 'VIGILANCIA_SEGUNDOS=1\nVIGILANCIA_FALLOS=2\n' >>.env.pruebas
}
recorrer() { # carpeta puerto orden
  local ca=$T/$1.crt; (cd "$T/$1"; orden cp proxy:/data/caddy/pki/authorities/local/root.crt "$ca" >/dev/null 2>&1)
  (cd "$raiz"; ENSAYO_URL="https://lacasa-$1.localhost:$2" ENSAYO_CA=$ca ENSAYO_ESTADO=$T/estado.json npx tsx pruebas/despliegue/recorrido.ts "$3")
}
esperar() { for _ in $(seq 1 "$1"); do "${@:2}" && return 0; sleep 1; done; return 1; }
recibido() { docker logs "receptor-$id" 2>&1 | grep -q "$1"; }
negar() { ! "$@"; }
registrado() { (cd "$T/a"; orden exec -T base psql -U lacasa_propietario -d lacasa -XqAtc "SELECT count(*) FROM app.operaciones WHERE tipo = '$1' AND estado = '$2'"); }

preparar a "$A" 18443; revA=$(git rev-parse HEAD); existia=$(docker image inspect "lacasa:$revA" >/dev/null 2>&1 && echo si || echo no); [[ $existia == si ]] || desechables+=("$revA")
paso 'Despliegue de una instalación nueva desde la revisión exacta' "$T/a/despliegue/desplegar.sh" pruebas
docker run -d --rm --name "receptor-$id" --network "${A}_salida" --network-alias receptor -v "$raiz/pruebas/despliegue/receptor.mjs:/receptor.mjs:ro" "lacasa:$revA" node /receptor.mjs >/dev/null; esperar 10 recibido listo
red_cerrada() { sed -i 's/^REDES_PERMITIDAS=.*/REDES_PERMITIDAS=203.0.113.0\/24/' .env.pruebas; IMAGEN=lacasa:$revA IMAGEN_COPIAS=lacasa-copias:$revA docker compose --env-file .env.pruebas up -d --no-deps proxy; sleep 1; negar curl -ks --max-time 5 --resolve lacasa-a.localhost:18443:127.0.0.1 https://lacasa-a.localhost:18443/salud
  sed -i 's/^REDES_PERMITIDAS=.*/REDES_PERMITIDAS=private_ranges/' .env.pruebas; IMAGEN=lacasa:$revA IMAGEN_COPIAS=lacasa-copias:$revA docker compose --env-file .env.pruebas up -d --no-deps proxy; esperar 10 curl -ks --max-time 5 -o /dev/null --resolve lacasa-a.localhost:18443:127.0.0.1 https://lacasa-a.localhost:18443/salud; }
paso 'Una red no autorizada no recibe respuesta' red_cerrada
invitar() { despliegue/desplegar.sh pruebas --invitar admin@lacasa.prueba 'Administración de prueba'; esperar 10 recibido 'invitacion#'; negar despliegue/desplegar.sh pruebas --invitar '' ''; }
paso 'Invitación privada de la primera persona administradora, por correo' invitar
ENSAYO_TOKEN=$(docker logs "receptor-$id" 2>&1 | node -e "const l=require('fs').readFileSync(0,'utf8').split('\n').filter((x)=>x.startsWith('{\"correo')).map((x)=>JSON.parse(x).correo).at(-1);const [,cuerpo]=l.split(/\n\n([\s\S]*)/);const t=/base64/i.test(l)?Buffer.from(cuerpo,'base64').toString():cuerpo.replace(/=\n/g,'').replace(/=3D/g,'=');process.stdout.write(/invitacion#(\S+)/.exec(t)[1])"); export ENSAYO_TOKEN
paso 'Trabajo real por HTTPS: ocho cuentas, L0–L5, seis cierres, acta, permisos y evidencia privada' recorrer a 18443 poblar
grep '^  ✓' "$T/registro" | sed 's/^  ✓/  -/' >>"$resultados"
paso 'Copia cifrada de la base y de las evidencias' "$T/a/despliegue/desplegar.sh" pruebas --copiar
marca=$(cd "$T/a"; orden exec -T copias copias listar | tail -n 1)
paso 'Restauración en destino aislado con verificación de integridad' "$T/a/despliegue/desplegar.sh" pruebas --ensayar "$marca"
sed -n '/^Ensayo de restauración/,/^Resultado/p' "$T/registro" | sed 's/^/  - /' >>"$resultados"
alterada() { orden exec -T copias bash -c "cp -r /copias/base/$marca /copias/base/20000101T000000 && cp -r /copias/evidencias/$marca /copias/evidencias/20000101T000000 && printf 'x' | dd of=/copias/base/20000101T000000/base.dump.gpg bs=1 seek=2000 conv=notrunc"; negar despliegue/desplegar.sh pruebas --ensayar 20000101T000000; [[ $(registrado restauracion fallida) == 1 ]]; orden exec -T copias rm -r /copias/base/20000101T000000 /copias/evidencias/20000101T000000; }
paso 'Una copia alterada se detecta y queda registrada como fallida' alterada

nueva() { # nombre: versión posterior con una migración compatible
  echo 'CREATE TABLE app.ensayo_compatibilidad (id integer PRIMARY KEY); ALTER TABLE app.ensayo_compatibilidad ENABLE ROW LEVEL SECURITY;' >migraciones/9000_ensayo.sql; git add -A migraciones; git commit -qm 'Versión posterior de ensayo'; revB=$(git rev-parse HEAD); desechables+=("$revB"); despliegue/desplegar.sh pruebas; [[ $(orden exec -T aplicacion printenv REVISION) == "$revB" ]]; [[ $(orden exec -T base psql -U lacasa_propietario -d lacasa -XqAtc "SELECT to_regclass('app.ensayo_compatibilidad') IS NOT NULL") == t ]]; }
paso 'Actualización a una versión posterior, con copia previa y migración' nueva
paso 'Tras actualizar, cifras, acta, etapas, evidencias y sesiones se conservan' recorrer a 18443 verificar
defectuosa() { sed -i '1i throw new Error("versión defectuosa de ensayo");' src/server/principal.ts; git commit -qam 'Versión defectuosa de ensayo'; desechables+=("$(git rev-parse HEAD)"); negar despliegue/desplegar.sh pruebas; [[ $(orden exec -T aplicacion printenv REVISION) == "$revB" ]]; [[ $(registrado despliegue fallida) == 1 ]]; }
paso 'Una versión defectuosa se rechaza y vuelve sola la versión activa' defectuosa
revertir() { despliegue/desplegar.sh pruebas --revertir; [[ $(orden exec -T aplicacion printenv REVISION) == "$revA" ]]; }
paso 'Reversión a la versión anterior sin tocar los datos' revertir
paso 'Tras revertir, los datos siguen íntegros' recorrer a 18443 verificar
paso 'La versión revertida admite trabajo' recorrer a 18443 usar

supervision() { orden stop -t 5 base; esperar 25 recibido 'no responde o ha perdido'; [[ $(curl -ks --max-time 12 --resolve lacasa-a.localhost:18443:127.0.0.1 https://lacasa-a.localhost:18443/salud/dependencias) == '{"estado":"no disponible"}' ]]; orden start base; esperar 40 recibido 'vuelve a estar disponible'; }
paso 'Caída de la base: alerta por correo y canal interno, y aviso de recuperación' supervision
sin_secretos() { local r; r=$(orden logs --no-color 2>&1); for k in CLAVE_PROPIETARIO_BD CLAVE_SERVIDOR_BD CLAVE_CIFRADO CLAVE_FIRMA COPIAS_CLAVE; do ! grep -qF "$(sed -n "s/^$k=//p" .env.pruebas)" <<<"$r"; done; ! grep -qE 'Trufa-Nogal|lacasa_sesion=|privada\.txt|Serie A de prueba' <<<"$r"; }
paso 'Los registros no contienen claves, sesiones ni datos de negocio' sin_secretos

negar "$T/a/despliegue/desplegar.sh" pruebas --restaurar "$marca" >>"$T/registro" 2>&1; (cd "$T/a"; IMAGEN=lacasa:$revA IMAGEN_COPIAS=lacasa-copias:$revA docker compose --env-file .env.pruebas up -d --wait >>"$T/registro" 2>&1); echo '- ✓ Restaurar sobre una instalación con datos se rechaza' | tee -a "$resultados"
preparar b "$B" 19443 >>"$T/registro"
recuperar() { # Otro servidor: instalación vacía con las mismas claves de cifrado y de copias.
  for k in COPIAS_CLAVE CLAVE_CIFRADO; do v=$(sed -n "s/^$k=//p" "$T/a/.env.pruebas"); awk -v k="$k" -v v="$v" -F= '$1==k {print k "=" v; next} {print}' .env.pruebas >.env.tmp && cat .env.tmp >.env.pruebas && rm .env.tmp; done
  docker volume create "${B}_copias" >/dev/null; docker run --rm --user 0 --entrypoint bash -v "${A}_copias:/de:ro" -v "${B}_copias:/a" "lacasa-copias:$revA" -c 'cp -a /de/. /a/ && chown 1000 /a'
  mkdir -p despliegue/estado; echo "$revA" >"despliegue/estado/$B.actual"; despliegue/desplegar.sh pruebas --restaurar "$marca"; }
paso 'Recuperación completa en otra instalación vacía' recuperar
ENSAYO_ENTRAR=si paso 'En la instalación recuperada, las personas entran y encuentran todo igual' recorrer b 19443 verificar
echo -e "\nResultado: superado" | tee -a "$resultados"
