import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateGameQuestions1796238230450 implements MigrationInterface {
  name = 'CreateGameQuestions1796238230450';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "game_questions" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "game_id" uuid NOT NULL, "question_id" uuid NOT NULL, "position" integer NOT NULL, CONSTRAINT "UQ_game_questions_game_id_position" UNIQUE ("game_id", "position"), CONSTRAINT "UQ_game_questions_game_id_question_id" UNIQUE ("game_id", "question_id"), CONSTRAINT "PK_8655fa1f9639162ee24c3a5582a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `COMMENT ON TABLE "game_questions" IS '5 questions of a game in display order'`,
    );
    await queryRunner.query(
      `ALTER TABLE "game_questions" ADD CONSTRAINT "FK_game_questions_game_id" FOREIGN KEY ("game_id") REFERENCES "quiz_games"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "game_questions" ADD CONSTRAINT "FK_game_questions_question_id" FOREIGN KEY ("question_id") REFERENCES "quiz_questions"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "game_questions" DROP CONSTRAINT "FK_game_questions_question_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "game_questions" DROP CONSTRAINT "FK_game_questions_game_id"`,
    );
    await queryRunner.query(`COMMENT ON TABLE "game_questions" IS NULL`);
    await queryRunner.query(`DROP TABLE "game_questions"`);
  }
}
