import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCreatedAtToPlayersProgress1796585763821 implements MigrationInterface {
  name = 'AddCreatedAtToPlayersProgress1796585763821';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "players_progress" ADD "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT clock_timestamp()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "players_progress" DROP COLUMN "created_at"`,
    );
  }
}
