import { randomUUID } from 'node:crypto';
import { CommandBus } from '@nestjs/cqrs';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource, Repository } from 'typeorm';

import { configModule } from 'src/config/dynamic-config.module';
import { CoreModule } from 'src/core/core.module';
import { QuizGameModule } from 'src/modules/quiz-game/quiz-game.module';
import { DomainExceptionCode } from 'src/core/exceptions/domain.exception-codes';
import { AnswerStatuses } from 'src/core/enums/answer-status.enum';
import { ConnectToPairCommand } from 'src/modules/quiz-game/pair-game/application/use-cases/connect-to-pair.use-case';
import { CreateAnswerCommand } from 'src/modules/quiz-game/pair-game/application/use-cases/create-answer.use-case';
import { AnswerOrmEntity } from 'src/modules/quiz-game/pair-game/infrastructure/schemas/answer-orm.entity';
import { PlayerProgressOrmEntity } from 'src/modules/quiz-game/pair-game/infrastructure/schemas/player-progress-orm.entity';
import { PairGameRepository } from 'src/modules/quiz-game/pair-game/infrastructure/repositories/pair-game.repo';
import { QUESTIONS_PER_GAME } from 'src/modules/quiz-game/pair-game/domain/constants';

import { seedQuestions } from 'test/helpers/questions-seed.helper';

// * seedQuestions кладёт correct_answers = ["answer"] каждому вопросу.
const CORRECT = 'answer';
const WRONG = 'wrong';

describe('Pair game — send answer (integration)', () => {
  let moduleRef: TestingModule;
  let commandBus: CommandBus;
  let dataSource: DataSource;
  let answersRepo: Repository<AnswerOrmEntity>;
  let progressRepo: Repository<PlayerProgressOrmEntity>;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [configModule, CoreModule, QuizGameModule],
    }).compile();

    await moduleRef.init();

    commandBus = moduleRef.get(CommandBus);
    dataSource = moduleRef.get(DataSource);
    answersRepo = dataSource.getRepository(AnswerOrmEntity);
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

  // * Два игрока -> игра Active, 5 вопросов назначены.
  const startGame = async () => {
    const firstUserId = randomUUID();
    const secondUserId = randomUUID();

    const { id: gameId } = await connect(firstUserId);

    await connect(secondUserId);

    return { gameId, firstUserId, secondUserId };
  };

  // * questions.id игры в порядке position — именно их ждёт контракт в questionId.
  const findGameQuestionIds = async (gameId: string): Promise<string[]> => {
    const rows = await dataSource.query<{ question_id: string }[]>(
      'SELECT question_id FROM game_questions WHERE game_id = $1 ORDER BY position',
      [gameId],
    );

    return rows.map((row) => row.question_id);
  };

  const findScore = async (gameId: string, userId: string) =>
    (await progressRepo.findOneByOrFail({ gameId, userId })).score;

  it('403 when user has no game', async () => {
    await expect(answer(randomUUID(), CORRECT)).rejects.toMatchObject({
      code: DomainExceptionCode.Forbidden,
    });
  });

  it('403 while game is waiting for second player', async () => {
    const userId = randomUUID();

    await connect(userId);

    await expect(answer(userId, CORRECT)).rejects.toMatchObject({
      code: DomainExceptionCode.Forbidden,
    });

    expect(await answersRepo.count()).toBe(0);
  });

  it('correct answer: returns first question, Correct, adds a point', async () => {
    const { gameId, firstUserId } = await startGame();
    const [firstQuestionId] = await findGameQuestionIds(gameId);

    const result = await answer(firstUserId, CORRECT);

    expect(result).toEqual({
      questionId: firstQuestionId, // questions.id, а не game_questions.id;
      answerStatus: AnswerStatuses.Correct,
      addedAt: expect.any(Date),
    });
    expect(await findScore(gameId, firstUserId)).toBe(1);
    expect(await answersRepo.count()).toBe(1);
  });

  it('incorrect answer: Incorrect, score stays 0, answer is still saved', async () => {
    const { gameId, firstUserId } = await startGame();

    const result = await answer(firstUserId, WRONG);

    expect(result.answerStatus).toBe(AnswerStatuses.Incorrect);
    expect(await findScore(gameId, firstUserId)).toBe(0);
    expect(await answersRepo.count()).toBe(1);
  });

  it('accepts answer with surrounding spaces and different case', async () => {
    const { firstUserId } = await startGame();

    const result = await answer(firstUserId, '  ANSWER  ');

    expect(result.answerStatus).toBe(AnswerStatuses.Correct);
  });

  it('answers go through questions in position order and score sums up', async () => {
    const { gameId, firstUserId } = await startGame();
    const questionIds = await findGameQuestionIds(gameId);

    const answered: string[] = [];

    for (const text of [CORRECT, WRONG, CORRECT, WRONG, CORRECT]) {
      const { questionId } = await answer(firstUserId, text);
      answered.push(questionId);
    }

    expect(answered).toEqual(questionIds);
    expect(await findScore(gameId, firstUserId)).toBe(3);
  });

  it('403 on answer after all questions are answered, nothing extra saved', async () => {
    const { gameId, firstUserId } = await startGame();

    for (let i = 0; i < QUESTIONS_PER_GAME; i++) {
      await answer(firstUserId, CORRECT);
    }

    await expect(answer(firstUserId, CORRECT)).rejects.toMatchObject({
      code: DomainExceptionCode.Forbidden,
    });

    expect(await answersRepo.count()).toBe(QUESTIONS_PER_GAME);
    expect(await findScore(gameId, firstUserId)).toBe(QUESTIONS_PER_GAME);
  });

  it("players progress independently: one player's answers do not move the other's question", async () => {
    const { gameId, firstUserId, secondUserId } = await startGame();
    const [firstQuestionId] = await findGameQuestionIds(gameId);

    await answer(firstUserId, CORRECT);
    await answer(firstUserId, CORRECT);

    const { questionId } = await answer(secondUserId, WRONG);

    expect(questionId).toBe(firstQuestionId);
    expect(await findScore(gameId, firstUserId)).toBe(2);
    expect(await findScore(gameId, secondUserId)).toBe(0);
  });

  // * Promise.all — 5 ответов одного игрока одновременно (двойной клик / ретраи клиента): FOR UPDATE на progress выстраивает их в очередь.
  it('simultaneous answers of one player each get their own question', async () => {
    const { gameId, firstUserId } = await startGame();
    const questionIds = await findGameQuestionIds(gameId);

    const results = await Promise.all(
      Array.from({ length: QUESTIONS_PER_GAME }, () =>
        answer(firstUserId, CORRECT),
      ),
    );

    expect(results.map((r) => r.questionId).sort()).toEqual(
      [...questionIds].sort(),
    ); // каждый вопрос получил ровно один ответ;
    expect(await answersRepo.count()).toBe(QUESTIONS_PER_GAME);
    expect(await findScore(gameId, firstUserId)).toBe(QUESTIONS_PER_GAME); // ни один +1 не потерялся;
  });

  it('rolls back the answer when saving score fails', async () => {
    const { gameId, firstUserId } = await startGame();

    jest
      .spyOn(moduleRef.get(PairGameRepository), 'savePlayerProgress')
      .mockRejectedValueOnce(new Error('progress save failed'));

    await expect(answer(firstUserId, CORRECT)).rejects.toThrow(
      'progress save failed',
    );

    expect(await answersRepo.count()).toBe(0);
    expect(await findScore(gameId, firstUserId)).toBe(0);
  });
});
