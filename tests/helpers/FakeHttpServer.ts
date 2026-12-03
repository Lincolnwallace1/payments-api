import http from 'node:http';
import { AddressInfo } from 'node:net';

export interface IRecordedRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown> | null;
}

type Responder = (req: IRecordedRequest) => { status: number; body?: unknown; delayMs?: number };

/** servidor HTTP local para simular o gateway nos testes (requisicoes reais, sem mocks de biblioteca) */
export class FakeHttpServer {
  public readonly requests: IRecordedRequest[] = [];
  private readonly timers = new Set<NodeJS.Timeout>();
  private responder: Responder = () => ({ status: 404, body: { error: 'endpoint_not_found' } });
  private server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const recorded = {
        method: req.method!,
        url: req.url!,
        headers: req.headers,
        body: raw ? JSON.parse(raw) : null,
      };
      this.requests.push(recorded);
      const { status, body, delayMs = 0 } = this.responder(recorded);
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        if (res.destroyed) return;
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(body === undefined ? '' : JSON.stringify(body));
      }, delayMs);
      this.timers.add(timer);
    });
  });

  respond(responder: Responder): void {
    this.responder = responder;
  }

  /** acrescenta latencia fixa ao responder atual */
  withLatency(delayMs: number): void {
    const current = this.responder;
    this.responder = (req) => ({ ...current(req), delayMs });
  }

  async start(port = 0): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(port, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.timers.forEach(clearTimeout);
    this.timers.clear();
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}
