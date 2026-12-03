# Testes de estresse

Objetivo: medir quantos pagamentos a solucao consegue **receber e processar** e encontrar os gargalos.

## Metodologia

- **Fluxo medido:** cada iteracao do k6 executa o caminho real do cliente: `POST /orders` + `POST /payments` (2 requisicoes autenticadas).
  O pagamento passa por API -> Postgres -> RabbitMQ -> worker -> gateway -> Postgres.
- **Gateway falso** (`tools/fake-gateway`) com latencia aleatoria de **50-300 ms** por chamada. O sandbox real limita
  120 req/min por IP: usa-lo mediria o limite do gateway, nao a vazao da API. O fluxo contra o sandbox real e validado
  pelos testes E2E (`pnpm test:sandbox`).
- **Carga:** `ramping-arrival-rate` (rampa de 20 s, pico sustentado de 30 s, descida de 10 s).
- **Metricas:**
  - *Criacao (p95):* latencia do `POST /payments` medida pelo k6.
  - *Processados/s:* pagamentos finalizados / janela entre o primeiro criado e o ultimo processado (`stress/report.sql`).
  - *Fim a fim (p95):* `processed_at - created_at` de cada pagamento (inclui fila + gateway).
- **Ambiente:** notebook com 12 CPUs, tudo em Docker na mesma maquina (API, workers, Postgres 16, RabbitMQ, gateway falso e k6).

Como reproduzir: `WORKERS=6 RATE=1000 DURATION=30s ./stress/run.sh`

## Resultados

| # | Workers | Pool DB (API/worker) | Alvo (it/s) | Req/s atingidas | Erros HTTP | Criacao p95 | Processados/s | Fim a fim p95 | Situacao |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 3 | 20/20 | 100 | 153 | 0% | 6.6 ms | 77 | 292 ms | folga |
| 2 | 3 | 20/20 | 500 | 763 | 0% | 20 ms | 382 | 298 ms | folga |
| 3 | 3 | 20/20 | 1000 | 1524 | 0% | 16 ms | 718 | **7.7 s** | workers saturados: fila acumula |
| 4 | 6 | 20/20 | 1000 | 1498 | 0% | 302 ms | 745 | 302 ms | **falha: `too many clients`** (ver abaixo) |
| 5 | 6 | 10/10 | 1000 | 1400 | 0% | 1.26 s | 700 | 301 ms | API sem conexoes livres no pool |
| 6 | 6 | **30/10** | 1000 | **1523** | **0%** | **38.6 ms** | **763** | **302 ms** | **configuracao recomendada** |
| 7 | 8 | 30/8 | 1500 | 2063 | 0% | 519 ms | 1034 | 304 ms | API (1 processo Node) saturada |

Em todas as execucoes, **100% dos pagamentos terminaram aprovados**: nenhuma perda.
O fim a fim de ~300 ms e quase todo a latencia simulada do gateway (50-300 ms).

## O que os testes revelaram (e o que foi corrigido)

### 1. Esgotamento de conexoes do Postgres (execucao 4)
Com 6 workers x pool de 20 + API com 20 = 140 conexoes, acima do `max_connections=100` do Postgres. O worker recebia
`sorry, too many clients already`, tratava como falha inesperada e enviava **524 mensagens para a DLQ**; 156 pagamentos
ficaram parados em `created`/`processing`.

- **Recuperacao automatica:** o *sweeper* do worker republicou os 156 pagamentos parados (apos 5 min) e todos foram
  aprovados, sem intervencao manual.
- **Correcoes:**
  - pool configuravel (`POSTGRES_POOL_MAX`) e dimensionado por papel: `(replicas da API x pool) + (workers x pool) < max_connections`;
  - falhas de infraestrutura no consumidor agora sao **retentadas com backoff** (1s, 2s, 4s, 8s, 16s) antes da DLQ.

### 2. Gargalos por camada
- **Workers** (execucao 3): com 3 workers a entrada (~760/s) supera o processamento (~718/s); a fila absorve o pico e drena
  em segundos depois. Escalar workers (`--scale worker=6`) resolve: o processamento e horizontalmente escalavel.
- **API** (execucao 7): um unico processo Node satura perto de **~2.000 req/s** (~1.000 pagamentos/s com pedido).
  Proximo passo seria rodar varias replicas da API atras de um balanceador (a API e stateless).

## Conclusao

Na configuracao recomendada (execucao 6), uma unica instancia da API com 6 workers sustentou **~760 pagamentos/s**
(~1.500 req/s) com **0% de erros**, criacao em **38 ms (p95)** e cada pagamento finalizado no gateway em **~300 ms (p95)**.
O desenho assincrono (API -> fila -> workers) manteve a API rapida mesmo quando o processamento ficou para tras, e os
mecanismos de recuperacao (retry, sweeper) garantiram que nenhum pagamento fosse perdido.
