import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { SaQuestionsController } from './questions/api/controllers/sa-questions.controller';
import { CreateQuestionUseCase } from './questions/application/use-cases/create-question.use-case';
import { QuestionOrmEntity } from './questions/infrastructure/schemas/question-orm.entity';
import { QuestionsRepository } from './questions/infrastructure/repositories/questions.repo';
import { QuestionsQueryRepository } from './questions/infrastructure/repositories/questions-query.repo';
import { GetQuestionByIdHandler } from './questions/application/queries/get-question-by-id.query';
import { GetAllQuestionsHandler } from './questions/application/queries/get-all-questions-query';
import { DeleteQuestionUseCase } from './questions/application/use-cases/delete-question.use-case';
import { UpdateQuestionUseCase } from './questions/application/use-cases/update-question.use-case';
import { PublishQuestionUseCase } from './questions/application/use-cases/publish-question.use-case';
import { PairGameController } from './pair-game/api/controllers/pair-game.controller';
import { GameOrmEntity } from './pair-game/infrastructure/schemas/game-orm.entity';
import { PlayerProgressOrmEntity } from './pair-game/infrastructure/schemas/player-progress-orm.entity';
import { PairGameRepository } from './pair-game/infrastructure/repositories/pair-game.repo';
import { ConnectToPairUseCase } from './pair-game/application/use-cases/connect-to-pair.use-case';
import { GetMyCurrentGameHandler } from './pair-game/application/queries/get-my-current-game.query';
import { PairGameQueryRepository } from './pair-game/infrastructure/repositories/pair-game-query.repo';
import { GameQuestionOrmEntity } from './pair-game/infrastructure/schemas/game-question-orm.entity';
import { UserAccountsModule } from '../user-accounts/user-accounts.module';
import { GetPairGameByIdHandler } from './pair-game/application/queries/get-pair-game-by-id.query';
import { AnswerOrmEntity } from './pair-game/infrastructure/schemas/answer-orm.entity';
import { CreateAnswerUseCase } from './pair-game/application/use-cases/create-answer.use-case';

const entities = [
  QuestionOrmEntity,
  GameOrmEntity,
  PlayerProgressOrmEntity,
  GameQuestionOrmEntity,
  AnswerOrmEntity,
];

const useCases = {
  questions: [
    CreateQuestionUseCase,
    DeleteQuestionUseCase,
    UpdateQuestionUseCase,
    PublishQuestionUseCase,
  ],

  pairGames: [ConnectToPairUseCase, CreateAnswerUseCase],
};

const handlers = {
  questions: [GetQuestionByIdHandler, GetAllQuestionsHandler],

  pairGames: [GetMyCurrentGameHandler, GetPairGameByIdHandler],
};

const repositories = {
  questions: [QuestionsRepository, QuestionsQueryRepository],

  pairGames: [PairGameRepository, PairGameQueryRepository],
};

@Module({
  imports: [TypeOrmModule.forFeature([...entities]), UserAccountsModule],

  controllers: [SaQuestionsController, PairGameController],

  providers: [
    ...useCases.questions,
    ...useCases.pairGames,

    ...handlers.questions,
    ...handlers.pairGames,

    ...repositories.questions,
    ...repositories.pairGames,
  ],

  exports: [],
})
export class QuizGameModule {}
