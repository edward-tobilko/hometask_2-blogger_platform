import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { GameOrmEntity } from '../schemas/game-orm.entity';
import { GameStatusEnum } from '../../domain/game-status.enum';
import { PlayerProgressOrmEntity } from '../schemas/player-progress-orm.entity';
import { GameQuestionOrmEntity } from '../schemas/game-question-orm.entity';
import { PairGameReadModel } from '../../application/queries/dto/pair-game.read-model';

@Injectable()
export class PairGameQueryRepository {
  constructor(
    @InjectRepository(GameOrmEntity)
    private readonly gameQueryRepo: Repository<GameOrmEntity>,

    @InjectRepository(PlayerProgressOrmEntity)
    private readonly playerProgressRepo: Repository<PlayerProgressOrmEntity>,

    @InjectRepository(GameQuestionOrmEntity)
    private readonly gameQuestionRepo: Repository<GameQuestionOrmEntity>,
  ) {}

  private async buildGameReadModel(
    game: GameOrmEntity,
  ): Promise<PairGameReadModel> {
    // * Запрашиваем игроков игры, у каждого внутри список его ответов, а у каждого ответа — карточку вопроса.
    const playerProgress = await this.playerProgressRepo.find({
      where: { gameId: game.id }, // только игроки текущей игры;
      order: {
        createdAt: 'ASC', // сначала первый игрок, потом второй;
        answers: { gameQuestion: { position: 'ASC' } }, // ответы внутри игрока — по номеру вопроса 1, 2, 3, 4, 5;
      },
      select: { userId: true, score: true, answers: true }, // из игрока возьми только userId и score + ответы целиком;
      relations: { answers: { gameQuestion: true } }, // 2 LEFT JOIN (AnswerOrmEntity and GameQuestionOrmEntity);
    });

    const gameQuestions = await this.gameQuestionRepo.find({
      where: { gameId: game.id },
      relations: { question: true },
      select: { question: { id: true, body: true } },
      order: { position: 'ASC' },
    });

    return {
      id: game.id,
      status: game.status,
      pairCreatedDate: game.pairCreatedDate.toISOString(),
      startGameDate: game.startGameDate?.toISOString() ?? null,
      finishGameDate: game.finishGameDate?.toISOString() ?? null,
      players: playerProgress.map((pp) => ({
        userId: pp.userId,
        score: pp.score,
        answers: pp.answers.map((answer) => ({
          questionId: answer.gameQuestion.questionId,
          answerStatus: answer.answerStatus,
          addedAt: answer.addedAt.toISOString(),
        })),
      })),
      questions: gameQuestions.map((question) => ({
        id: question.question.id,
        body: question.question.body,
      })),
    };
  }

  async findMyCurrentUnfinishedGame(
    userId: string,
  ): Promise<PairGameReadModel | null> {
    const pairGameInstance = await this.gameQueryRepo
      .createQueryBuilder('pg')
      .select([
        'pg.id',
        'pg.status',
        'pg.pairCreatedDate',
        'pg.startGameDate',
        'pg.finishGameDate',
      ])
      .innerJoin(
        'players_progress',
        'pp',
        'pp.game_id = pg.id AND pp.user_id = :userId',
        { userId },
      )
      .where('pg.status IN (:...statuses)', {
        statuses: [GameStatusEnum.PENDING_SECOND_PLAYER, GameStatusEnum.ACTIVE],
      })
      .getOne();

    if (!pairGameInstance) return null;

    return this.buildGameReadModel(pairGameInstance);
  }

  async findPairGameById(id: string): Promise<PairGameReadModel | null> {
    const pairGameInstance = await this.gameQueryRepo.findOneBy({ id });

    if (!pairGameInstance) return null;

    return this.buildGameReadModel(pairGameInstance);
  }
}
