import { Command, CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { DataSource } from 'typeorm';

import { PairGameRepository } from '../../infrastructure/repositories/pair-game.repo';
import { DomainException } from 'src/core/exceptions/domain.exception';
import { DomainExceptionCode } from 'src/core/exceptions/domain.exception-codes';
import { QUESTIONS_PER_GAME } from '../../domain/constants';
import { AnswerOrmEntity } from '../../infrastructure/schemas/answer-orm.entity';
import { AnswerStatuses } from 'src/core/enums/answer-status.enum';

type CreateAnswerResult = {
  questionId: string;
  answerStatus: AnswerStatuses;
  addedAt: Date;
};

export class CreateAnswerCommand extends Command<CreateAnswerResult> {
  constructor(
    public dto: { answer: string },
    public userId: string,
  ) {
    super();
  }
}

@CommandHandler(CreateAnswerCommand)
export class CreateAnswerUseCase implements ICommandHandler<
  CreateAnswerCommand,
  CreateAnswerResult
> {
  constructor(
    private dataSource: DataSource,
    private pairGameRepo: PairGameRepository,
  ) {}

  async execute({
    dto,
    userId,
  }: CreateAnswerCommand): Promise<CreateAnswerResult> {
    const answerResult = await this.dataSource.transaction(async (manager) => {
      // * 1. Какой игрок и играет ли он сейчас ? Если не за столом активной игры, то «вы не играете» (403).
      const playerProgress =
        await this.pairGameRepo.findPlayerProgressInActiveGameByUserId(
          manager,
          userId,
        );

      if (!playerProgress)
        throw new DomainException({
          code: DomainExceptionCode.Forbidden,
          message: 'You are not in active game',
        });

      console.log('playerProgress ->', playerProgress);
      // {
      // id: '0dc40da3-a392-4584-a9d9-36c5f841e9e8',
      // gameId: '43078d26-ec05-4c29-a4a9-180266320dfb',
      // userId: '26f1bd7a-b23f-4908-93b3-c50b2e83ab7d',
      // score: 0,
      // createdAt: 2026-12-11T18:23:05.265Z,

      // game: GameOrmEntity {
      //   id: '43078d26-ec05-4c29-a4a9-180266320dfb',
      //   status: 'Active',
      //   pairCreatedDate: 2026-12-11T18:23:05.257Z,
      //   startGameDate: 2026-12-11T18:24:20.319Z,
      //   finishGameDate: null
      // }
      // }

      // * 2. На сколько вопросов игрок уже ответил ? Смотрит в свой блокнот с ответами.
      const countQuestions = await this.pairGameRepo.countAnswersQuestions(
        manager,
        playerProgress.id,
      );

      if (countQuestions === QUESTIONS_PER_GAME)
        throw new DomainException({
          code: DomainExceptionCode.Forbidden,
          message: 'You have already answered for all questions',
        });

      console.log('countQuestions ->', countQuestions); // 0

      // * 3. Какой вопросс следующий ?
      const nextQuestion = await this.pairGameRepo.findNextQuestion(
        manager,
        countQuestions,
        playerProgress.gameId,
      );

      if (!nextQuestion)
        throw new DomainException({
          code: DomainExceptionCode.InternalServerError,
          message: 'Active game has no question at position N',
        });

      console.log('nextQuestion ->', nextQuestion);
      // {
      //   id: '432a7aa3-731c-4587-88ba-89e9a248902c',
      //   gameId: '43078d26-ec05-4c29-a4a9-180266320dfb',
      //   questionId: '305c4cee-52ca-4e4e-857e-a2ea70479f35',
      //   position: 1,
      //   question: QuestionOrmEntity {
      //     id: '305c4cee-52ca-4e4e-857e-a2ea70479f35',
      //     body: 'Question 92',
      //     correctAnswers: [ 'answer 92', '92' ],
      //     published: true,
      //     createdAt: 2026-11-21T20:20:34.241Z,
      //     updatedAt: 2026-12-02T21:06:12.356Z
      //   }
      // }

      // * 4. Правильный ли ответ ? Сверяет текущий ответ с правильными ответами: quiz_questions.correct_answers.
      const answerStatus = nextQuestion.question.checkAnswer(dto.answer);

      console.log('answerStatus ->', answerStatus); // Correct / Incorrect

      // * 5. Записать ответ в бд(answers) + балл.
      const createdAnswer = AnswerOrmEntity.createAnswer(
        nextQuestion.id,
        playerProgress.id,
        answerStatus,
      );

      const answer = await this.pairGameRepo.saveAnswer(manager, createdAnswer);

      playerProgress.addScore(answer.answerStatus);

      console.log('answer ->', answer);
      // {
      //   gameQuestionId: '432a7aa3-731c-4587-88ba-89e9a248902c',
      //   playerProgressId: 'b9296ee7-ec2f-49f8-90c8-408f6eb300a4',
      //   answerStatus: 'Incorrect',
      //   addedAt: 2026-12-20T17:57:31.576Z,
      //   id: '3eec1a8c-2ed3-4210-8cf3-8b74a3721516'
      // }

      // * 6. Последний вопрос ?
      if (countQuestions + 1 === QUESTIONS_PER_GAME) {
        // * 7.1. Найти соперника.
        const opponent = await this.pairGameRepo.findOpponentPlayerProgress(
          manager,
          userId,
          playerProgress.gameId,
        );

        if (!opponent)
          throw new DomainException({
            code: DomainExceptionCode.InternalServerError,
            message: 'Active game has no opponent',
          });

        console.log('opponent ->', opponent);
        // {
        // id: '0dc40da3-a392-4584-a9d9-36c5f841e9e8',
        // gameId: '43078d26-ec05-4c29-a4a9-180266320dfb',
        // userId: '26f1bd7a-b23f-4908-93b3-c50b2e83ab7d',
        // score: 3,
        // createdAt: 2026-12-11T18:23:05.265Z
        // }

        // * 7.2. Соперник ответил на все вопроссы ?
        const countOpponentQuestions =
          await this.pairGameRepo.countAnswersQuestions(manager, opponent.id);

        console.log('countOpponentQuestions ->', countOpponentQuestions); // 3

        if (countOpponentQuestions === QUESTIONS_PER_GAME) {
          // * 8.1. Игра -> Finished + дата окончания игры.
          playerProgress.game.finishGame();

          // * 8.2. Начисляем бонус первому кто завершил игру, только если score > 0. Бонус начисляется не в момент моего последнего ответа, а позже, когда последний вопрос закрывает соперник.
          opponent.addFinishBonusScore(playerProgress.game.status);

          // * 8.3. Сохранить игру + соперника.
          await this.pairGameRepo.saveGame(playerProgress.game, manager);

          const savedOpponentResult =
            await this.pairGameRepo.savePlayerProgress(opponent, manager);

          console.log('savedOpponentResult ->', savedOpponentResult);
          // {
          //   id: 'b9296ee7-ec2f-49f8-90c8-408f6eb300a4',
          //   gameId: '43078d26-ec05-4c29-a4a9-180266320dfb',
          //   userId: '4ecae147-54f7-4f69-8c54-c3fb52dc30da',
          //   score: 3,
          //   createdAt: 2026-12-11T18:24:20.325Z,
          //   game: GameOrmEntity {
          //     id: '43078d26-ec05-4c29-a4a9-180266320dfb',
          //     status: 'Active',
          //     pairCreatedDate: 2026-12-11T18:23:05.257Z,
          //     startGameDate: 2026-12-11T18:24:20.319Z,
          //     finishGameDate: null
          //   }
          // }
        }
      }

      const savedPlayerProgressResult =
        await this.pairGameRepo.savePlayerProgress(playerProgress, manager);

      console.log('savedPlayerProgressResult ->', savedPlayerProgressResult);
      // {
      //   id: 'b9296ee7-ec2f-49f8-90c8-408f6eb300a4',
      //   gameId: '43078d26-ec05-4c29-a4a9-180266320dfb',
      //   userId: '4ecae147-54f7-4f69-8c54-c3fb52dc30da',
      //   score: 5,
      //   createdAt: 2026-12-11T18:24:20.325Z,
      //   game: GameOrmEntity {
      //     id: '43078d26-ec05-4c29-a4a9-180266320dfb',
      //     status: 'Active',
      //     pairCreatedDate: 2026-12-11T18:23:05.257Z,
      //     startGameDate: 2026-12-11T18:24:20.319Z,
      //     finishGameDate: null
      //   }
      // }

      return {
        questionId: nextQuestion.questionId,
        answerStatus,
        addedAt: answer.addedAt,
      };
    });

    return answerResult;
  }
}
