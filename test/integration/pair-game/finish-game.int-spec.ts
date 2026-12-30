import { randomUUID } from 'node:crypto';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource, Repository } from 'typeorm';

import { configModule } from 'src/config/dynamic-config.module';
import { CoreModule } from 'src/core/core.module';
import { QuizGameModule } from 'src/modules/quiz-game/quiz-game.module';
import { DomainExceptionCode } from 'src/core/exceptions/domain.exception-codes';
import { ConnectToPairCommand } from 'src/modules/quiz-game/pair-game/application/use-cases/connect-to-pair.use-case';
import { CreateAnswerCommand } from 'src/modules/quiz-game/pair-game/application/use-cases/create-answer.use-case';
import { GetMyCurrentGameQuery } from 'src/modules/quiz-game/pair-game/application/queries/get-my-current-game.query';
import { GetPairGameByIdQuery } from 'src/modules/quiz-game/pair-game/application/queries/get-pair-game-by-id.query';
import { GameOrmEntity } from 'src/modules/quiz-game/pair-game/infrastructure/schemas/game-orm.entity';
import { PlayerProgressOrmEntity } from 'src/modules/quiz-game/pair-game/infrastructure/schemas/player-progress-orm.entity';
import { PairGameRepository } from 'src/modules/quiz-game/pair-game/infrastructure/repositories/pair-game.repo';
import { GameStatusEnum } from 'src/modules/quiz-game/pair-game/domain/game-status.enum';
import { QUESTIONS_PER_GAME } from 'src/modules/quiz-game/pair-game/domain/constants';

import { seedQuestions } from 'test/helpers/questions-seed.helper';
import { delay } from 'test/helpers/delay.helper';

// * seedQuestions кладёт correct_answers = ["answer"] каждому вопросу.
const CORRECT = 'answer';
const WRONG = 'wrong';

describe('Pair game — finish game and bonus (integration)', () => {
  let moduleRef: TestingModule;
  let commandBus: CommandBus;
  let queryBus: QueryBus;
  let dataSource: DataSource;
  let gamesRepo: Repository<GameOrmEntity>;
  let progressRepo: Repository<PlayerProgressOrmEntity>;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [configModule, CoreModule, QuizGameModule],
    }).compile();

    await moduleRef.init();

    commandBus = moduleRef.get(CommandBus);
    queryBus = moduleRef.get(QueryBus);
    dataSource = moduleRef.get(DataSource);
    gamesRepo = dataSource.getRepository(GameOrmEntity);
    progressRepo = dataSource.getRepository(PlayerProgressOrmEntity);
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE TABLE answers, game_questions, players_progress, quiz_games, quiz_questions RESTART IDENTITY CASCADE',
    );

    await seedQuestions(dataSource, QUESTIONS_PER_GAME);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  const connect = (userId: string) =>
    commandBus.execute(new ConnectToPairCommand(userId));

  const answer = (userId: string, text: string) =>
    commandBus.execute(new CreateAnswerCommand({ answer: text }, userId));

  // * Отвечает на все вопросы игры по очереди: texts[i] — ответ на i-й вопрос.
  const answerAll = async (userId: string, texts: string[]) => {
    for (const text of texts) {
      await answer(userId, text);
    }
  };

  const all = (text: string) => Array<string>(QUESTIONS_PER_GAME).fill(text);

  const startGame = async () => {
    const firstUserId = randomUUID();
    const secondUserId = randomUUID();

    const { id: gameId } = await connect(firstUserId);

    await connect(secondUserId);

    return { gameId, firstUserId, secondUserId };
  };

  const findGame = (id: string) => gamesRepo.findOneByOrFail({ id });

  const findScore = async (gameId: string, userId: string) =>
    (await progressRepo.findOneByOrFail({ gameId, userId })).score;

  it('game stays "Active" while only one player answered all questions', async () => {
    const { gameId, firstUserId, secondUserId } = await startGame();

    await answerAll(firstUserId, all(CORRECT));
    await answerAll(
      secondUserId,
      all(CORRECT).slice(0, QUESTIONS_PER_GAME - 1),
    );

    const game = await findGame(gameId);

    expect(game.status).toBe(GameStatusEnum.ACTIVE);
    expect(game.finishGameDate).toBeNull();
    expect(await findScore(gameId, firstUserId)).toBe(QUESTIONS_PER_GAME); // бонус ещё не начислен;
  });

  it('finishes game with "finishGameDate" when both players answered all questions', async () => {
    const { gameId, firstUserId, secondUserId } = await startGame();

    await answerAll(firstUserId, all(CORRECT));
    await answerAll(secondUserId, all(WRONG));

    const game = await findGame(gameId);

    expect(game.status).toBe(GameStatusEnum.FINISHED);
    expect(game.finishGameDate).toBeInstanceOf(Date);
  });

  it('first finisher with at least one correct answer gets +1 bonus', async () => {
    const { gameId, firstUserId, secondUserId } = await startGame();

    await answerAll(firstUserId, [CORRECT, WRONG, WRONG, WRONG, WRONG]); // 1 верный -> 1 балл;
    await answerAll(secondUserId, all(CORRECT)); // 5 баллов, закончил вторым -> без бонуса;

    expect(await findScore(gameId, firstUserId)).toBe(2);
    expect(await findScore(gameId, secondUserId)).toBe(QUESTIONS_PER_GAME);
  });

  it('first finisher without correct answers gets no bonus', async () => {
    const { gameId, firstUserId, secondUserId } = await startGame();

    await answerAll(firstUserId, all(WRONG));
    await answerAll(secondUserId, all(CORRECT));

    expect(await findScore(gameId, firstUserId)).toBe(0);
    expect(await findScore(gameId, secondUserId)).toBe(QUESTIONS_PER_GAME);
  });

  it('bonus goes to whoever finished first, not to the game creator', async () => {
    const { gameId, firstUserId, secondUserId } = await startGame();

    await answerAll(secondUserId, all(CORRECT)); // присоединившийся закончил первым;
    await answerAll(firstUserId, all(CORRECT));

    expect(await findScore(gameId, secondUserId)).toBe(QUESTIONS_PER_GAME + 1);
    expect(await findScore(gameId, firstUserId)).toBe(QUESTIONS_PER_GAME);
  });

  it('finishes game when answers of both players interleave', async () => {
    const { gameId, firstUserId, secondUserId } = await startGame();

    for (let i = 0; i < QUESTIONS_PER_GAME; i++) {
      await answer(firstUserId, CORRECT);
      await answer(secondUserId, CORRECT);
    }

    expect((await findGame(gameId)).status).toBe(GameStatusEnum.FINISHED);
    expect(await findScore(gameId, firstUserId)).toBe(QUESTIONS_PER_GAME + 1);
    expect(await findScore(gameId, secondUserId)).toBe(QUESTIONS_PER_GAME);
  });

  // * Оба отправляют последний ответ одновременно. Задержка перед поиском соперника держит обе транзакции открытыми одновременно: без общей блокировки строки игры каждая увидела бы у соперника 4 ответа и игра зависла бы в "Active" навсегда. С блокировкой вторая ждёт на шаге 1, пока первая не закоммитит.
  it('finishes game when both players send their last answer at the same time', async () => {
    const { gameId, firstUserId, secondUserId } = await startGame();

    const almostAll = all(CORRECT).slice(0, QUESTIONS_PER_GAME - 1);

    await answerAll(firstUserId, almostAll);
    await answerAll(secondUserId, almostAll);

    const repo = moduleRef.get(PairGameRepository);

    const original: PairGameRepository['findOpponentPlayerProgress'] =
      repo.findOpponentPlayerProgress.bind(repo);

    jest
      .spyOn(repo, 'findOpponentPlayerProgress')
      .mockImplementation(async (manager, userId, gameId) => {
        await delay(300);

        return original(manager, userId, gameId);
      });

    await Promise.all([
      answer(firstUserId, CORRECT),
      answer(secondUserId, CORRECT),
    ]);

    const game = await findGame(gameId);
    const scores = [
      await findScore(gameId, firstUserId),
      await findScore(gameId, secondUserId),
    ].sort();

    expect(game.status).toBe(GameStatusEnum.FINISHED);
    expect(scores).toEqual([QUESTIONS_PER_GAME, QUESTIONS_PER_GAME + 1]); // бонус ровно одному;
  });

  it('after finish: "my-current" is 404, game by id shows "Finished", player can connect again', async () => {
    const { gameId, firstUserId, secondUserId } = await startGame();

    await answerAll(firstUserId, all(CORRECT));
    await answerAll(secondUserId, all(CORRECT));

    await expect(
      queryBus.execute(new GetMyCurrentGameQuery(firstUserId)),
    ).rejects.toMatchObject({ code: DomainExceptionCode.NotFound });

    const view = await queryBus.execute(
      new GetPairGameByIdQuery(gameId, firstUserId),
    );

    expect(view.status).toBe(GameStatusEnum.FINISHED);
    expect(view.finishGameDate).toEqual(expect.stringMatching(/Z$/));
    expect(view.firstPlayerProgress.score).toBe(QUESTIONS_PER_GAME + 1);

    const { id: newGameId } = await connect(firstUserId);

    expect(newGameId).not.toBe(gameId);
  });

  it('403 on answer after game is finished', async () => {
    const { firstUserId, secondUserId } = await startGame();

    await answerAll(firstUserId, all(CORRECT));
    await answerAll(secondUserId, all(CORRECT));

    await expect(answer(firstUserId, CORRECT)).rejects.toMatchObject({
      code: DomainExceptionCode.Forbidden,
    });
  });
});
