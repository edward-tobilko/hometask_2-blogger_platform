import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

import { GameOrmEntity } from 'src/modules/quiz-game/pair-game/infrastructure/schemas/game-orm.entity';
import { QuestionOrmEntity } from 'src/modules/quiz-game/questions/infrastructure/schemas/question-orm.entity';

@Unique('UQ_game_questions_game_id_question_id', ['gameId', 'questionId']) // вопрос не повторяется внутри игры;
@Unique('UQ_game_questions_game_id_position', ['gameId', 'position']) // на одной позиции один вопрос;
@Entity({
  name: 'game_questions',
  comment: '5 questions of a game in display order',
})
export class GameQuestionOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'game_id', type: 'uuid' })
  gameId!: string;

  @Column({ name: 'question_id', type: 'uuid' })
  questionId!: string;

  @Column({ type: 'int' })
  position!: number; // порядок вопросов;

  @ManyToOne(() => GameOrmEntity, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'game_id',
    foreignKeyConstraintName: 'FK_game_questions_game_id',
  })
  game!: GameOrmEntity;

  @ManyToOne(() => QuestionOrmEntity, { onDelete: 'RESTRICT' }) // удаление вопроса, который уже был в игре, запрещено;
  @JoinColumn({
    name: 'question_id',
    foreignKeyConstraintName: 'FK_game_questions_question_id',
  })
  question!: QuestionOrmEntity;

  static createGameQuestion(
    gameId: string,
    questionId: string,
    position: number,
  ): GameQuestionOrmEntity {
    const entity = new GameQuestionOrmEntity();

    entity.gameId = gameId;
    entity.questionId = questionId;
    entity.position = position;

    return entity;
  }
}
