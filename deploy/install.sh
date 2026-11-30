#!/usr/bin/env bash
#
# Installation en une commande du bot InstaVA sur un VPS Ubuntu/Debian.
#
#   sudo bash install.sh bot.tondomaine.fr toi@exemple.fr
#
# Ce script installe Docker, récupère le code, écrit la configuration, construit
# l'image et démarre le service avec un certificat HTTPS automatique (Caddy).
# Il est idempotent : le relancer met simplement le bot à jour.

set -euo pipefail

DOMAIN="${1:-}"
EMAIL="${2:-}"
INSTALL_DIR="${INSTALL_DIR:-/opt/instava}"
REPO_URL="https://github.com/IsholaRsk/INSTA_VA.git"

die() { echo "ERREUR : $*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "à lancer en root : sudo bash install.sh <domaine> [email]"
[ -n "$DOMAIN" ] || die "usage : sudo bash install.sh <domaine> [email]"

echo "== 1/7 · Mise à jour du système =="
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get upgrade -y -qq

echo "== 2/7 · Docker =="
if ! command -v docker >/dev/null 2>&1; then
  apt-get install -y -qq ca-certificates curl gnupg git ufw
  install -m 0755 -d /etc/apt/keyrings
  # shellcheck disable=SC1091
  . /etc/os-release
  curl -fsSL "https://download.docker.com/linux/${ID}/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/${ID} ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-compose-plugin
else
  echo "   Docker déjà présent."
fi

echo "== 3/7 · Pare-feu (SSH + 80 + 443 uniquement) =="
if command -v ufw >/dev/null 2>&1; then
  ufw allow OpenSSH >/dev/null 2>&1 || true
  ufw allow 80/tcp >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
  yes | ufw enable >/dev/null 2>&1 || true
fi

echo "== 4/7 · Code =="
mkdir -p "$(dirname "$INSTALL_DIR")"
if [ -d "$INSTALL_DIR/.git" ]; then
  git -C "$INSTALL_DIR" pull --ff-only
else
  git clone "$REPO_URL" "$INSTALL_DIR"
fi
cd "$INSTALL_DIR"

echo "== 5/7 · Configuration =="
if [ ! -f .env ]; then
  cp .env.example .env
  sed -i "s|^INSTAVA_DOMAIN=.*|INSTAVA_DOMAIN=${DOMAIN}|" .env
  sed -i "s|^INSTAVA_EMAIL=.*|INSTAVA_EMAIL=${EMAIL}|" .env
  # Docker : le serveur écoute sur le réseau interne, Caddy termine le HTTPS.
  sed -i "s|^HOST=.*|HOST=0.0.0.0|" .env
  sed -i "s|^DATA_DIR=.*|DATA_DIR=/app/data|" .env
  chmod 600 .env
  echo "   .env créé."
else
  echo "   .env existant conservé (supprime-le pour le régénérer)."
fi

echo "== 6/7 · Construction et démarrage =="
docker compose up -d --build

echo "== 7/7 · Attente du certificat HTTPS (jusqu'à 2 min 30) =="
ONLINE=0
for _ in $(seq 1 30); do
  if curl -fsSk "https://${DOMAIN}/api/health" >/dev/null 2>&1; then ONLINE=1; break; fi
  sleep 5
done

docker compose ps
echo
if [ "$ONLINE" -eq 1 ]; then
  echo "En ligne : https://${DOMAIN}"
else
  echo "Le service tourne, mais HTTPS ne répond pas encore."
  echo "Vérifie que le domaine ${DOMAIN} pointe bien vers cet IP, puis :"
  echo "  cd ${INSTALL_DIR} && docker compose logs caddy --tail 50"
fi
echo
echo "Ouvre https://${DOMAIN} : le premier compte créé est le propriétaire du serveur."
