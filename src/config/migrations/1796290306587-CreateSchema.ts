import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSchema1796290306587 implements MigrationInterface {
  name = 'CreateSchema1796290306587';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ---------- enums ----------
    await queryRunner.query(`CREATE TYPE "user_role" AS ENUM ('customer', 'admin')`);
    await queryRunner.query(
      `CREATE TYPE "order_status" AS ENUM ('pending_payment', 'paid', 'cancelled', 'refunded')`,
    );
    await queryRunner.query(`CREATE TYPE "payment_method" AS ENUM ('pix')`);
    await queryRunner.query(
      `CREATE TYPE "payment_status" AS ENUM ('created', 'processing', 'pending', 'approved', 'declined', 'failed', 'cancelled', 'expired', 'refunded')`,
    );
    await queryRunner.query(
      `CREATE TYPE "payment_event_source" AS ENUM ('api', 'worker', 'webhook', 'admin', 'sweeper')`,
    );
    await queryRunner.query(`CREATE TYPE "gateway_operation" AS ENUM ('create', 'cancel', 'refund')`);
    await queryRunner.query(
      `CREATE TYPE "webhook_event_status" AS ENUM ('received', 'processed', 'ignored', 'failed')`,
    );

    // ---------- users ----------
    await queryRunner.query(`
      CREATE TABLE "users" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" varchar(120) NOT NULL,
        "email" varchar(180) NOT NULL,
        "password_hash" varchar(255) NOT NULL,
        "role" "user_role" NOT NULL DEFAULT 'customer',
        "enabled" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_users" PRIMARY KEY ("id"),
        CONSTRAINT "uq_users_email" UNIQUE ("email")
      )`);

    // ---------- products ----------
    await queryRunner.query(`
      CREATE TABLE "products" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" varchar(120) NOT NULL,
        "description" text,
        "price_cents" integer NOT NULL,
        "currency" char(3) NOT NULL DEFAULT 'BRL',
        "active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_products" PRIMARY KEY ("id"),
        CONSTRAINT "ck_products_price_positive" CHECK ("price_cents" > 0)
      )`);

    // ---------- orders ----------
    await queryRunner.query(`
      CREATE TABLE "orders" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "status" "order_status" NOT NULL DEFAULT 'pending_payment',
        "total_cents" integer NOT NULL,
        "currency" char(3) NOT NULL DEFAULT 'BRL',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_orders" PRIMARY KEY ("id"),
        CONSTRAINT "ck_orders_total_positive" CHECK ("total_cents" > 0),
        CONSTRAINT "fk_orders_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT
      )`);
    await queryRunner.query(`CREATE INDEX "idx_orders_user_created" ON "orders" ("user_id", "created_at")`);

    // ---------- order_items ----------
    await queryRunner.query(`
      CREATE TABLE "order_items" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "order_id" uuid NOT NULL,
        "product_id" uuid NOT NULL,
        "quantity" integer NOT NULL,
        "unit_price_cents" integer NOT NULL,
        "total_cents" integer NOT NULL,
        CONSTRAINT "pk_order_items" PRIMARY KEY ("id"),
        CONSTRAINT "ck_order_items_quantity_positive" CHECK ("quantity" > 0),
        CONSTRAINT "fk_order_items_order" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_order_items_product" FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE RESTRICT
      )`);
    await queryRunner.query(`CREATE INDEX "idx_order_items_order" ON "order_items" ("order_id")`);

    // ---------- payments ----------
    await queryRunner.query(`
      CREATE TABLE "payments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "order_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "amount_cents" integer NOT NULL,
        "currency" char(3) NOT NULL DEFAULT 'BRL',
        "method" "payment_method" NOT NULL,
        "status" "payment_status" NOT NULL DEFAULT 'created',
        "idempotency_key" varchar(120) NOT NULL,
        "request_hash" char(64) NOT NULL,
        "gateway_payment_id" varchar(120),
        "gateway_status" varchar(40),
        "pix_code" text,
        "failure_code" varchar(80),
        "failure_message" text,
        "attempts" integer NOT NULL DEFAULT 0,
        "version" integer NOT NULL DEFAULT 1,
        "metadata" jsonb NOT NULL DEFAULT '{}',
        "processed_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_payments" PRIMARY KEY ("id"),
        CONSTRAINT "ck_payments_amount_positive" CHECK ("amount_cents" > 0),
        CONSTRAINT "fk_payments_order" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payments_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT
      )`);
    // idempotencia por usuario
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_payments_user_idempotency_key" ON "payments" ("user_id", "idempotency_key")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_payments_gateway_payment_id" ON "payments" ("gateway_payment_id")`,
    );
    // no maximo um pagamento ativo/aprovado por pedido (evita cobranca dupla)
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_payments_active_per_order" ON "payments" ("order_id") WHERE "status" IN ('created', 'processing', 'pending', 'approved')`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_payments_status_created" ON "payments" ("status", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_payments_user_created" ON "payments" ("user_id", "created_at")`,
    );

    // ---------- payment_events (historico) ----------
    await queryRunner.query(`
      CREATE TABLE "payment_events" (
        "id" bigserial NOT NULL,
        "payment_id" uuid NOT NULL,
        "from_status" "payment_status",
        "to_status" "payment_status" NOT NULL,
        "source" "payment_event_source" NOT NULL,
        "reason" text,
        "payload" jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_payment_events" PRIMARY KEY ("id"),
        CONSTRAINT "fk_payment_events_payment" FOREIGN KEY ("payment_id") REFERENCES "payments" ("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE INDEX "idx_payment_events_payment_created" ON "payment_events" ("payment_id", "created_at")`,
    );

    // ---------- gateway_attempts (log da integracao) ----------
    await queryRunner.query(`
      CREATE TABLE "gateway_attempts" (
        "id" bigserial NOT NULL,
        "payment_id" uuid NOT NULL,
        "operation" "gateway_operation" NOT NULL,
        "attempt" integer NOT NULL,
        "http_status" integer,
        "error_code" varchar(80),
        "duration_ms" integer NOT NULL,
        "request_body" jsonb,
        "response_body" jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_gateway_attempts" PRIMARY KEY ("id"),
        CONSTRAINT "fk_gateway_attempts_payment" FOREIGN KEY ("payment_id") REFERENCES "payments" ("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE INDEX "idx_gateway_attempts_payment" ON "gateway_attempts" ("payment_id")`,
    );

    // ---------- webhook_events ----------
    await queryRunner.query(`
      CREATE TABLE "webhook_events" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "provider" varchar(40) NOT NULL,
        "event_id" varchar(120) NOT NULL,
        "event_type" varchar(80) NOT NULL,
        "payload" jsonb NOT NULL,
        "status" "webhook_event_status" NOT NULL DEFAULT 'received',
        "error" text,
        "processed_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_webhook_events" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_webhook_events_provider_event" ON "webhook_events" ("provider", "event_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "webhook_events"`);
    await queryRunner.query(`DROP TABLE "gateway_attempts"`);
    await queryRunner.query(`DROP TABLE "payment_events"`);
    await queryRunner.query(`DROP TABLE "payments"`);
    await queryRunner.query(`DROP TABLE "order_items"`);
    await queryRunner.query(`DROP TABLE "orders"`);
    await queryRunner.query(`DROP TABLE "products"`);
    await queryRunner.query(`DROP TABLE "users"`);
    await queryRunner.query(`DROP TYPE "webhook_event_status"`);
    await queryRunner.query(`DROP TYPE "gateway_operation"`);
    await queryRunner.query(`DROP TYPE "payment_event_source"`);
    await queryRunner.query(`DROP TYPE "payment_status"`);
    await queryRunner.query(`DROP TYPE "payment_method"`);
    await queryRunner.query(`DROP TYPE "order_status"`);
    await queryRunner.query(`DROP TYPE "user_role"`);
  }
}
