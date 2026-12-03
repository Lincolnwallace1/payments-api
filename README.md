# Payments API

API de pagamentos de uma **loja de produtos digitais** (e-books, cursos, templates e licenças), com cobrança via **PIX** pelo gateway **Juntos Se Faz** em ambiente de testes (staging).

O objetivo é mostrar um fluxo de pagamento completo, que funciona e é resiliente:
- o cliente cria um pedido e solicita o pagamento;
- a API aceita a solicitação de imediato e a processa de forma assíncrona no gateway;
- cada mudança de estado é registrada, com tratamento de falhas, idempotência e recuperação automática quando o gateway fica fora do ar.

---

## Sumário

- [Tecnologias](#tecnologias)
- [Arquitetura](#arquitetura)
- [Integração com o Juntos Se Faz e fluxo de pagamento](#integração-com-o-juntos-se-faz-e-fluxo-de-pagamento)
- [Modelagem de dados](#modelagem-de-dados)
- [Como executar](#como-executar)
- [Variáveis de ambiente](#variáveis-de-ambiente)
- [Documentação da API (Swagger)](#documentação-da-api-swagger)
- [Testes](#testes)
- [Testes de estresse](#testes-de-estresse)
- [Segurança](#segurança)
- [Decisões e trade-offs](#decisões-e-trade-offs)
- [Uso de inteligência artificial](#uso-de-inteligência-artificial)

---

## Tecnologias

| Área | Escolha |
|---|---|
| Runtime | Node.js 26 LTS + TypeScript 6 (strict) |
| HTTP | Express 5 |
| Injeção de dependência | Inversify 8 |
| Banco de dados | PostgreSQL 16 + TypeORM (migrations versionadas) |
| Mensageria | RabbitMQ (amqplib, com reconexão automática e publisher confirms) |
| Validação | Zod 4, usado também para gerar os schemas do OpenAPI |
| Autenticação | JWT (HS256) + senhas com argon2id |
| Documentação | OpenAPI 3.1 + Swagger UI |
| Logs | Winston em JSON estruturado, com `requestId` e mascaramento de dados sensíveis |
| Testes | Jest + Supertest + Testcontainers (Postgres e RabbitMQ reais) |
| Carga | k6 |
| Infra | Docker (multi-stage, usuário sem privilégios) + Docker Compose |
| Pacotes | pnpm, com allowlist de scripts de instalação e idade mínima de publicação |

## Arquitetura

O código é organizado **por módulo de negócio**. Dentro de cada módulo, as camadas têm responsabilidades separadas:

```
src/
├── modules/                      # um diretório por contexto de negócio
│   ├── auth/  user/  product/  order/  webhook/
│   └── payment/
│       ├── domain/               # regras puras: máquina de estados, status
│       ├── useCases/<Caso>/      # um caso de uso por pasta: Service (regra) + Schema (validação)
│       ├── services/             # serviços de domínio compartilhados (transição de estado, ações no gateway)
│       ├── repositories/         # interfaces (contratos) dos repositórios
│       └── infra/
│           ├── http/             # controllers, rotas e documentação OpenAPI do módulo
│           └── typeorm/          # entidades e implementações dos repositórios
├── common/
│   ├── container/                # composição da injeção de dependência
│   ├── errors/                   # AppError + catálogo de erros (src/assets/errors/Errors.json)
│   ├── infra/http/               # app Express, middlewares (auth, request id, erros, rate limit)
│   └── providers/                # adaptadores de infraestrutura atrás de interfaces:
│       ├── DatabaseProvider/
│       ├── QueueProvider/        #   RabbitMQ
│       └── PaymentGatewayProvider/  # Juntos Se Faz + health check / circuit breaker
├── config/                       # configuração validada com Zod (fail-fast) + migrations
├── docs/                         # montagem do OpenAPI
└── worker/                       # processo consumidor da fila + jobs periódicos
```

**Fluxo de uma requisição:** `rota → middlewares → controller (valida com Zod) → caso de uso → repositório (interface) → TypeORM`.

Por que essa organização:
- **Regras isoladas da infraestrutura.** Os casos de uso dependem de interfaces (`IPaymentRepository`, `IPaymentGatewayProvider`, `IQueueProvider`), nunca de TypeORM, axios ou amqplib. Por isso o worker pode ser testado com dependências falsas, e trocar o gateway significa escrever um novo adapter, sem mexer nas regras.
- **Um caso de uso por pasta.** Cada regra de negócio fica fácil de localizar e o schema de validação fica ao lado dela.
- **Dois processos, um código.** A **API** recebe e responde rápido; o **worker** faz o trabalho lento (chamar o gateway). Cada um escala de forma independente.

```mermaid
flowchart LR
    C[Cliente] -->|HTTP| API
    API -->|grava created| PG[(PostgreSQL)]
    API -->|publica| MQ[[RabbitMQ<br/>payments.process]]
    MQ --> W[Worker x N]
    W -->|POST /payments| GW[Juntos Se Faz]
    W -->|status + histórico| PG
    GW -.->|webhook assinado| API
    MQ -.->|retry com backoff| MQ
    MQ -.->|esgotou| DLQ[[DLQ]]
```

## Integração com o Juntos Se Faz e fluxo de pagamento

Gateway escolhido: **[Juntos Se Faz](https://www.juntosefaz.com.br/gateway/docs)** (staging).

### O que o sandbox oferece e como isso guiou o design

| Característica do sandbox | Consequência no projeto |
|---|---|
| Operações **simuladas e sem persistência**: o `GET /payments/:id` não devolve o status real | O **nosso banco é a fonte da verdade** do estado do pagamento |
| O campo `status` no corpo da criação define o resultado (`pending`, `approved`, `declined`, `failed`) | Exposto como `simulate` no `POST /payments`, para testar todos os cenários |
| Não valida transições de estado | A **máquina de estados** é nossa e bloqueia transições inválidas (409) |
| Limite de **120 req/min por IP** | O worker usa um **token bucket** (`GATEWAY_RATE_LIMIT_PER_MIN`) |
| Não envia webhooks nem oferece idempotência | Webhook próprio com **HMAC + idempotência**; idempotência própria via `Idempotency-Key` |
| Valores em decimal (`39.9`) | Internamente tudo é **inteiro em centavos**; a conversão acontece só no adapter |

### Fluxo

```mermaid
sequenceDiagram
    participant C as Cliente
    participant A as API
    participant DB as Postgres
    participant Q as RabbitMQ
    participant W as Worker
    participant G as Juntos Se Faz

    C->>A: POST /orders
    A->>DB: pedido (pending_payment, preço do produto copiado)
    C->>A: POST /payments + Idempotency-Key
    A->>DB: lock do pedido + pagamento "created" + evento
    A->>Q: publica payments.process
    A-->>C: 202 Accepted (Location: /payments/{id})
    Q->>W: entrega a mensagem
    W->>DB: created → processing
    W->>G: POST /payments (amount, reference = id do pagamento)
    G-->>W: 201 {id, status, pix_code}
    W->>DB: processing → pending/approved/declined/failed (+ pedido "paid" se aprovado)
    C->>A: GET /payments/{id}
    A-->>C: status + PIX + histórico de eventos
    G-->>A: (webhook) payment.approved assinado
    A->>DB: pending → approved (idempotente por event_id)
```

### Máquina de estados

```mermaid
stateDiagram-v2
    [*] --> created
    created --> processing: worker
    created --> cancelled: cliente
    processing --> pending: gateway
    processing --> approved: gateway
    processing --> declined: gateway
    processing --> failed: dados recusados
    processing --> created: retry / gateway fora (estacionado)
    pending --> approved: webhook
    pending --> declined: webhook
    pending --> expired: webhook
    pending --> cancelled: cliente
    approved --> refunded: admin
```

Toda transição passa pelo `PaymentTransitionService`, que, **em uma única transação**:
1. valida a transição na máquina de estados;
2. aplica **lock otimista** (`UPDATE ... WHERE status = :atual AND version = :versao`), o que evita corrida entre worker, webhook e cancelamento;
3. grava o evento em `payment_events` (o histórico);
4. sincroniza o pedido (`approved → paid`, `refunded → refunded`).

### Tratamento de erros da integração

| Resposta do gateway | Classificação | O que acontece |
|---|---|---|
| `2xx` | sucesso | status aplicado; tentativa registrada em `gateway_attempts` |
| `400`, `413`, `422` (`invalid_amount`) | **rejeitado** | `failed` imediatamente, sem retry (repetir não adiantaria) |
| `429`, `5xx`, timeout, erro de rede | **transitório** | volta para `created` e é republicado com **backoff exponencial** (fila de espera com TTL) |
| `401`, `503`, ou tentativas esgotadas | **indisponível** | **circuito aberto**: o pagamento fica *estacionado* até o gateway voltar |

**Resiliência quando o gateway cai:**
- O `GET /health` sonda o gateway (com cache de 30s) e reporta `degraded`. A API **continua aceitando pagamentos**.
- Com o circuito aberto, o worker estaciona novos pagamentos **sem chamar o gateway** e sem consumir tentativas.
- Um **job periódico** no worker (`GATEWAY_RECOVERY_INTERVAL_MS`) verifica o gateway e, quando ele volta, **republica os estacionados**. Os estacionados há mais de 24h viram `failed`.
- Um **sweeper** republica pagamentos parados em `created` ou `processing`. Isso cobre, por exemplo, falha ao publicar na fila depois do commit ou um worker que caiu no meio de uma chamada.
- Falhas de infraestrutura no consumidor (por exemplo, banco sem conexões) são retentadas com backoff antes de irem para a DLQ.

## Modelagem de dados

| Tabela | Papel | Restrições importantes |
|---|---|---|
| `users` | clientes e admins | `UNIQUE(email)`, senha com argon2id |
| `products` | catálogo | `CHECK price_cents > 0` |
| `orders` / `order_items` | pedido com **preço copiado** no momento da compra | total calculado no servidor |
| `payments` | pagamento e estado atual | `UNIQUE(user_id, idempotency_key)`; **índice único parcial**: no máximo 1 pagamento ativo/aprovado por pedido (impede cobrança dupla); `version` para lock otimista |
| `payment_events` | **histórico** imutável de transições | origem: `api`, `worker`, `webhook`, `admin` ou `sweeper` |
| `gateway_attempts` | log de cada chamada ao gateway | status HTTP, código de erro, duração e corpos |
| `webhook_events` | eventos recebidos | `UNIQUE(provider, event_id)`, o que garante idempotência |

Migrations: `src/config/migrations/` (SQL explícito, com `up` e `down`).

## Como executar

### Pré-requisitos

- Docker e Docker Compose
- Para rodar fora do Docker: Node.js 26 e pnpm 12 (`npm i -g pnpm@12`)
- Um token do sandbox do Juntos Se Faz (opcional: sem ele, use o gateway falso, explicado abaixo)

### Opção A: tudo com Docker (recomendado)

```bash
git clone git@github.com:Lincolnwallace1/payments-api.git
cd payments-api

./scripts/setup-env.sh <SEU_TOKEN_JUNTOS>   # cria o .env com segredos aleatórios
docker compose up -d --build                # postgres, rabbitmq, api (roda as migrations) e worker
docker compose exec api ./entrypoint.sh seed  # cria o admin e produtos de exemplo
```

- API: http://localhost:3333/api/v1
- **Swagger UI: http://localhost:3333/api/v1/docs**
- RabbitMQ Management: http://localhost:15672 (guest/guest)

> **Sem token do sandbox?** Rode com o gateway falso, que segue o mesmo contrato do Juntos Se Faz:
> `docker compose -f docker-compose.yml -f docker-compose.stress.yml --profile stress up -d --build`

### Opção B: API e worker locais (banco e fila no Docker)

```bash
pnpm install
./scripts/setup-env.sh <SEU_TOKEN_JUNTOS>
docker compose up -d postgres rabbitmq
pnpm migrate        # aplica as migrations
pnpm seed           # admin + produtos de exemplo
pnpm dev            # API em http://localhost:3333 (hot reload)
pnpm worker:dev     # em outro terminal: consumidor da fila + jobs
```

### Banco de dados

O Postgres sobe pelo Docker Compose com as credenciais do `.env`. As migrations rodam automaticamente quando o container da API inicia (`entrypoint.sh`), ou manualmente com `pnpm migrate`. Para desfazer a última: `pnpm migrate:revert`.

### Scripts úteis

| Comando | Descrição |
|---|---|
| `pnpm dev` / `pnpm worker:dev` | API / worker em modo desenvolvimento |
| `pnpm build` && `pnpm start` / `pnpm worker` | build e execução de produção |
| `pnpm migrate` / `pnpm migrate:revert` | migrations |
| `pnpm seed` | admin e produtos de exemplo (idempotente) |
| `pnpm webhook:send <paymentId> payment.approved` | simula um webhook assinado do gateway |
| `pnpm test` / `pnpm test:coverage` | testes unitários + integração |
| `pnpm lint` / `pnpm typecheck` | qualidade |

## Variáveis de ambiente

Todas estão documentadas em [`.env.example`](.env.example). A configuração é **validada na inicialização** (`src/config/ConfigSchema.ts`): se uma variável obrigatória estiver ausente ou inválida, a aplicação não sobe e informa o campo.

| Variável | Descrição |
|---|---|
| `API_PORT`, `API_HOST` | porta e URL pública (usada no Swagger) |
| `POSTGRES_*` | conexão com o banco; `POSTGRES_POOL_MAX` define conexões por processo |
| `RABBITMQ_URL`, `RABBITMQ_PREFETCH` | conexão e mensagens simultâneas por worker |
| `AUTH_JWT_SECRET` (mín. 32 caracteres), `AUTH_JWT_EXP` | assinatura e validade do JWT |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | admin criado pelo seed |
| `JUNTOS_API_URL`, `JUNTOS_API_TOKEN`, `JUNTOS_TIMEOUT_MS` | gateway de pagamento |
| `GATEWAY_RATE_LIMIT_PER_MIN`, `GATEWAY_MAX_ATTEMPTS`, `GATEWAY_RETRY_BASE_DELAY_MS` | rate limit e retries |
| `GATEWAY_HEALTH_TTL_MS`, `GATEWAY_RECOVERY_INTERVAL_MS`, `GATEWAY_PARK_MAX_AGE_MS` | health check e reprocessamento de estacionados |
| `WEBHOOK_SECRET` (mín. 32 caracteres), `WEBHOOK_TOLERANCE_SECONDS` | validação HMAC dos webhooks |
| `SWEEPER_INTERVAL_MS`, `SWEEPER_STUCK_AFTER_MS` | recuperação de pagamentos parados |

O `.env` está no `.gitignore`; nenhum segredo é versionado.

## Documentação da API (Swagger)

- **Swagger UI:** http://localhost:3333/api/v1/docs
- **OpenAPI JSON:** http://localhost:3333/api/v1/docs.json

Todos os endpoints estão documentados com parâmetros, schemas, exemplos de requisição e resposta e todos os códigos HTTP possíveis. Os schemas dos corpos de requisição são **gerados a partir dos mesmos schemas Zod usados na validação**, então a documentação não diverge do comportamento real.

### Testando pelo Swagger

1. `POST /auth/register` para criar um cliente (ou use o admin do seed).
2. `POST /auth/login`: copie o `accessToken`, clique em **Authorize** e cole o token.
3. `GET /products`: escolha um produto.
4. `POST /orders` com `{"items":[{"productId":"...","quantity":1}]}`.
5. `POST /payments` com `Idempotency-Key: qualquer-chave-unica` e `{"orderId":"...","method":"pix","simulate":"approved"}`. A resposta é **202**.
6. `GET /payments/{id}`: em instantes o status vira `approved`, com o código PIX e o histórico em `events`.

Para testar o webhook, crie um pagamento com `"simulate":"pending"` e rode `pnpm webhook:send <paymentId> payment.approved`.

### Endpoints

| Método | Rota | Auth | Descrição |
|---|---|---|---|
| POST | `/auth/register` | - | cadastro de cliente |
| POST | `/auth/login` | - | login (JWT) |
| GET | `/products`, `/products/{id}` | - | vitrine |
| POST/PATCH | `/products`, `/products/{id}` | admin | gestão do catálogo |
| POST/GET | `/orders`, `/orders/{id}` | cliente | pedidos |
| POST | `/payments` | cliente | cria pagamento (202, assíncrono, idempotente) |
| GET | `/payments` | cliente/admin | histórico com filtros: `status` (vários), `method`, `orderId`, `from`, `to`, paginação |
| GET | `/payments/{id}` | cliente/admin | detalhe + histórico de eventos (admin vê também as chamadas ao gateway) |
| POST | `/payments/{id}/cancel` | cliente/admin | cancela (`created` ou `pending`) |
| POST | `/payments/{id}/refund` | admin | estorna pagamento aprovado |
| POST | `/webhooks/juntosefaz` | HMAC | notificações do gateway |
| GET | `/health` | - | saúde de banco, fila e gateway |

## Testes

```bash
pnpm test              # unitários + integração (requer Docker: sobe Postgres e RabbitMQ via Testcontainers)
pnpm test:unit         # só unitários (sem dependências externas)
pnpm test:integration  # só integração
pnpm test:coverage     # com relatório de cobertura
pnpm test:sandbox      # contrato real com o sandbox do Juntos Se Faz (requer JUNTOS_API_TOKEN no .env)
```

São **72 testes** (unitários e de integração), com **~90% de cobertura de linhas**, mais 7 testes de contrato contra o sandbox real.

- **Unitários:** máquina de estados; assinatura HMAC (adulteração, segredo errado, replay); token bucket; adapter do gateway contra um servidor HTTP local (conversão de valores, cada código de erro, timeout, rede); worker com dependências falsas (sucesso, rejeição, retry, estacionamento, circuito aberto).
- **Integração** (API real + Postgres + RabbitMQ em containers + gateway falso):
  - fluxo completo até `approved` com o pedido `paid`;
  - idempotência sob **10 requisições concorrentes** com a mesma chave, e bloqueio de pagamento duplo por pedido sob concorrência;
  - isolamento entre usuários; filtros; cancelamento e estorno; erro 502 do gateway sem alterar o estado;
  - webhook (processado, duplicado, fora de ordem, assinatura inválida, replay);
  - **gateway fora do ar**: estaciona, `health` degradado e reprocessamento quando volta;
  - recuperação pelo sweeper.

## Testes de estresse

Resultados completos e metodologia em **[docs/stress-results.md](docs/stress-results.md)**.

```bash
WORKERS=6 RATE=1000 DURATION=30s ./stress/run.sh
```

Na configuração recomendada, **uma instância da API com 6 workers** sustentou **~760 pagamentos/s** (~1.500 req/s) com **0% de erros**:
- criação com p95 de **38 ms**;
- cada pagamento concluído no gateway com p95 de **~300 ms**.

Os testes revelaram um problema real de esgotamento do pool de conexões do Postgres, que foi corrigido (detalhes no relatório). Em nenhuma execução houve pagamento perdido.

## Segurança

- **Credenciais** só por variáveis de ambiente, validadas na inicialização; `.env` fora do Git; o token do gateway e campos sensíveis são **mascarados nos logs**.
- **Senhas** com argon2id. O login tem tempo de resposta constante para emails inexistentes, para não revelar quais usuários existem, e rate limit de 20 tentativas por IP a cada 15 min.
- **JWT** HS256 com algoritmo fixado. O usuário é recarregado a cada requisição, então quem for desativado perde o acesso na hora. O perfil (`admin`) vem do banco, não do token.
- **Autorização por recurso:** recursos de outros usuários retornam **404** (não 403), para não revelar que o id existe.
- **Webhook:** HMAC-SHA256 sobre o corpo bruto, comparação em tempo constante, janela de 5 min contra replay e idempotência por `event_id`.
- **Integridade financeira:** valores sempre calculados no servidor a partir do pedido; idempotência por chave; índice único contra cobrança dupla; lock otimista nas transições.
- **HTTP:** helmet, CORS configurável, corpo limitado a 32 KB, IDs UUID não enumeráveis, erros padronizados sem stack trace.
- **Supply chain:** pnpm só executa scripts de instalação de pacotes liberados explicitamente (`argon2`, `esbuild`) e recusa versões publicadas há menos de 24h.
- **Container:** imagem multi-stage, execução como usuário sem privilégios.

## Decisões e trade-offs

- **Processamento assíncrono (202 + fila)** em vez de chamar o gateway dentro da requisição. A API fica rápida e estável mesmo com o gateway lento ou fora; picos são absorvidos pela fila e o processamento escala adicionando workers. Em troca, o cliente consulta o status (ou recebe webhook), em vez de obter o resultado na mesma resposta.
- **Publicação após o commit + sweeper**, em vez de transactional outbox. É mais simples; o sweeper cobre a janela entre o commit e a publicação. Um outbox seria o próximo passo para garantias mais fortes.
- **Estacionar em vez de falhar** quando o gateway cai. Uma queda temporária do provedor não deve virar recusa para o cliente.
- **Rate limiter em memória** por processo. Com N workers, o limite do sandbox deve ser dividido entre eles. Para muitos workers, o próximo passo seria um limitador distribuído (Redis).
- **Retry após timeout:** o sandbox não oferece idempotência, então uma nova tentativa depois de um timeout pode criar uma segunda cobrança simulada no gateway. Mitigação: enviamos `reference = id do pagamento` (permite reconciliar) e registramos cada tentativa em `gateway_attempts`. Com um gateway que aceite chave de idempotência, ela seria enviada em cada tentativa.

---

## Uso de inteligência artificial

**Ferramenta:** Claude Code (Anthropic), usado como assistente de programação no terminal durante todo o desenvolvimento.

**Como foi usado, por etapa:**

| Etapa | Uso da IA |
|---|---|
| Análise do desafio e da documentação do gateway | leitura da documentação do Juntos Se Faz e levantamento das limitações do sandbox (simulado, sem persistência, rate limit) que orientaram o design |
| Planejamento | proposta inicial do schema do banco, da máquina de estados e da sequência de commits, revisadas e ajustadas por mim |
| Implementação | geração da maior parte do código a partir das minhas definições de arquitetura, regras de negócio e requisitos |
| Testes | escrita dos testes unitários, de integração e do cenário de estresse (k6) |
| Documentação | OpenAPI e rascunho deste README |

**Decisões que tomei e direcionei:** as tomadas de decisão do projeto foram minhas. A IA executou a partir das minhas definições.
- **Arquitetura:** organização modular com casos de uso, repositórios por interface e injeção de dependência; separação entre API e worker.
- **Trade-off do uso de filas:** processar os pagamentos de forma assíncrona com RabbitMQ (resposta 202 e consulta de status) em vez de chamar o gateway dentro da requisição, priorizando estabilidade e escala; e validar essa escolha com testes de estresse.
- **Ajustes nos casos de uso:** revisão e ajuste das regras de negócio e dos cenários durante o desenvolvimento.
- **Demais escolhas:** domínio da aplicação, gateway, Node 26 e pnpm, e a funcionalidade de health check do gateway com o job que reprocessa os pagamentos quando ele volta.

**Como o código foi revisado, validado e testado:**
- cada funcionalidade foi executada manualmente contra a API rodando e **contra o sandbox real** antes do commit (cenários de sucesso e de erro: token inválido, gateway fora do ar, valores inválidos);
- 72 testes automatizados (~90% de cobertura) com banco e fila reais em containers, mais testes de contrato contra o sandbox;
- `typecheck` e `lint` sem erros a cada commit;
- os testes de estresse encontraram um bug real (esgotamento de conexões do banco levando mensagens para a DLQ), que foi analisado e corrigido;
- revisão do código gerado, com correções de problemas encontrados durante a validação (por exemplo: migration gerada com tipo duplicado, encerramento do consumidor com mensagens em andamento, condição de corrida nos testes).
