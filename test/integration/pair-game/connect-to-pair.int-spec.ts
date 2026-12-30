import { randomUUID } from 'node:crypto';
import { CommandBus } from '@nestjs/cqrs';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource, Repository } from 'typeorm';

import { configModule } from 'src/config/dynamic-config.module';
import { CoreModule } from 'src/core/core.module';
import { QuizGameModule } from 'src/modules/quiz-game/quiz-game.module';
import { DomainExceptionCode } from 'src/core/exceptions/domain.exception-codes';
import { ConnectToPairCommand } from 'src/modules/quiz-game/pair-game/application/use-cases/connect-to-pair.use-case';
import { GameOrmEntity } from 'src/modules/quiz-game/pair-game/infrastructure/schemas/game-orm.entity';
import { PlayerProgressOrmEntity } from 'src/modules/quiz-game/pair-game/infrastructure/schemas/player-progress-orm.entity';
import { PairGameRepository } from 'src/modules/quiz-game/pair-game/infrastructure/repositories/pair-game.repo';
import { GameStatusEnum } from 'src/modules/quiz-game/pair-game/domain/game-status.enum';

describe('Pair game — connection (integration)', () => {
  let moduleRef: TestingModule;
  let commandBus: CommandBus;
  let gamesRepo: Repository<GameOrmEntity>;
  let progressRepo: Repository<PlayerProgressOrmEntity>;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [configModule, CoreModule, QuizGameModule],
    }).compile();

    await moduleRef.init();

    commandBus = moduleRef.get(CommandBus);
    gamesRepo = moduleRef.get(DataSource).getRepository(GameOrmEntity);
    progressRepo = moduleRef
      .get(DataSource)
      .getRepository(PlayerProgressOrmEntity);
  });

  beforeEach(async () => {
    await gamesRepo.query(
      'TRUNCATE TABLE players_progress, quiz_games RESTART IDENTITY CASCADE',
    );
  });

  afterEach(() => {
    jest.restoreAllMocks(); // снимаем spyOn, чтобы «сломанный» save не утёк в соседние тесты;
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  // * user_id без FK на user_accounts (другой модуль) — достаточно любого uuid, создавать юзера не нужно;
  const connect = (userId: string) =>
    commandBus.execute(new ConnectToPairCommand(userId));

  const setGameStatus = (id: string, status: GameStatusEnum) =>
    gamesRepo.update({ id }, { status }); // Active / Finished через API пока не получить — только SQL-ом;

  it('creates pending game with first player progress', async () => {
    const userId = randomUUID();

    const { id } = await connect(userId);

    const game = await gamesRepo.findOneByOrFail({ id });
    const progress = await progressRepo.findBy({ gameId: id });

    expect(game).toMatchObject({
      status: GameStatusEnum.PENDING_SECOND_PLAYER,
      startGameDate: null,
      finishGameDate: null,
    });
    expect(game.pairCreatedDate).toBeInstanceOf(Date);

    expect(progress).toHaveLength(1);
    expect(progress[0]).toMatchObject({ userId, score: 0 });
  });

  it('returns id of the created game, not of the user', async () => {
    const userId = randomUUID();

    const { id } = await connect(userId);

    expect(id).not.toBe(userId);
    expect(await gamesRepo.existsBy({ id })).toBe(true);
  });

  it.each([GameStatusEnum.PENDING_SECOND_PLAYER, GameStatusEnum.ACTIVE])(
    'throws Forbidden (403) when user already has a %s game and creates nothing',
    async (status) => {
      const userId = randomUUID();
      const { id } = await connect(userId);

      await setGameStatus(id, status);

      await expect(connect(userId)).rejects.toMatchObject({
        code: DomainExceptionCode.Forbidden,
      });

      expect(await gamesRepo.count()).toBe(1);
      expect(await progressRepo.count()).toBe(1);
    },
  );

  it('allows a new connection after the previous game is finished', async () => {
    const userId = randomUUID();
    const { id: finishedId } = await connect(userId);

    await setGameStatus(finishedId, GameStatusEnum.FINISHED);

    const { id: newId } = await connect(userId);

    expect(newId).not.toBe(finishedId);
    expect(await gamesRepo.count()).toBe(2);
  });

  it('rolls back created game when saving player progress fails', async () => {
    const pairGameRepo = moduleRef.get(PairGameRepository); // тот же singleton, что внедрён в use-case;

    jest
      .spyOn(pairGameRepo, 'savePlayerProgress')
      .mockRejectedValueOnce(new Error('progress save failed'));

    await expect(connect(randomUUID())).rejects.toThrow('progress save failed');

    expect(await gamesRepo.count()).toBe(0);
    expect(await progressRepo.count()).toBe(0);
  });
});
