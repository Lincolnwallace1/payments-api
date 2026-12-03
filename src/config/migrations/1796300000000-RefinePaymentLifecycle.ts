import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Refina o ciclo de vida do pagamento:
 *  - estados explicitos para retry, estacionado, cancelamento e estorno em andamento
 *    (antes `created` acumulava "novo", "em retry" e "estacionado")
 *  - retry_count (ciclo atual) separado de attempts (total), expires_at para a validade do PIX
 *  - operacao `expire` no log do gateway; remove o status de pedido `cancelled`, nunca utilizado
 */
export class RefinePaymentLifecycle1796300000000 implements MigrationInterface {
  name = 'RefinePaymentLifecycle1796300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "uq_payments_active_per_order"`);
    await queryRunner.query(`DROP INDEX "idx_payments_parked"`);
    await queryRunner.query(`DROP INDEX "idx_payments_status_created"`);

    // ---------- payment_status: recria o enum com os novos estados ----------
    await queryRunner.query(`ALTER TYPE "payment_status" RENAME TO "payment_status_old"`);
    await queryRunner.query(
      `CREATE TYPE "payment_status" AS ENUM ('created', 'processing', 'retrying', 'parked', 'pending', 'approved', 'declined', 'failed', 'cancelling', 'cancelled', 'expired', 'refunding', 'refunded')`,
    );
    await queryRunner.query(`ALTER TABLE "payments" ALTER COLUMN "status" DROP DEFAULT`);
    // pagamentos estacionados no modelo antigo (created + failure_code) viram `parked`
    await queryRunner.query(`
      ALTER TABLE "payments" ALTER COLUMN "status" TYPE "payment_status" USING (
        CASE WHEN "status" = 'created' AND "failure_code" IS NOT NULL THEN 'parked' ELSE "status"::text END
      )::"payment_status"`);
    await queryRunner.query(`ALTER TABLE "payments" ALTER COLUMN "status" SET DEFAULT 'created'`);
    await queryRunner.query(
      `ALTER TABLE "payment_events" ALTER COLUMN "from_status" TYPE "payment_status" USING "from_status"::text::"payment_status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payment_events" ALTER COLUMN "to_status" TYPE "payment_status" USING "to_status"::text::"payment_status"`,
    );
    await queryRunner.query(`DROP TYPE "payment_status_old"`);

    // ---------- novas colunas ----------
    await queryRunner.query(`ALTER TABLE "payments" ADD "retry_count" integer NOT NULL DEFAULT 0`);
    await queryRunner.query(`ALTER TABLE "payments" ADD "expires_at" timestamptz`);

    // ---------- indices ----------
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_payments_active_per_order" ON "payments" ("order_id") WHERE "status" IN ('created', 'processing', 'retrying', 'parked', 'pending', 'cancelling', 'approved', 'refunding')`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_payments_status_created" ON "payments" ("status", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_payments_status_updated" ON "payments" ("status", "updated_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_payments_pending_expires" ON "payments" ("expires_at") WHERE "status" = 'pending'`,
    );

    // ---------- gateway_operation: operacao de expiracao ----------
    await queryRunner.query(`ALTER TYPE "gateway_operation" RENAME TO "gateway_operation_old"`);
    await queryRunner.query(
      `CREATE TYPE "gateway_operation" AS ENUM ('create', 'cancel', 'refund', 'expire')`,
    );
    await queryRunner.query(
      `ALTER TABLE "gateway_attempts" ALTER COLUMN "operation" TYPE "gateway_operation" USING "operation"::text::"gateway_operation"`,
    );
    await queryRunner.query(`DROP TYPE "gateway_operation_old"`);

    // ---------- order_status: remove `cancelled` (nunca atribuido) ----------
    await queryRunner.query(`ALTER TYPE "order_status" RENAME TO "order_status_old"`);
    await queryRunner.query(`CREATE TYPE "order_status" AS ENUM ('pending_payment', 'paid', 'refunded')`);
    await queryRunner.query(`ALTER TABLE "orders" ALTER COLUMN "status" DROP DEFAULT`);
    await queryRunner.query(
      `ALTER TABLE "orders" ALTER COLUMN "status" TYPE "order_status" USING "status"::text::"order_status"`,
    );
    await queryRunner.query(`ALTER TABLE "orders" ALTER COLUMN "status" SET DEFAULT 'pending_payment'`);
    await queryRunner.query(`DROP TYPE "order_status_old"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // order_status
    await queryRunner.query(`ALTER TYPE "order_status" RENAME TO "order_status_new"`);
    await queryRunner.query(
      `CREATE TYPE "order_status" AS ENUM ('pending_payment', 'paid', 'cancelled', 'refunded')`,
    );
    await queryRunner.query(`ALTER TABLE "orders" ALTER COLUMN "status" DROP DEFAULT`);
    await queryRunner.query(
      `ALTER TABLE "orders" ALTER COLUMN "status" TYPE "order_status" USING "status"::text::"order_status"`,
    );
    await queryRunner.query(`ALTER TABLE "orders" ALTER COLUMN "status" SET DEFAULT 'pending_payment'`);
    await queryRunner.query(`DROP TYPE "order_status_new"`);

    // gateway_operation (tentativas de expiracao sao descartadas)
    await queryRunner.query(`DELETE FROM "gateway_attempts" WHERE "operation" = 'expire'`);
    await queryRunner.query(`ALTER TYPE "gateway_operation" RENAME TO "gateway_operation_new"`);
    await queryRunner.query(`CREATE TYPE "gateway_operation" AS ENUM ('create', 'cancel', 'refund')`);
    await queryRunner.query(
      `ALTER TABLE "gateway_attempts" ALTER COLUMN "operation" TYPE "gateway_operation" USING "operation"::text::"gateway_operation"`,
    );
    await queryRunner.query(`DROP TYPE "gateway_operation_new"`);

    // indices e colunas
    await queryRunner.query(`DROP INDEX "idx_payments_pending_expires"`);
    await queryRunner.query(`DROP INDEX "idx_payments_status_updated"`);
    await queryRunner.query(`DROP INDEX "idx_payments_status_created"`);
    await queryRunner.query(`DROP INDEX "uq_payments_active_per_order"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP COLUMN "expires_at"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP COLUMN "retry_count"`);

    // payment_status: estados novos voltam aos equivalentes antigos
    const toOld = (col: string) => `
      CASE "${col}"::text
        WHEN 'parked' THEN 'created' WHEN 'retrying' THEN 'created'
        WHEN 'cancelling' THEN 'pending' WHEN 'refunding' THEN 'approved'
        ELSE "${col}"::text END`;
    await queryRunner.query(`ALTER TYPE "payment_status" RENAME TO "payment_status_new"`);
    await queryRunner.query(
      `CREATE TYPE "payment_status" AS ENUM ('created', 'processing', 'pending', 'approved', 'declined', 'failed', 'cancelled', 'expired', 'refunded')`,
    );
    await queryRunner.query(`ALTER TABLE "payments" ALTER COLUMN "status" DROP DEFAULT`);
    await queryRunner.query(
      `ALTER TABLE "payments" ALTER COLUMN "status" TYPE "payment_status" USING (${toOld('status')})::"payment_status"`,
    );
    await queryRunner.query(`ALTER TABLE "payments" ALTER COLUMN "status" SET DEFAULT 'created'`);
    await queryRunner.query(
      `ALTER TABLE "payment_events" ALTER COLUMN "from_status" TYPE "payment_status" USING (${toOld('from_status')})::"payment_status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payment_events" ALTER COLUMN "to_status" TYPE "payment_status" USING (${toOld('to_status')})::"payment_status"`,
    );
    await queryRunner.query(`DROP TYPE "payment_status_new"`);

    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_payments_active_per_order" ON "payments" ("order_id") WHERE "status" IN ('created', 'processing', 'pending', 'approved')`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_payments_status_created" ON "payments" ("status", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_payments_parked" ON "payments" ("updated_at") WHERE "status" = 'created' AND "failure_code" IS NOT NULL`,
    );
  }
}
