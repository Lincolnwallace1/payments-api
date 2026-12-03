/**
 * Teste de estresse: cada iteracao cria um pedido e um pagamento PIX (fluxo real do cliente).
 *
 *   docker run --rm --network <rede-do-compose> -v ./stress:/scripts grafana/k6:1.4.2 \
 *     run -e BASE_URL=http://api:3333/api/v1 /scripts/k6/create-payments.js
 *
 * Variaveis: BASE_URL, RATE (iteracoes/s no pico, padrao 200), DURATION (pico, padrao 60s), USERS (padrao 5)
 */
import http from 'k6/http';
import { check, fail } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3333/api/v1';
const RATE = Number(__ENV.RATE || 200);
const DURATION = __ENV.DURATION || '60s';
const USERS = Number(__ENV.USERS || 5);
const JSON_HEADERS = { 'Content-Type': 'application/json' };

const paymentsAccepted = new Counter('payments_accepted');
const paymentLatency = new Trend('payment_create_duration', true);

export const options = {
  scenarios: {
    payments: {
      executor: 'ramping-arrival-rate',
      startRate: Math.ceil(RATE / 10),
      timeUnit: '1s',
      preAllocatedVUs: 100,
      maxVUs: 1000,
      stages: [
        { target: RATE, duration: '20s' }, // rampa
        { target: RATE, duration: DURATION }, // pico sustentado
        { target: 0, duration: '10s' },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    payment_create_duration: ['p(95)<500'],
    checks: ['rate>0.99'],
  },
};

export function setup() {
  const run = Date.now();
  const tokens = [];
  for (let i = 0; i < USERS; i += 1) {
    const email = `stress-${run}-${i}@test.com`;
    http.post(`${BASE_URL}/auth/register`, JSON.stringify({ name: 'Stress', email, password: 'senha1234' }), {
      headers: JSON_HEADERS,
    });
    const login = http.post(`${BASE_URL}/auth/login`, JSON.stringify({ email, password: 'senha1234' }), {
      headers: JSON_HEADERS,
    });
    if (login.status !== 200) fail(`login falhou: ${login.status} ${login.body}`);
    tokens.push(login.json('accessToken'));
  }
  const products = http.get(`${BASE_URL}/products?limit=10`).json('records');
  if (!products || !products.length) fail('nenhum produto: rode o seed');
  return { tokens, productIds: products.map((p) => p.id) };
}

export default function ({ tokens, productIds }) {
  const token = tokens[__ITER % tokens.length];
  const headers = { ...JSON_HEADERS, Authorization: `Bearer ${token}` };
  const productId = productIds[Math.floor(Math.random() * productIds.length)];

  const order = http.post(`${BASE_URL}/orders`, JSON.stringify({ items: [{ productId, quantity: 1 }] }), {
    headers,
    tags: { name: 'POST /orders' },
  });
  if (!check(order, { 'pedido 201': (r) => r.status === 201 })) return;

  const payment = http.post(
    `${BASE_URL}/payments`,
    JSON.stringify({ orderId: order.json('id'), method: 'pix', simulate: 'approved' }),
    {
      headers: { ...headers, 'Idempotency-Key': `stress-${__VU}-${__ITER}-${Date.now()}` },
      tags: { name: 'POST /payments' },
    },
  );
  paymentLatency.add(payment.timings.duration);
  if (check(payment, { 'pagamento 202': (r) => r.status === 202 })) paymentsAccepted.add(1);
}
