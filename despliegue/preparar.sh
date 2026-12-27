#!/usr/bin/env bash
# Crea el archivo de configuración de un entorno con claves aleatorias. No muestra ninguna clave.
#   despliegue/preparar.sh <pruebas|produccion> <dominio>
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
entorno=${1:-}; dominio=${2:-}; [[ $entorno =~ ^(pruebas|produccion)$ && $dominio =~ ^[a-z0-9.-]+$ ]] || { sed -n '3p' "$0"; exit 1; }
archivo=.env.$entorno; [[ ! -e $archivo ]] || { echo "Ya existe $archivo. No se ha cambiado."; exit 1; }
hex() { openssl rand -hex 32; }; b64() { openssl rand -base64 32; }
# El servidor de pruebas también se ejecuta con la configuración estricta de producción; cambia el proyecto, los datos y las claves.
awk -v proyecto="lacasa-$entorno" -v dominio="$dominio" -v a="$(hex)" -v b="$(hex)" -v c="$(b64)" -v d="$(b64)" -v e="$(hex)" -F= '
  /^#/ && /Ejemplo|El archivo real/ { next }
  $1=="PROYECTO" { print "PROYECTO=" proyecto; next } $1=="DOMINIO" { print "DOMINIO=" dominio; next }
  $1=="CLAVE_PROPIETARIO_BD" { print $1 "=" a; next } $1=="CLAVE_SERVIDOR_BD" { print $1 "=" b; next }
  $1=="CLAVE_CIFRADO" { print $1 "=" c; next } $1=="CLAVE_FIRMA" { print $1 "=" d; next } $1=="COPIAS_CLAVE" { print $1 "=" e; next }
  $1=="SMTP_URL" || $1=="SMTP_REMITENTE" || $1=="ALERTAS_CORREO" || $1=="COPIAS_DESTINO" { print $1 "="; next } { print }' .env.example >"$archivo"
echo "Creado $archivo. Antes de desplegar:
  1. Completa el correo (SMTP_*, ALERTAS_CORREO), las redes permitidas, el certificado (TLS) y el destino de las copias.
  2. Guarda COPIAS_CLAVE y CLAVE_CIFRADO en el gestor de secretos de la empresa. Sin ellas no se pueden recuperar las copias ni los segundos factores."
