import { randomUUID } from 'node:crypto';
import { CommandBus } from '@nestjs/cqrs';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource, Repository } from 'typeorm';

import { configModule } from 'src/config/dynamic-config.module';
import { CoreModule } from 'src/core/core.module';
import { QuizGameModule } from 'src/modules/quiz-game/quiz-game.module';
import { ConnectToPairCommand } from 'src/modules/quiz-game/pair-game/application/use-cases/connect-to-pair.use-case';
import { GameOrmEntity } from 'src/modules/quiz-game/pair-game/infrastructure/schemas/game-orm.entity';
import { PlayerProgressOrmEntity } from 'src/modules/quiz-game/pair-game/infrastructure/schemas/player-progress-orm.entity';
import { GameStatusEnum } from 'src/modules/quiz-game/pair-game/domain/game-status.enum';
import { QUESTIONS_PER_GAME } from 'src/modules/quiz-game/pair-game/domain/constants';
import { DomainExceptionCode } from 'src/core/exceptions/domain.exception-codes';

import { seedQuestions } from 'test/helpers/questions-seed.helper';

describe('Pair game — concurrent connections (integration)', () => {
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
      'TRUNCATE TABLE game_questions, players_progress, quiz_games, quiz_questions RESTART IDENTITY CASCADE',
    );

    await seedQuestions(moduleRef.get(DataSource), QUESTIONS_PER_GAME); // без опубликованных вопросов второй игрок не присоединится;
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  const ROUNDS = 5;

  const connect = (userId: string) =>
    commandBus.execute(new ConnectToPairCommand(userId));

  // * Promise.all запускает connect-ы одновременно: каждый идёт своим соединением из пула -> настоящая гонка в PostgreSQL;
  it('two players connecting at the same time never end up in one game with three players', async () => {
    const { id: pendingId } = await connect(randomUUID());

    await Promise.all([connect(randomUUID()), connect(randomUUID())]);

    // ровно один присоединился к ожидающей игре, второй создал свою;
    expect(await progressRepo.countBy({ gameId: pendingId })).toBe(2);
    expect(await gamesRepo.count()).toBe(2);
    expect(
      await gamesRepo.countBy({ status: GameStatusEnum.PENDING_SECOND_PLAYER }),
    ).toBe(1);
  });

  it('every game has at most two players under concurrent load', async () => {
    await Promise.all(Array.from({ length: 10 }, () => connect(randomUUID())));

    const rows = await progressRepo.query<{ players: string }[]>(
      `SELECT COUNT(*) AS players FROM players_progress GROUP BY game_id`,
    );

    expect(rows.every((row) => Number(row.players) <= 2)).toBe(true);
    expect(await progressRepo.count()).toBe(10); // никто не потерялся;

    // * каждая Active-игра получила ровно свои 5 вопросов, ни одна транзакция не потеряла вставку;
    const activeGames = await gamesRepo.countBy({
      status: GameStatusEnum.ACTIVE,
    });

    const [{ total }] = await gamesRepo.query<{ total: string }[]>(
      `SELECT COUNT(*) AS total FROM game_questions`,
    );

    expect(Number(total)).toBe(activeGames * QUESTIONS_PER_GAME);
  });

  it('two players connecting at the same time with no pending game are paired into one active game', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      await gamesRepo.query(
        'TRUNCATE TABLE game_questions, players_progress, quiz_games RESTART IDENTITY CASCADE',
      );

      const [first, second] = await Promise.all([
        connect(randomUUID()),
        connect(randomUUID()),
      ]);

      expect(first.id).toBe(second.id); // оба в одной игре;
      expect(await gamesRepo.count()).toBe(1);
      expect(await gamesRepo.countBy({ status: GameStatusEnum.ACTIVE })).toBe(
        1,
      );
      expect(await progressRepo.countBy({ gameId: first.id })).toBe(2);
    }
  });

  it('same user connecting twice at the same time gets one game and one Forbidden (403)', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      await gamesRepo.query(
        'TRUNCATE TABLE game_questions, players_progress, quiz_games RESTART IDENTITY CASCADE',
      );

      const userId = randomUUID();

      const results = await Promise.allSettled([
        connect(userId),
        connect(userId),
      ]); // нужно дождаться обоих результатов, включая отклонённый, а .all упал бы на первом reject!

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      );

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0].reason).toMatchObject({
        code: DomainExceptionCode.Forbidden,
      });
      expect(await progressRepo.countBy({ userId })).toBe(1);
      expect(await gamesRepo.count()).toBe(1);
    }
  });
});
