# Testes de estresse

Objetivo: medir quantos pagamentos a solucao consegue **receber e processar**, encontrar os gargalos e garantir que,
mesmo sob carga e falhas, **cada pagamento e cobrado exatamente uma vez**.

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
  - *Cobrancas no gateway:* o gateway falso conta cada `POST /payments` recebido (`/stats`). O `run.sh` compara com o
    numero de pagamentos: **a diferenca sao cobrancas duplicadas e precisa ser zero**. O relatorio SQL confere o mesmo
    pelo lado do banco (pagamentos com mais de uma criacao bem-sucedida em `gateway_attempts`).
- **Ambiente:** notebook com 12 CPUs, tudo em Docker na mesma maquina (API, workers, Postgres 16, RabbitMQ, gateway falso e k6).

Como reproduzir: `WORKERS=6 RATE=1000 DURATION=30s ./stress/run.sh`

## Resultados

### Versao atual (com a conferencia de cobrancas)

| Cenario | Workers | Pool DB (API/worker) | Req/s | Erros HTTP | Criacao p95 | Processados/s | Fim a fim p95 | Pagamentos | Cobrancas no gateway | Duplicadas |
|---|---|---|---|---|---|---|---|---|---|---|
| **A.** pool acima do `max_connections` | 6 | 20/20 | 1350 | 0% | 875 ms | 668 | 385 ms | 40.692 | 40.692 | **0** |
| **B.** configuracao recomendada | 6 | **30/10** | 1476 | 0% | 740 ms* | 738 | 315 ms | 44.467 | 44.467 | **0** |
| **B.** repeticao | 6 | **30/10** | 1525 | 0% | **28.7 ms** | 765 | 301 ms | 45.992 | 45.992 | **0** |

\* A primeira execucao de B comecou logo apos o cenario A, com o Postgres ainda sobrecarregado; a repeticao isolada
ficou em 28.7 ms. As duas medicoes estao registradas.

**Cenario A (falha provocada):** com 6 workers x 20 conexoes + API com 20 = 140 conexoes, acima do limite de 100 do
Postgres, o banco recusou conexoes durante o pico (`too many clients`). Em **1.313 casos** o gateway ja tinha cobrado
quando a gravacao falhou. Em vez de perder essas respostas, o worker republicou cada mensagem **com o resultado da
cobranca embutido**, que foi aplicado depois sem chamar o gateway de novo. Resultado: todos os pagamentos aprovados e
**nenhuma cobranca duplicada**.

### Primeira rodada (antes das melhorias de resiliencia)

| # | Workers | Pool DB (API/worker) | Alvo (it/s) | Req/s | Erros HTTP | Criacao p95 | Processados/s | Fim a fim p95 | Situacao |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 3 | 20/20 | 100 | 153 | 0% | 6.6 ms | 77 | 292 ms | folga |
| 2 | 3 | 20/20 | 500 | 763 | 0% | 20 ms | 382 | 298 ms | folga |
| 3 | 3 | 20/20 | 1000 | 1524 | 0% | 16 ms | 718 | 7.7 s | workers saturados: fila acumula |
| 4 | 6 | 20/20 | 1000 | 1498 | 0% | 302 ms | 745 | 302 ms | `too many clients`: 524 mensagens na DLQ |
| 5 | 6 | 10/10 | 1000 | 1400 | 0% | 1.26 s | 700 | 301 ms | API sem conexoes livres no pool |
| 6 | 6 | 30/10 | 1000 | 1523 | 0% | 38.6 ms | 763 | 302 ms | configuracao recomendada |
| 7 | 8 | 30/8 | 1500 | 2063 | 0% | 519 ms | 1034 | 304 ms | API (1 processo Node) saturada |

Essa rodada media apenas pagamentos aprovados, **nao cobrancas**: ela nao conseguia detectar cobranca dupla. Na
execucao 4, pagamentos cuja resposta do gateway se perdeu foram recuperados pelo sweeper e podem ter sido cobrados
novamente sem aparecer no relatorio. Isso motivou as melhorias abaixo e a conferencia de cobrancas.

## Melhorias aplicadas a partir dos testes

- **A resposta de uma cobranca nunca e descartada:** se a gravacao falha, a mensagem volta para a fila com o resultado;
  em conflito de versao, o worker recarrega o pagamento e reconcilia.
- **Antes de cobrar de novo, o worker procura uma cobranca ja registrada** em `gateway_attempts` e a reaplica.
- **Estados explicitos** (`retrying`, `parked`) e jobs que so escrevem por transicoes condicionais, executados por um
  unico worker por vez (advisory lock do Postgres).
- **Pool de conexoes por papel** (`POSTGRES_POOL_MAX`): `(replicas da API x pool) + (workers x pool) < max_connections`.
- **Falhas de infraestrutura no consumidor** sao retentadas com backoff antes de irem para a DLQ.

## Gargalos

- **Workers** (rodada 1, execucao 3): com 3 workers a entrada (~760/s) supera o processamento (~718/s); a fila absorve
  o pico e drena em segundos. Escalar workers (`--scale worker=6`) resolve: o processamento e horizontalmente escalavel.
- **API** (rodada 1, execucao 7): um unico processo Node satura perto de **~2.000 req/s** (~1.000 pagamentos/s com
  pedido). Proximo passo: varias replicas da API atras de um balanceador (a API nao guarda estado).
- **Postgres:** com o pool acima do `max_connections` o banco recusa conexoes. O sistema se mantem correto
  (cenario A), mas a latencia sobe; o pool deve ser dimensionado pela formula acima.

## Conclusao

Na configuracao recomendada, uma unica instancia da API com 6 workers sustentou **~740-760 pagamentos/s**
(~1.500 req/s) com **0% de erros** e cada pagamento finalizado no gateway em **~300 ms (p95)**. Em todas as execucoes
da versao atual, inclusive com o banco recusando conexoes, o numero de cobrancas no gateway foi **igual** ao numero de
pagamentos: nenhuma cobranca duplicada e nenhum pagamento perdido.
