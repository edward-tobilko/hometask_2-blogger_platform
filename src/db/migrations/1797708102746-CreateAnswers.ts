import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAnswers1797708102746 implements MigrationInterface {
  name = 'CreateAnswers1797708102746';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."answers_answer_status_enum" AS ENUM('Correct', 'Incorrect')`,
    );
    await queryRunner.query(
      `CREATE TABLE "answers" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "game_question_id" uuid NOT NULL, "player_progress_id" uuid NOT NULL, "answer_status" "public"."answers_answer_status_enum" NOT NULL, "added_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_answers_player_progress_id_game_question_id" UNIQUE ("player_progress_id", "game_question_id"), CONSTRAINT "PK_9c32cec6c71e06da0254f2226c6" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "answers" ADD CONSTRAINT "FK_answers_game_question_id" FOREIGN KEY ("game_question_id") REFERENCES "game_questions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "answers" ADD CONSTRAINT "FK_answers_player_progress_id" FOREIGN KEY ("player_progress_id") REFERENCES "players_progress"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "answers" DROP CONSTRAINT "FK_answers_player_progress_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "answers" DROP CONSTRAINT "FK_answers_game_question_id"`,
    );
    await queryRunner.query(`DROP TABLE "answers"`);
    await queryRunner.query(`DROP TYPE "public"."answers_answer_status_enum"`);
  }
}
