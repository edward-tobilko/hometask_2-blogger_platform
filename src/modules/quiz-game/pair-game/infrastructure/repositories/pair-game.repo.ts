import { Injectable } from '@nestjs/common';
import { EntityManager, In, Not } from 'typeorm';

import { GameOrmEntity } from '../schemas/game-orm.entity';
import { PlayerProgressOrmEntity } from '../schemas/player-progress-orm.entity';
import { GameStatusEnum } from '../../domain/game-status.enum';
import { QuestionOrmEntity } from 'src/modules/quiz-game/questions/infrastructure/schemas/question-orm.entity';
import { GameQuestionOrmEntity } from '../schemas/game-question-orm.entity';
import { QUESTIONS_PER_GAME } from '../../domain/constants';
import { AnswerOrmEntity } from '../schemas/answer-orm.entity';

@Injectable()
export class PairGameRepository {
  private static readonly MATCHMAKING_LOCK_KEY = 1001;

  async lockMatchmaking(manager: EntityManager): Promise<void> {
    await manager.query(`SELECT pg_advisory_xact_lock($1)`, [
      PairGameRepository.MATCHMAKING_LOCK_KEY,
    ]); // advisory lock - это замок на число, которое мы сами выбираем;
  }

  async findPendingGame(manager: EntityManager): Promise<GameOrmEntity | null> {
    return manager.getRepository(GameOrmEntity).findOne({
      where: {
        status: GameStatusEnum.PENDING_SECOND_PLAYER,
      },
      order: { pairCreatedDate: 'ASC' }, // самая старая ожидающая игра — тот, кто ждёт дольше всех, получает пару первым;
    });
  }

  async findNextQuestion(
    manager: EntityManager,
    countQuestions: number,
    gameId: string,
  ): Promise<GameQuestionOrmEntity | null> {
    return manager.getRepository(GameQuestionOrmEntity).findOne({
      relations: { question: true },
      where: { gameId, position: countQuestions + 1 },
    });
  }

  async findUnfinishedGameProgressByUserId(
    manager: EntityManager,
    userId: string,
  ): Promise<PlayerProgressOrmEntity | null> {
    return manager.getRepository(PlayerProgressOrmEntity).findOne({
      where: {
        userId,

        // условие на колонку другой таблицы
        game: {
          status: In([
            GameStatusEnum.PENDING_SECOND_PLAYER,
            GameStatusEnum.ACTIVE,
          ]),
        },
      },

      // * JOIN
      relations: { game: true },
    });
  }

  async findPlayerProgressInActiveGameByUserId(
    manager: EntityManager,
    userId: string,
  ): Promise<PlayerProgressOrmEntity | null> {
    return manager.getRepository(PlayerProgressOrmEntity).findOne({
      where: {
        userId,

        game: {
          status: GameStatusEnum.ACTIVE,
        },
      },

      relations: { game: true },
      lock: { mode: 'pessimistic_write' },
    });
  }

  async findRandomPublishedQuestions(
    manager: EntityManager,
  ): Promise<QuestionOrmEntity[]> {
    return manager
      .getRepository(QuestionOrmEntity)
      .createQueryBuilder('qq') // билдер создан только из-за того, что в нативных методах TypeORM (.find()) нету ф-и random();
      .where('qq.published = :published', { published: true }) // метку :published придумываем мы (можно назвать как хотим: :isPublished, { isPublished: true } / :x, { x: true }), обычно называют так же, как поле;
      .orderBy('RANDOM()')
      .limit(QUESTIONS_PER_GAME)
      .getMany();
  }

  async findOpponentPlayerProgress(
    manager: EntityManager,
    userId: string,
    gameId: string,
  ): Promise<PlayerProgressOrmEntity | null> {
    return manager.getRepository(PlayerProgressOrmEntity).findOne({
      where: {
        userId: Not(userId), // покажет опоннента (не под токеном);
        gameId,
      },
    });
  }

  async saveGame(
    entity: GameOrmEntity,
    manager: EntityManager,
  ): Promise<GameOrmEntity> {
    return manager.getRepository(GameOrmEntity).save(entity);
  }

  async savePlayerProgress(
    entity: PlayerProgressOrmEntity,
    manager: EntityManager,
  ): Promise<PlayerProgressOrmEntity> {
    return manager.getRepository(PlayerProgressOrmEntity).save(entity);
  }

  async saveGameQuestions(
    mappedQuestions: GameQuestionOrmEntity[],
    manager: EntityManager,
  ): Promise<GameQuestionOrmEntity[]> {
    return manager.getRepository(GameQuestionOrmEntity).save(mappedQuestions);
  }

  async countAnswersQuestions(
    manager: EntityManager,
    playerProgressId: string,
  ): Promise<number> {
    return manager
      .getRepository(AnswerOrmEntity)
      .count({ where: { playerProgressId } });
  }

  async saveAnswer(
    manager: EntityManager,
    entity: AnswerOrmEntity,
  ): Promise<AnswerOrmEntity> {
    return manager.getRepository(AnswerOrmEntity).save(entity);
  }
}
