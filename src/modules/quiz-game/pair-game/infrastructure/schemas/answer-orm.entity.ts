import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { GameQuestionOrmEntity } from './game-question-orm.entity';
import { PlayerProgressOrmEntity } from './player-progress-orm.entity';
import { AnswerStatuses } from 'src/core/enums/answer-status.enum';

@Unique('UQ_answers_player_progress_id_game_question_id', [
  'playerProgressId',
  'gameQuestionId',
])
@Entity({ name: 'answers' })
export class AnswerOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'game_question_id', type: 'uuid' })
  gameQuestionId!: string;

  @Column({ name: 'player_progress_id', type: 'uuid' })
  playerProgressId!: string;

  @Column({ name: 'answer_status', type: 'enum', enum: AnswerStatuses })
  answerStatus!: AnswerStatuses;

  @CreateDateColumn({ name: 'added_at', type: 'timestamptz' })
  addedAt!: Date;

  @ManyToOne(() => GameQuestionOrmEntity, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'game_question_id',
    foreignKeyConstraintName: 'FK_answers_game_question_id',
  })
  gameQuestion!: GameQuestionOrmEntity;

  @ManyToOne(() => PlayerProgressOrmEntity, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'player_progress_id',
    foreignKeyConstraintName: 'FK_answers_player_progress_id',
  })
  playerProgress!: PlayerProgressOrmEntity;

  static createAnswer(
    gameQuestionId: string,
    playerProgressId: string,
    answerStatus: AnswerStatuses,
  ): AnswerOrmEntity {
    const entity = new AnswerOrmEntity();

    entity.gameQuestionId = gameQuestionId;
    entity.playerProgressId = playerProgressId;
    entity.answerStatus = answerStatus;
    entity.addedAt = new Date();

    return entity;
  }
}
