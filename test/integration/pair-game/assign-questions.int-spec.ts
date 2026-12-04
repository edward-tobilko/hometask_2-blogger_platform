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
import { GameQuestionOrmEntity } from 'src/modules/quiz-game/pair-game/infrastructure/schemas/game-question-orm.entity';
import { PairGameRepository } from 'src/modules/quiz-game/pair-game/infrastructure/repositories/pair-game.repo';
import { GameStatusEnum } from 'src/modules/quiz-game/pair-game/domain/game-status.enum';
import { QUESTIONS_PER_GAME } from 'src/modules/quiz-game/pair-game/domain/constants';

import { seedQuestions } from 'test/helpers/questions-seed.helper';

describe('Pair game — questions assignment (integration)', () => {
  let moduleRef: TestingModule;
  let dataSource: DataSource;
  let commandBus: CommandBus;
  let gamesRepo: Repository<GameOrmEntity>;
  let progressRepo: Repository<PlayerProgressOrmEntity>;
  let gameQuestionsRepo: Repository<GameQuestionOrmEntity>;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [configModule, CoreModule, QuizGameModule],
    }).compile();

    await moduleRef.init();

    dataSource = moduleRef.get(DataSource);
    commandBus = moduleRef.get(CommandBus);
    gamesRepo = dataSource.getRepository(GameOrmEntity);
    progressRepo = dataSource.getRepository(PlayerProgressOrmEntity);
    gameQuestionsRepo = dataSource.getRepository(GameQuestionOrmEntity);
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE TABLE game_questions, players_progress, quiz_games, quiz_questions RESTART IDENTITY CASCADE',
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  const connect = (userId: string) =>
    commandBus.execute(new ConnectToPairCommand(userId));

  // * первый игрок создаёт Pending-игру, второй присоединяется -> игра Active;
  const startGame = async (): Promise<string> => {
    const { id } = await connect(randomUUID());

    await connect(randomUUID());

    return id;
  };

  const findGameQuestions = (gameId: string) =>
    gameQuestionsRepo.find({ where: { gameId }, order: { position: 'ASC' } });

  it('pending game has no questions yet', async () => {
    await seedQuestions(dataSource, 10);

    const { id } = await connect(randomUUID()); // только один коннект игрока;
    const questions = await findGameQuestions(id); // вопроссов нету = 0;

    expect(questions).toHaveLength(0);
  });

  it('assigns 5 questions with positions 1..5 when second player joins', async () => {
    await seedQuestions(dataSource, 10);

    const id = await startGame();
    const questions = await findGameQuestions(id);

    expect(questions.map((q) => q.position)).toEqual([1, 2, 3, 4, 5]);
  });

  it('assigns 5 different questions', async () => {
    await seedQuestions(dataSource, 10);

    const id = await startGame();
    const questionIds = await findGameQuestions(id);

    questionIds.map((q) => q.questionId);

    const uniqueQuestionIds = new Set(questionIds); // Set убирает дубли (все 5 id вопросов разные, то есть ни один вопрос не попал в игру дважды);

    expect(uniqueQuestionIds.size).toBe(QUESTIONS_PER_GAME); // 5;
  });

  it('assigns only published questions', async () => {
    const publishedIds = await seedQuestions(dataSource, QUESTIONS_PER_GAME);

    await seedQuestions(dataSource, 20, false); // неопубликованных больше — при поломке фильтра они почти наверняка попадут в игру;

    const id = await startGame();
    const questionIds = (await findGameQuestions(id)).map((q) => q.questionId);

    expect(questionIds.sort()).toEqual([...publishedIds].sort());
  });

  it('works with exactly 5 published questions', async () => {
    await seedQuestions(dataSource, QUESTIONS_PER_GAME);

    const id = await startGame();

    const gameStatus = (await gamesRepo.findOneByOrFail({ id })).status;

    expect(await findGameQuestions(id)).toHaveLength(QUESTIONS_PER_GAME);
    expect(gameStatus).toBe(GameStatusEnum.ACTIVE);
  });

  it('throws InternalServerError and keeps game pending when fewer than 5 published questions', async () => {
    await seedQuestions(dataSource, QUESTIONS_PER_GAME - 1);
    await seedQuestions(dataSource, 10, false); // неопубликованные не считаются;

    const { id } = await connect(randomUUID());

    await expect(connect(randomUUID())).rejects.toMatchObject({
      code: DomainExceptionCode.InternalServerError,
    });

    const game = await gamesRepo.findOneByOrFail({ id });

    expect(game.status).toBe(GameStatusEnum.PENDING_SECOND_PLAYER);
    expect(game.startGameDate).toBeNull();
    expect(await progressRepo.countBy({ gameId: id })).toBe(1);
    expect(await findGameQuestions(id)).toHaveLength(0);
  });

  it('rolls back joining when saving game questions fails', async () => {
    await seedQuestions(dataSource, 10);

    const { id } = await connect(randomUUID());

    jest
      .spyOn(moduleRef.get(PairGameRepository), 'saveGameQuestions')
      .mockRejectedValueOnce(new Error('questions save failed'));

    await expect(connect(randomUUID())).rejects.toThrow(
      'questions save failed',
    );

    const game = await gamesRepo.findOneByOrFail({ id });

    expect(game.status).toBe(GameStatusEnum.PENDING_SECOND_PLAYER);
    expect(await progressRepo.countBy({ gameId: id })).toBe(1);
  });

  it('forbids deleting a question that was used in a game (RESTRICT)', async () => {
    await seedQuestions(dataSource, QUESTIONS_PER_GAME);

    const id = await startGame();
    const [{ questionId }] = await findGameQuestions(id);

    await expect(
      dataSource.query('DELETE FROM quiz_questions WHERE id = $1', [
        questionId,
      ]),
    ).rejects.toMatchObject({ driverError: { code: '23503' } });
  });

  it('deletes game questions together with the game (CASCADE)', async () => {
    await seedQuestions(dataSource, QUESTIONS_PER_GAME);

    const id = await startGame();

    await gamesRepo.delete({ id });

    expect(await findGameQuestions(id)).toHaveLength(0);
  });
});
