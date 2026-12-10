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
import { seedQuestions } from 'test/helpers/questions-seed.helper';
import { QUESTIONS_PER_GAME } from 'src/modules/quiz-game/pair-game/domain/constants';
import { seedUser } from 'test/helpers/users-seed.helper';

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
      'TRUNCATE TABLE game_questions, players_progress, quiz_games, quiz_questions, user_accounts RESTART IDENTITY CASCADE',
    );

    await seedQuestions(moduleRef.get(DataSource), QUESTIONS_PER_GAME); // без опубликованных вопросов второй игрок не присоединится;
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
    const userId = await seedUser(moduleRef.get(DataSource), 'first');
    const { id } = await connect(userId);

    const view = await getMyCurrent(userId);

    expect(view).toEqual({
      id,
      firstPlayerProgress: {
        answers: [],
        player: { id: userId, login: 'first' },
        score: 0,
      },
      secondPlayerProgress: null, // второго игрока ещё нет;
      questions: [], // TODO: по контракту у Pending — null (следующий подшаг: questions);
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

  it('returns both players with logins: creator first, joiner second', async () => {
    const dataSource = moduleRef.get(DataSource);

    const creatorId = await seedUser(dataSource, 'creator');
    const joinerId = await seedUser(dataSource, 'joiner');

    const { id } = await connect(creatorId);

    await connect(joinerId);

    // * Оба игрока видят одну и ту же игру с одинаковым порядком.
    const creatorView = await getMyCurrent(creatorId);
    const joinerView = await getMyCurrent(joinerId);

    expect(creatorView).toMatchObject({
      id,
      firstPlayerProgress: {
        answers: [],
        player: { id: creatorId, login: 'creator' },
        score: 0,
      },
      secondPlayerProgress: {
        answers: [],
        player: { id: joinerId, login: 'joiner' },
        score: 0,
      },
      status: GameStatusEnum.ACTIVE,
      startGameDate: expect.stringMatching(/Z$/),
    });
    expect(joinerView).toEqual(creatorView);
  });

  it('still shows login of a soft-deleted player (game is history)', async () => {
    const dataSource = moduleRef.get(DataSource);

    const userId = await seedUser(dataSource, 'gone');

    await connect(userId);

    await dataSource.query(
      'UPDATE user_accounts SET deleted_at = now() WHERE id = $1',
      [userId],
    );

    const view = await getMyCurrent(userId);

    expect(view.firstPlayerProgress.player).toEqual({
      id: userId,
      login: 'gone',
    });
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
