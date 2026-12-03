import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddParkedPaymentsIndex1796291768159 implements MigrationInterface {
  name = 'AddParkedPaymentsIndex1796291768159';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "idx_payments_parked" ON "payments"  ("updated_at") WHERE "status" = 'created' AND "failure_code" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."idx_payments_parked"`);
  }
}
