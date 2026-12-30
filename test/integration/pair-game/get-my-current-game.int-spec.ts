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

  // * Вопросы игры из БД в порядке position.
  const findGameQuestionIds = async (gameId: string): Promise<string[]> => {
    const rows = await moduleRef
      .get(DataSource)
      .query<
        { question_id: string }[]
      >('SELECT question_id FROM game_questions WHERE game_id = $1 ORDER BY position', [gameId]);

    return rows.map((row) => row.question_id);
  };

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
      questions: null, // вопросы назначаются только при подключении второго игрока;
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

  it('returns 5 assigned questions as { id, body } in position order for active game', async () => {
    const dataSource = moduleRef.get(DataSource);

    const creatorId = await seedUser(dataSource, 'creator');
    const joinerId = await seedUser(dataSource, 'joiner');

    const { id } = await connect(creatorId);

    await connect(joinerId);

    const view = await getMyCurrent(creatorId);

    expect(view.questions).toHaveLength(QUESTIONS_PER_GAME);
    expect(view.questions?.map((q: { id: string }) => q.id)).toEqual(
      await findGameQuestionIds(id),
    );

    for (const question of view.questions ?? []) {
      expect(question).toEqual({
        id: expect.any(String),
        body: expect.stringMatching(/^Question \d+$/),
      }); // только id + body — без correctAnswers (иначе утечка ответов игроку);
    }
  });

  it('returns only questions of own game when several games are active', async () => {
    const dataSource = moduleRef.get(DataSource);

    await seedQuestions(dataSource, QUESTIONS_PER_GAME); // 10 опубликованных — у игр могут быть разные наборы;

    const [a1, a2, b1, b2] = await Promise.all(
      ['a1', 'a2', 'b1', 'b2'].map((login) => seedUser(dataSource, login)),
    );

    const { id: gameA } = await connect(a1);

    await connect(a2);

    const { id: gameB } = await connect(b1);

    await connect(b2);

    const viewA = await getMyCurrent(a1);
    const viewB = await getMyCurrent(b1);

    expect(viewA.questions?.map((q: { id: string }) => q.id)).toEqual(
      await findGameQuestionIds(gameA),
    );
    expect(viewB.questions?.map((q: { id: string }) => q.id)).toEqual(
      await findGameQuestionIds(gameB),
    );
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
