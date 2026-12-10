import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { GameOrmEntity } from '../schemas/game-orm.entity';
import { GameStatusEnum } from '../../domain/game-status.enum';
import { PlayerProgressOrmEntity } from '../schemas/player-progress-orm.entity';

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
}

@Injectable()
export class PairGameQueryRepository {
  constructor(
    @InjectRepository(GameOrmEntity)
    private readonly gameQueryRepo: Repository<GameOrmEntity>,

    @InjectRepository(PlayerProgressOrmEntity)
    private readonly playerProgressRepo: Repository<PlayerProgressOrmEntity>,
  ) {}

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

    return {
      id: pairGameRaw.pg_id,
      status: pairGameRaw.pg_status,
      pairCreatedDate: pairGameRaw.pg_pair_created_date.toISOString(),
      startGameDate: pairGameRaw.pg_start_game_date?.toISOString() ?? null,
      finishGameDate: pairGameRaw.pg_finish_game_date?.toISOString() ?? null,
      players: playerProgress,
    };
  }
}
