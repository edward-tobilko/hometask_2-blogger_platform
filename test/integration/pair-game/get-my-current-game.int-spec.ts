import { randomUUID } from 'node:crypto';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource, Repository } from 'typeorm';

import { configModule } from 'src/config/dynamic-config.module';
import { CoreModule } from 'src/core/core.module';
import { QuizGameModule } from 'src/modules/quiz-game/quiz-game.module';
import { DomainExceptionCode } from 'src/core/exceptions/domain.exception-codes';
import { ConnectToPairCommand } from 'src/modules/quiz-game/pair-game/application/use-cases/connect-to-pair.use-case';
import { GetMyCurrentGameQuery } from 'src/modules/quiz-game/pair-game/application/queries/get-my-current-game.query';
import { GameOrmEntity } from 'src/modules/quiz-game/pair-game/infrastructure/schemas/game-orm.entity';
import { GameStatusEnum } from 'src/modules/quiz-game/pair-game/domain/game-status.enum';

describe('Pair game — my current game (integration)', () => {
  let moduleRef: TestingModule;
  let commandBus: CommandBus;
  let queryBus: QueryBus;
  let gamesRepo: Repository<GameOrmEntity>;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [configModule, CoreModule, QuizGameModule],
    }).compile();

    await moduleRef.init();

    commandBus = moduleRef.get(CommandBus);
    queryBus = moduleRef.get(QueryBus);
    gamesRepo = moduleRef.get(DataSource).getRepository(GameOrmEntity);
  });

  beforeEach(async () => {
    await gamesRepo.query(
      'TRUNCATE TABLE players_progress, quiz_games RESTART IDENTITY CASCADE',
    );
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  const connect = (userId: string) =>
    commandBus.execute(new ConnectToPairCommand(userId));

  const getMyCurrent = (userId: string) =>
    queryBus.execute(new GetMyCurrentGameQuery(userId));

  const setGameStatus = (id: string, status: GameStatusEnum) =>
    gamesRepo.update({ id }, { status });

  it('returns pending game view right after connection', async () => {
    const userId = randomUUID();
    const { id } = await connect(userId);

    const view = await getMyCurrent(userId);

    expect(view).toEqual({
      id,
      status: GameStatusEnum.PENDING_SECOND_PLAYER,
      pairCreatedDate: expect.stringMatching(/Z$/),
      startGameDate: null,
      finishGameDate: null,
    });
  });

  it('returns active game as current too', async () => {
    const userId = randomUUID();
    const { id } = await connect(userId);

    await setGameStatus(id, GameStatusEnum.ACTIVE);

    const view = await getMyCurrent(userId);

    expect(view).toMatchObject({ id, status: GameStatusEnum.ACTIVE });
  });

  it('throws NotFound (404) when user has no game at all', async () => {
    await expect(getMyCurrent(randomUUID())).rejects.toMatchObject({
      code: DomainExceptionCode.NotFound,
    });
  });

  it('throws NotFound (404) when the only game of user is finished', async () => {
    const userId = randomUUID();
    const { id } = await connect(userId);

    await setGameStatus(id, GameStatusEnum.FINISHED);

    await expect(getMyCurrent(userId)).rejects.toMatchObject({
      code: DomainExceptionCode.NotFound,
    });
  });

  it('returns unfinished game, not an older finished one', async () => {
    const userId = randomUUID();

    const { id: finishedId } = await connect(userId);
    await setGameStatus(finishedId, GameStatusEnum.FINISHED);

    const { id: currentId } = await connect(userId);

    const view = await getMyCurrent(userId);

    expect(view.id).toBe(currentId);
  });

  it('does not return a game of another user', async () => {
    await connect(randomUUID()); // игра чужого пользователя;

    await expect(getMyCurrent(randomUUID())).rejects.toMatchObject({
      code: DomainExceptionCode.NotFound,
    });
  });
});
