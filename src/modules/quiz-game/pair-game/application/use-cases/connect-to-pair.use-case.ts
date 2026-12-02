import { Command, CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { DataSource } from 'typeorm';

import { PairGameRepository } from '../../infrastructure/repositories/pair-game.repo';
import { GameOrmEntity } from '../../infrastructure/schemas/game-orm.entity';
import { PlayerProgressOrmEntity } from '../../infrastructure/schemas/player-progress-orm.entity';
import { DomainException } from 'src/core/exceptions/domain.exception';
import { DomainExceptionCode } from 'src/core/exceptions/domain.exception-codes';

export class ConnectToPairCommand extends Command<{ id: string }> {
  constructor(public userId: string) {
    super();
  }
}

@CommandHandler(ConnectToPairCommand)
export class ConnectToPairUseCase implements ICommandHandler<
  ConnectToPairCommand,
  { id: string }
> {
  constructor(
    private pairGameRepo: PairGameRepository,
    private dataSource: DataSource,
  ) {}

  async execute({ userId }: ConnectToPairCommand): Promise<{ id: string }> {
    const isGameProgress =
      await this.pairGameRepo.findUnfinishedGameProgressByUserId(userId);

    // * При повторном создании игры (connection end-point), делаем проверку на 403.
    if (isGameProgress) {
      throw new DomainException({
        code: DomainExceptionCode.Forbidden,
        message: `Current user is already participating in active pair`,
      });
    }

    // * Одна транзакция (все или ничего) / одно чтение с гонкой / две записи:
    const joinedGame = await this.dataSource.transaction(async (manager) => {
      // * 1. Ищу чужую ожидающую игру.
      const pendingGame = await this.pairGameRepo.findPendingGame(manager); // SELECT ... FOR UPDATE SKIP LOCKED — лочит G1;

      // * 2. Если нашлась -> присоединяюсь и сразу выхожу.
      if (pendingGame) {
        // * 2.1 Меняю состояние игры (entity) в "Active" в памяти.
        pendingGame.updateStatusGame();

        // * 2.2 Сохраняю игру в бд.
        await this.pairGameRepo.saveGame(pendingGame, manager);

        // * 2.3 Создаю фабрикой второго игрока.
        const secondPlayerProgressEntity =
          PlayerProgressOrmEntity.createPlayerProgress(pendingGame.id, userId);

        // * 2.4 Сохраняю игрока в бд.
        await this.pairGameRepo.savePlayerProgress(
          secondPlayerProgressEntity,
          manager,
        );

        // TODO: назначить 5 вопросов

        // * 2.5 Ранний выход — до создания новой игры дело не доходит.
        return {
          id: pendingGame.id,
        };
      }
    });

    // * 3. Сохранил и вернул результат, а если игра не нашлась, колбэк ничего не возвращает, joinedGame будет undefined, и код пойдёт создавать новую игру.
    if (joinedGame) return joinedGame;

    // * 4. Если никто не ждет -> создаю свою игру в памяти.
    const gameEntity = GameOrmEntity.createPairGame();

    await this.dataSource.transaction(async (manager) => {
      await this.pairGameRepo.saveGame(gameEntity, manager);

      const firstPlayerProgressEntity =
        PlayerProgressOrmEntity.createPlayerProgress(gameEntity.id, userId);

      await this.pairGameRepo.savePlayerProgress(
        firstPlayerProgressEntity,
        manager,
      );
    });

    return {
      id: gameEntity.id,
    };
  }
}
