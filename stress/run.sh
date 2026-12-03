#!/bin/sh
# Executa o teste de estresse completo: sobe a stack com o gateway falso, roda o k6 e gera o relatorio.
# uso: WORKERS=3 RATE=200 DURATION=60s ./stress/run.sh
set -eu
cd "$(dirname "$0")/.."

WORKERS="${WORKERS:-3}"
PROJECT="${COMPOSE_PROJECT_NAME:-payments-api}"
COMPOSE="docker compose -p $PROJECT -f docker-compose.yml -f docker-compose.stress.yml --profile stress"

$COMPOSE up -d --build --wait --scale worker="$WORKERS"
# reinicia a API: o rate limit de login (em memoria) bloquearia o setup do k6 em execucoes seguidas
$COMPOSE restart api >/dev/null && $COMPOSE up -d --wait api >/dev/null
$COMPOSE exec -T api ./entrypoint.sh seed >/dev/null
# limpa pagamentos de execucoes anteriores para o relatorio refletir so esta execucao
$COMPOSE exec -T postgres sh -c 'psql -q -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "TRUNCATE payments, orders, order_items, payment_events, gateway_attempts CASCADE"'

docker run --rm --network "${PROJECT}_default" -v "$PWD/stress:/scripts" \
  -e BASE_URL=http://api:3333/api/v1 -e RATE="${RATE:-200}" -e DURATION="${DURATION:-60s}" \
  grafana/k6:1.4.2 run /scripts/k6/create-payments.js || true

echo "aguardando o processamento terminar..."
PSQL='psql -tA -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
for _ in $(seq 1 120); do
  left=$($COMPOSE exec -T postgres sh -c "$PSQL -c \"SELECT count(*) FROM payments WHERE status IN ('created','processing')\"")
  [ "$left" = "0" ] && break
  sleep 1
done
$COMPOSE exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < stress/report.sql
