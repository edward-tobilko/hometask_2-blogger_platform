import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { GameOrmEntity } from '../schemas/game-orm.entity';
import { GameStatusEnum } from '../../domain/game-status.enum';
import { PlayerProgressOrmEntity } from '../schemas/player-progress-orm.entity';
import { GameQuestionOrmEntity } from '../schemas/game-question-orm.entity';

interface PairGameRaw {
  pg_id: string;
  pg_status: GameStatusEnum;
  pg_pair_created_date: Date; // драйвер pg отдаёт timestamptz как JS Date;
  pg_start_game_date: Date | null;
  pg_finish_game_date: Date | null;
}

// * Промежуточный тип для хендлера.
export interface MyCurrentGameReadModel {
  id: string;
  status: GameStatusEnum;
  pairCreatedDate: string;
  startGameDate: string | null;
  finishGameDate: string | null;
  players: { userId: string; score: number }[];
  questions: { id: string; body: string }[];
}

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

  private async buildGameReadModel() {} // TODO: Refactoring between findMyCurrentUnfinishedGame and findPairGameById methods.

  async findMyCurrentUnfinishedGame(
    userId: string,
  ): Promise<MyCurrentGameReadModel | null> {
    const pairGameRaw = await this.gameQueryRepo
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
      .getRawOne<PairGameRaw>();

    if (!pairGameRaw) return null;

    const playerProgress = await this.playerProgressRepo.find({
      where: { gameId: pairGameRaw.pg_id },
      order: { createdAt: 'ASC' },
      select: { userId: true, score: true },
    });

    const gameQuestions = await this.gameQuestionRepo.find({
      where: { gameId: pairGameRaw.pg_id },
      relations: { question: true },
      select: { question: { id: true, body: true } },
      order: { position: 'ASC' },
    });

    return {
      id: pairGameRaw.pg_id,
      status: pairGameRaw.pg_status,
      pairCreatedDate: pairGameRaw.pg_pair_created_date.toISOString(),
      startGameDate: pairGameRaw.pg_start_game_date?.toISOString() ?? null,
      finishGameDate: pairGameRaw.pg_finish_game_date?.toISOString() ?? null,
      players: playerProgress,
      questions: gameQuestions.map((question) => ({
        id: question.question.id,
        body: question.question.body,
      })),
    };
  }

  async findPairGameById(id: string): Promise<MyCurrentGameReadModel | null> {
    const pairGameInstance = await this.gameQueryRepo.findOneBy({ id });

    if (!pairGameInstance) return null;

    const playerProgress = await this.playerProgressRepo.find({
      where: { gameId: pairGameInstance.id },
      order: { createdAt: 'ASC' },
      select: { userId: true, score: true },
    });

    const gameQuestions = await this.gameQuestionRepo.find({
      where: { gameId: pairGameInstance.id },
      relations: { question: true },
      select: { question: { id: true, body: true } },
      order: { position: 'ASC' },
    });

    return {
      id: pairGameInstance.id,
      status: pairGameInstance.status,
      pairCreatedDate: pairGameInstance.pairCreatedDate.toISOString(),
      startGameDate: pairGameInstance.startGameDate?.toISOString() ?? null,
      finishGameDate: pairGameInstance.finishGameDate?.toISOString() ?? null,
      players: playerProgress,
      questions: gameQuestions.map((question) => ({
        id: question.question.id,
        body: question.question.body,
      })),
    };
  }
}
