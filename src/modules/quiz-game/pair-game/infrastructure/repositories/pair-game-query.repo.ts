import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { GameOrmEntity } from '../schemas/game-orm.entity';
import { GameStatusEnum } from '../../domain/game-status.enum';
import { PairGameViewModel } from '../../api/view-dto/pair-game.view-dto';

interface PairGameRaw {
  pg_id: string;
  pg_status: GameStatusEnum;
  pg_pair_created_date: Date;
  pg_start_game_date: Date | null;
  pg_finish_game_date: Date | null;
}

@Injectable()
export class PairGameQueryRepository {
  constructor(
    @InjectRepository(GameOrmEntity)
    private readonly gameQueryRepo: Repository<GameOrmEntity>,
  ) {}

  async findMyCurrentUnfinishedGame(
    userId: string,
  ): Promise<PairGameViewModel | null> {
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

    return {
      id: pairGameRaw.pg_id,
      status: pairGameRaw.pg_status,
      pairCreatedDate: pairGameRaw.pg_pair_created_date.toISOString(),
      startGameDate: pairGameRaw.pg_start_game_date?.toISOString() ?? null,
      finishGameDate: pairGameRaw.pg_finish_game_date?.toISOString() ?? null,
    };
  }
}
