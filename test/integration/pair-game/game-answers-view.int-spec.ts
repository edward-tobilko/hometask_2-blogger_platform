import { randomUUID } from 'node:crypto';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import { configModule } from 'src/config/dynamic-config.module';
import { CoreModule } from 'src/core/core.module';
import { QuizGameModule } from 'src/modules/quiz-game/quiz-game.module';
import { AnswerStatuses } from 'src/core/enums/answer-status.enum';
import { ConnectToPairCommand } from 'src/modules/quiz-game/pair-game/application/use-cases/connect-to-pair.use-case';
import { CreateAnswerCommand } from 'src/modules/quiz-game/pair-game/application/use-cases/create-answer.use-case';
import { GetMyCurrentGameQuery } from 'src/modules/quiz-game/pair-game/application/queries/get-my-current-game.query';
import { GetPairGameByIdQuery } from 'src/modules/quiz-game/pair-game/application/queries/get-pair-game-by-id.query';
import { QUESTIONS_PER_GAME } from 'src/modules/quiz-game/pair-game/domain/constants';

import { seedQuestions } from 'test/helpers/questions-seed.helper';

// * seedQuestions кладёт correct_answers = ["answer"] каждому вопросу.
const CORRECT = 'answer';
const WRONG = 'wrong';

describe('Pair game — answers in game view (integration)', () => {
  let moduleRef: TestingModule;
  let commandBus: CommandBus;
  let queryBus: QueryBus;
  let dataSource: DataSource;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [configModule, CoreModule, QuizGameModule],
    }).compile();

    await moduleRef.init();

    commandBus = moduleRef.get(CommandBus);
    queryBus = moduleRef.get(QueryBus);
    dataSource = moduleRef.get(DataSource);
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE TABLE answers, game_questions, players_progress, quiz_games, quiz_questions RESTART IDENTITY CASCADE',
    );

    await seedQuestions(dataSource, QUESTIONS_PER_GAME);
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  const connect = (userId: string) =>
    commandBus.execute(new ConnectToPairCommand(userId));

  const answer = (userId: string, text: string) =>
    commandBus.execute(new CreateAnswerCommand({ answer: text }, userId));

  const getMyCurrent = (userId: string) =>
    queryBus.execute(new GetMyCurrentGameQuery(userId));

  const getById = (gameId: string, userId: string) =>
    queryBus.execute(new GetPairGameByIdQuery(gameId, userId));

  const startGame = async () => {
    const firstUserId = randomUUID();
    const secondUserId = randomUUID();

    const { id: gameId } = await connect(firstUserId);

    await connect(secondUserId);

    return { gameId, firstUserId, secondUserId };
  };

  it('answers are empty right after the game starts', async () => {
    const { firstUserId } = await startGame();

    const view = await getMyCurrent(firstUserId);

    expect(view.firstPlayerProgress.answers).toEqual([]);
    expect(view.secondPlayerProgress?.answers).toEqual([]);
  });

  it('shows answer with questionId from "questions", status and ISO addedAt', async () => {
    const { firstUserId } = await startGame();

    const sent = await answer(firstUserId, CORRECT);
    const view = await getMyCurrent(firstUserId);

    expect(view.firstPlayerProgress.answers).toEqual([
      {
        questionId: view.questions?.[0].id, // тот же id, что в questions[] — клиент связывает ответ с вопросом;
        answerStatus: AnswerStatuses.Correct,
        addedAt: sent.addedAt.toISOString(),
      },
    ]);
  });

  it('answers are in question order and match questions[] one by one', async () => {
    const { firstUserId } = await startGame();

    const statuses = [CORRECT, WRONG, CORRECT];

    for (const text of statuses) {
      await answer(firstUserId, text);
    }

    const view = await getMyCurrent(firstUserId);
    const answers = view.firstPlayerProgress.answers;

    expect(answers.map((answer) => answer.questionId)).toEqual(
      view.questions?.slice(0, statuses.length).map((question) => question.id),
    );
    expect(answers.map((answer) => answer.answerStatus)).toEqual([
      AnswerStatuses.Correct,
      AnswerStatuses.Incorrect,
      AnswerStatuses.Correct,
    ]);
    expect(view.firstPlayerProgress.score).toBe(2);
  });

  it('each player sees only own answers in own progress', async () => {
    const { firstUserId, secondUserId } = await startGame();

    await answer(firstUserId, CORRECT);
    await answer(firstUserId, CORRECT);
    await answer(secondUserId, WRONG);

    const view = await getMyCurrent(secondUserId);

    expect(view.firstPlayerProgress.player.id).toBe(firstUserId);
    expect(view.firstPlayerProgress.answers).toHaveLength(2);

    expect(view.secondPlayerProgress?.player.id).toBe(secondUserId);
    expect(view.secondPlayerProgress?.answers).toEqual([
      expect.objectContaining({
        questionId: view.questions?.[0].id,
        answerStatus: AnswerStatuses.Incorrect,
      }),
    ]);
  });

  it('"game by id" returns the same answers as "my-current"', async () => {
    const { gameId, firstUserId, secondUserId } = await startGame();

    await answer(firstUserId, CORRECT);
    await answer(secondUserId, WRONG);

    const current = await getMyCurrent(firstUserId);
    const byId = await getById(gameId, secondUserId);

    expect(byId.firstPlayerProgress.answers).toEqual(
      current.firstPlayerProgress.answers,
    );
    expect(byId.secondPlayerProgress?.answers).toEqual(
      current.secondPlayerProgress?.answers,
    );
  });
});
