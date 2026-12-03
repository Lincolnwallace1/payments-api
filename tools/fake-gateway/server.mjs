/**
 * Gateway falso compativel com o contrato do Juntos Se Faz (POST /payments, acoes, GET /payments).
 * Usado no teste de estresse: o sandbox real limita 120 req/min por IP, o que mediria o limite
 * do gateway e nao a vazao da nossa API.
 *
 * Variaveis:
 *   PORT                  porta (padrao 4010)
 *   FAKE_TOKEN            token aceito em Authorization: Bearer (padrao: aceita qualquer)
 *   FAKE_LATENCY_MIN_MS   latencia minima simulada (padrao 50)
 *   FAKE_LATENCY_MAX_MS   latencia maxima simulada (padrao 300)
 *   FAKE_ERROR_RATE       fracao de respostas 500 aleatorias, 0..1 (padrao 0)
 */
import http from 'node:http';
import { randomBytes } from 'node:crypto';

const PORT = Number(process.env.PORT ?? 4010);
const TOKEN = process.env.FAKE_TOKEN;
const MIN = Number(process.env.FAKE_LATENCY_MIN_MS ?? 50);
const MAX = Number(process.env.FAKE_LATENCY_MAX_MS ?? 300);
const ERROR_RATE = Number(process.env.FAKE_ERROR_RATE ?? 0);
const ACTIONS = { cancel: 'cancelled', refund: 'refunded', approve: 'approved', decline: 'declined', expire: 'expired' };
const CREATE_STATUSES = ['pending', 'approved', 'declined', 'failed'];

const stats = { requests: 0, created: 0, errors: 0, startedAt: new Date().toISOString() };

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

http
  .createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/stats') return send(res, 200, stats);

      stats.requests += 1;
      if (TOKEN && req.headers.authorization !== `Bearer ${TOKEN}`) return send(res, 401, { error: 'invalid_token' });

      const delay = MIN + Math.random() * (MAX - MIN);
      setTimeout(() => {
        if (Math.random() < ERROR_RATE) {
          stats.errors += 1;
          return send(res, 500, { error: 'request_error' });
        }
        const path = url.pathname.replace(/^\/api\/v1/, '');
        let body = {};
        try {
          body = raw ? JSON.parse(raw) : {};
        } catch {
          return send(res, 400, { error: 'request_error' });
        }

        if (req.method === 'GET' && path === '/payments') return send(res, 200, { simulated: true, data: [], total: 0 });

        const action = path.match(/^\/payments\/([^/]+)\/(\w+)$/);
        if (req.method === 'POST' && action) {
          return send(res, 200, { id: action[1], type: 'payments', status: ACTIONS[action[2]] ?? 'pending', simulated: true });
        }

        if (req.method === 'POST' && path === '/payments') {
          if (body.amount !== undefined && !(Number.isFinite(body.amount) && body.amount > 0)) {
            return send(res, 422, { error: 'invalid_amount' });
          }
          stats.created += 1;
          const id = `payments_${randomBytes(8).toString('hex')}`;
          return send(res, 201, {
            ...body,
            id,
            type: 'payments',
            status: CREATE_STATUSES.includes(body.status) ? body.status : 'pending',
            environment: 'fake',
            simulated: true,
            created_at: new Date().toISOString(),
            pix_code: `SIMULATED_PIX_NOT_PAYABLE_${id}`,
          });
        }
        return send(res, 404, { error: 'endpoint_not_found' });
      }, delay);
    });
  })
  .listen(PORT, () => console.log(JSON.stringify({ message: 'fake_gateway_started', port: PORT, latency: [MIN, MAX], errorRate: ERROR_RATE })));
