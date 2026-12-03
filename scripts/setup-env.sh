#!/bin/sh
# Cria o .env a partir do .env.example gerando segredos aleatorios (JWT, webhook, senha do banco e do admin).
# uso: ./scripts/setup-env.sh [JUNTOS_API_TOKEN]
set -eu
cd "$(dirname "$0")/.."

if [ -f .env ]; then
  echo ".env ja existe; nada foi alterado." >&2
  exit 1
fi

rand() { openssl rand -hex "$1"; }

sed \
  -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(rand 16)|" \
  -e "s|^AUTH_JWT_SECRET=.*|AUTH_JWT_SECRET=$(rand 32)|" \
  -e "s|^WEBHOOK_SECRET=.*|WEBHOOK_SECRET=$(rand 32)|" \
  -e "s|^SEED_ADMIN_PASSWORD=.*|SEED_ADMIN_PASSWORD=Admin-$(rand 6)|" \
  -e "s|^JUNTOS_API_TOKEN=.*|JUNTOS_API_TOKEN=${1:-}|" \
  .env.example > .env

echo ".env criado. Senha do admin (admin@payments.local): $(grep ^SEED_ADMIN_PASSWORD .env | cut -d= -f2)"
[ -n "${1:-}" ] || echo "Aviso: JUNTOS_API_TOKEN vazio. Informe o token do sandbox no .env (ou use o gateway falso, veja o README)."
