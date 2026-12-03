#!/bin/sh
# Executa o teste de estresse completo: sobe a stack com o gateway falso, roda o k6 e gera o relatorio.
# uso: WORKERS=3 RATE=200 DURATION=60s ./stress/run.sh
set -eu
cd "$(dirname "$0")/.."

WORKERS="${WORKERS:-3}"
PROJECT="${COMPOSE_PROJECT_NAME:-payments-api}"
COMPOSE="docker compose -p $PROJECT -f docker-compose.yml -f docker-compose.stress.yml --profile stress"
PSQL='psql -tA -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
sql() { $COMPOSE exec -T postgres sh -c "$PSQL -c \"$1\""; }

$COMPOSE up -d --build --wait --scale worker="$WORKERS"
# reinicia a API (rate limit de login em memoria) e o gateway falso (contador de cobrancas)
$COMPOSE restart api fake-gateway >/dev/null && $COMPOSE up -d --wait api fake-gateway >/dev/null
$COMPOSE exec -T api ./entrypoint.sh seed >/dev/null
# limpa pagamentos de execucoes anteriores para o relatorio refletir so esta execucao
sql "TRUNCATE payments, orders, order_items, payment_events, gateway_attempts CASCADE"

docker run --rm --network "${PROJECT}_default" -v "$PWD/stress:/scripts" \
  -e BASE_URL=http://api:3333/api/v1 -e RATE="${RATE:-200}" -e DURATION="${DURATION:-60s}" \
  grafana/k6:1.4.2 run /scripts/k6/create-payments.js || true

echo "aguardando o processamento terminar..."
for _ in $(seq 1 600); do
  left=$(sql "SELECT count(*) FROM payments WHERE status IN ('created','processing','retrying','parked')" 2>/dev/null || echo busy)
  [ "$left" = "0" ] && break
  sleep 1
done
$COMPOSE exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < stress/report.sql

# conferencia de cobrancas: o gateway falso conta cada POST /payments que recebeu
charges=$($COMPOSE exec -T fake-gateway node -e "fetch('http://localhost:4010/stats').then(r=>r.json()).then(s=>console.log(s.created))")
payments=$(sql "SELECT count(*) FROM payments")
echo "== conferencia de cobrancas"
echo "pagamentos criados:       $payments"
echo "cobrancas no gateway:     $charges"
echo "cobrancas duplicadas:     $((charges - payments))"
