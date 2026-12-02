import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';

import { GameOrmEntity } from '../schemas/game-orm.entity';
import { PlayerProgressOrmEntity } from '../schemas/player-progress-orm.entity';
import { GameStatusEnum } from '../../domain/game-status.enum';

@Injectable()
export class PairGameRepository {
  constructor(
    @InjectRepository(GameOrmEntity)
    private gameRepo: Repository<GameOrmEntity>,

    @InjectRepository(PlayerProgressOrmEntity)
    private playerProgressRepo: Repository<PlayerProgressOrmEntity>,
  ) {}

  async findPendingGame(manager: EntityManager): Promise<GameOrmEntity | null> {
    return manager.getRepository(GameOrmEntity).findOne({
      where: {
        status: GameStatusEnum.PENDING_SECOND_PLAYER,
      },
      order: { pairCreatedDate: 'ASC' }, // самая старая ожидающая игра — тот, кто ждёт дольше всех, получает пару первым;
      lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' }, // FOR UPDATE SKIP LOCKED говорит базе: «если строка уже залочена кем-то, не жди, пропусти её и возьми следующую игру в статусе pending»;
    });
  }

  async saveGame(
    entity: GameOrmEntity,
    manager: EntityManager,
  ): Promise<GameOrmEntity> {
    return manager.getRepository(GameOrmEntity).save(entity);
  }

  async findUnfinishedGameProgressByUserId(
    userId: string,
  ): Promise<PlayerProgressOrmEntity | null> {
    return this.playerProgressRepo.findOne({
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

  async savePlayerProgress(
    entity: PlayerProgressOrmEntity,
    manager: EntityManager,
  ): Promise<PlayerProgressOrmEntity> {
    return manager.getRepository(PlayerProgressOrmEntity).save(entity);
  }
}
