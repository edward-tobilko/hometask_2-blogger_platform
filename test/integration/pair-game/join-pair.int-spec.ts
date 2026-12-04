import { randomUUID } from 'node:crypto';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource, Repository } from 'typeorm';

import { configModule } from 'src/config/dynamic-config.module';
import { CoreModule } from 'src/core/core.module';
import { QuizGameModule } from 'src/modules/quiz-game/quiz-game.module';
import { ConnectToPairCommand } from 'src/modules/quiz-game/pair-game/application/use-cases/connect-to-pair.use-case';
import { GetMyCurrentGameQuery } from 'src/modules/quiz-game/pair-game/application/queries/get-my-current-game.query';
import { GameOrmEntity } from 'src/modules/quiz-game/pair-game/infrastructure/schemas/game-orm.entity';
import { PlayerProgressOrmEntity } from 'src/modules/quiz-game/pair-game/infrastructure/schemas/player-progress-orm.entity';
import { PairGameRepository } from 'src/modules/quiz-game/pair-game/infrastructure/repositories/pair-game.repo';
import { GameStatusEnum } from 'src/modules/quiz-game/pair-game/domain/game-status.enum';
import { QUESTIONS_PER_GAME } from 'src/modules/quiz-game/pair-game/domain/constants';

import { seedQuestions } from 'test/helpers/questions-seed.helper';

describe('Pair game — second player joins pending game (integration)', () => {
  let moduleRef: TestingModule;
  let commandBus: CommandBus;
  let queryBus: QueryBus;
  let gamesRepo: Repository<GameOrmEntity>;
  let progressRepo: Repository<PlayerProgressOrmEntity>;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [configModule, CoreModule, QuizGameModule],
    }).compile();

    await moduleRef.init();

    commandBus = moduleRef.get(CommandBus);
    queryBus = moduleRef.get(QueryBus);
    gamesRepo = moduleRef.get(DataSource).getRepository(GameOrmEntity);
    progressRepo = moduleRef
      .get(DataSource)
      .getRepository(PlayerProgressOrmEntity);
  });

  beforeEach(async () => {
    await gamesRepo.query(
      'TRUNCATE TABLE game_questions, players_progress, quiz_games, quiz_questions RESTART IDENTITY CASCADE',
    );

    await seedQuestions(moduleRef.get(DataSource), QUESTIONS_PER_GAME); // без опубликованных вопросов второй игрок не присоединится;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  const connect = (userId: string) =>
    commandBus.execute(new ConnectToPairCommand(userId));

  const getMyCurrent = (userId: string) =>
    queryBus.execute(new GetMyCurrentGameQuery(userId));

  // * Две ожидающие игры одновременно через API не получить (второй connect присоединится к первой) — сидим SQL-ом;
  const seedPendingGame = async (pairCreatedDate: Date): Promise<string> => {
    const [row] = await gamesRepo.query<{ id: string }[]>(
      `INSERT INTO quiz_games (status, pair_created_date)
         VALUES ($1, $2)
         RETURNING id`,
      [GameStatusEnum.PENDING_SECOND_PLAYER, pairCreatedDate],
    );

    await progressRepo.insert({ gameId: row.id, userId: randomUUID() });

    return row.id;
  };

  it('second player joins the pending game instead of creating a new one', async () => {
    const firstUserId = randomUUID();
    const secondUserId = randomUUID();

    const { id: pendingId } = await connect(firstUserId);
    const { id: joinedId } = await connect(secondUserId);

    expect(joinedId).toBe(pendingId);
    expect(await gamesRepo.count()).toBe(1);
  });

  it('switches game to Active and sets startGameDate', async () => {
    const { id } = await connect(randomUUID());

    await connect(randomUUID());

    const game = await gamesRepo.findOneByOrFail({ id });

    expect(game.status).toBe(GameStatusEnum.ACTIVE);
    expect(game.startGameDate).toBeInstanceOf(Date);
    expect(game.finishGameDate).toBeNull();
  });

  it('adds progress of the second player to the same game', async () => {
    const firstUserId = randomUUID();
    const secondUserId = randomUUID();

    const { id } = await connect(firstUserId);
    await connect(secondUserId);

    const progress = await progressRepo.findBy({ gameId: id });

    expect(progress.map((p) => p.userId).sort()).toEqual(
      [firstUserId, secondUserId].sort(),
    );
    expect(progress.every((p) => p.score === 0)).toBe(true);
  });

  it('both players see the same Active game as current', async () => {
    const firstUserId = randomUUID();
    const secondUserId = randomUUID();

    const { id } = await connect(firstUserId);
    await connect(secondUserId);

    const firstView = await getMyCurrent(firstUserId);
    const secondView = await getMyCurrent(secondUserId);

    expect(firstView).toMatchObject({ id, status: GameStatusEnum.ACTIVE });
    expect(secondView).toEqual(firstView);
  });

  it('third player creates a new pending game, does not join the Active one', async () => {
    const { id: activeId } = await connect(randomUUID());
    await connect(randomUUID());

    const { id: thirdId } = await connect(randomUUID());

    const third = await gamesRepo.findOneByOrFail({ id: thirdId });

    expect(thirdId).not.toBe(activeId);
    expect(third.status).toBe(GameStatusEnum.PENDING_SECOND_PLAYER);
    expect(await progressRepo.countBy({ gameId: activeId })).toBe(2);
  });

  it('joins the oldest pending game first', async () => {
    const now = Date.now();

    const newerId = await seedPendingGame(new Date(now - 1000));
    const oldestId = await seedPendingGame(new Date(now - 5000));

    const { id } = await connect(randomUUID());

    expect(id).toBe(oldestId);
    expect((await gamesRepo.findOneByOrFail({ id: newerId })).status).toBe(
      GameStatusEnum.PENDING_SECOND_PLAYER,
    );
  });

  it('keeps game pending when saving second player progress fails', async () => {
    const { id } = await connect(randomUUID());

    jest
      .spyOn(moduleRef.get(PairGameRepository), 'savePlayerProgress')
      .mockRejectedValueOnce(new Error('progress save failed'));

    await expect(connect(randomUUID())).rejects.toThrow('progress save failed');

    const game = await gamesRepo.findOneByOrFail({ id });

    expect(game.status).toBe(GameStatusEnum.PENDING_SECOND_PLAYER);
    expect(game.startGameDate).toBeNull();
    expect(await progressRepo.countBy({ gameId: id })).toBe(1);
  });
});
