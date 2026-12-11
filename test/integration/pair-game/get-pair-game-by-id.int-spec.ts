import { randomUUID } from 'node:crypto';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource, Repository } from 'typeorm';

import { configModule } from 'src/config/dynamic-config.module';
import { CoreModule } from 'src/core/core.module';
import { QuizGameModule } from 'src/modules/quiz-game/quiz-game.module';
import { DomainExceptionCode } from 'src/core/exceptions/domain.exception-codes';
import { ConnectToPairCommand } from 'src/modules/quiz-game/pair-game/application/use-cases/connect-to-pair.use-case';
import { GetPairGameByIdQuery } from 'src/modules/quiz-game/pair-game/application/queries/get-pair-game-by-id.query';
import { PairGameViewModel } from 'src/modules/quiz-game/pair-game/api/view-dto/pair-game.view-dto';
import { GameOrmEntity } from 'src/modules/quiz-game/pair-game/infrastructure/schemas/game-orm.entity';
import { GameStatusEnum } from 'src/modules/quiz-game/pair-game/domain/game-status.enum';
import { QUESTIONS_PER_GAME } from 'src/modules/quiz-game/pair-game/domain/constants';

import { seedQuestions } from 'test/helpers/questions-seed.helper';
import { seedUser } from 'test/helpers/users-seed.helper';

describe('Pair game — get game by id (integration)', () => {
  let moduleRef: TestingModule;
  let dataSource: DataSource;
  let commandBus: CommandBus;
  let queryBus: QueryBus;
  let gamesRepo: Repository<GameOrmEntity>;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [configModule, CoreModule, QuizGameModule],
    }).compile();

    await moduleRef.init();

    dataSource = moduleRef.get(DataSource);
    commandBus = moduleRef.get(CommandBus);
    queryBus = moduleRef.get(QueryBus);
    gamesRepo = dataSource.getRepository(GameOrmEntity);
  });

  beforeEach(async () => {
    await gamesRepo.query(
      'TRUNCATE TABLE game_questions, players_progress, quiz_games, quiz_questions, user_accounts RESTART IDENTITY CASCADE',
    );

    await seedQuestions(dataSource, QUESTIONS_PER_GAME); // без опубликованных вопросов второй игрок не присоединится;
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  const connect = (userId: string): Promise<{ id: string }> =>
    commandBus.execute(new ConnectToPairCommand(userId));

  const getById = (
    gameId: string,
    userId: string,
  ): Promise<PairGameViewModel> =>
    queryBus.execute(new GetPairGameByIdQuery(gameId, userId));

  // * Создатель + второй игрок -> Active-игра с 5 вопросами.
  const createActiveGame = async () => {
    const creatorId = await seedUser(dataSource, 'creator');
    const joinerId = await seedUser(dataSource, 'joiner');

    const { id } = await connect(creatorId);

    await connect(joinerId);

    return { gameId: id, creatorId, joinerId };
  };

  it('throws NotFound (404) when game does not exist', async () => {
    const userId = await seedUser(dataSource, 'user');

    await expect(getById(randomUUID(), userId)).rejects.toMatchObject({
      code: DomainExceptionCode.NotFound,
    });
  });

  it('throws Forbidden (403) when user is not a participant of pending game', async () => {
    const creatorId = await seedUser(dataSource, 'creator');
    const outsiderId = await seedUser(dataSource, 'outsider');

    const { id } = await connect(creatorId);

    await expect(getById(id, outsiderId)).rejects.toMatchObject({
      code: DomainExceptionCode.Forbidden,
    });
  });

  it('throws Forbidden (403) when user is not a participant of active game', async () => {
    const { gameId } = await createActiveGame();

    const outsiderId = await seedUser(dataSource, 'outsider');

    await expect(getById(gameId, outsiderId)).rejects.toMatchObject({
      code: DomainExceptionCode.Forbidden,
    });
  });

  it('returns pending game to its creator with questions: null', async () => {
    const creatorId = await seedUser(dataSource, 'creator');
    const { id } = await connect(creatorId);

    const view = await getById(id, creatorId);

    expect(view).toEqual({
      id,
      firstPlayerProgress: {
        answers: [],
        player: { id: creatorId, login: 'creator' },
        score: 0,
      },
      secondPlayerProgress: null,
      questions: null,
      status: GameStatusEnum.PENDING_SECOND_PLAYER,
      pairCreatedDate: expect.stringMatching(/Z$/),
      startGameDate: null,
      finishGameDate: null,
    });
  });

  it('returns active game to both participants — creator first, joiner second', async () => {
    const { gameId, creatorId, joinerId } = await createActiveGame();

    const creatorView = await getById(gameId, creatorId);
    const joinerView = await getById(gameId, joinerId); // второй игрок тоже участник — не 403;

    expect(creatorView).toMatchObject({
      id: gameId,
      status: GameStatusEnum.ACTIVE,
      firstPlayerProgress: { player: { id: creatorId, login: 'creator' } },
      secondPlayerProgress: { player: { id: joinerId, login: 'joiner' } },
    });
    expect(creatorView.questions).toHaveLength(QUESTIONS_PER_GAME);
    expect(joinerView).toEqual(creatorView);
  });

  it('returns finished game with its questions (unlike my-current)', async () => {
    const { gameId, creatorId } = await createActiveGame();

    await gamesRepo.update({ id: gameId }, { status: GameStatusEnum.FINISHED });

    const view = await getById(gameId, creatorId);

    expect(view.status).toBe(GameStatusEnum.FINISHED);
    expect(view.questions).toHaveLength(QUESTIONS_PER_GAME); // у завершённой игры вопросы есть — null только у Pending;
  });
});
