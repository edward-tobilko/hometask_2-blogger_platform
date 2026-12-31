import { Command, CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { QueryFailedError } from 'typeorm';

import { QuestionsRepository } from '../../infrastructure/repositories/questions.repo';
import {
  DomainException,
  Extension,
} from 'src/core/exceptions/domain.exception';
import { DomainExceptionCode } from 'src/core/exceptions/domain.exception-codes';

export class DeleteQuestionCommand extends Command<void> {
  constructor(public id: string) {
    super();
  }
}

@CommandHandler(DeleteQuestionCommand)
export class DeleteQuestionUseCase implements ICommandHandler<
  DeleteQuestionCommand,
  void
> {
  constructor(private questionsRepo: QuestionsRepository) {}

  private static readonly FOREIGN_KEY_VIOLATION_CODE = '23503';

  async execute({ id }: DeleteQuestionCommand): Promise<void> {
    let isDeleted: boolean;

    try {
      isDeleted = await this.questionsRepo.delete(id);
    } catch (error: unknown) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code: string }).code ===
          DeleteQuestionUseCase.FOREIGN_KEY_VIOLATION_CODE
      )
        throw new DomainException({
          code: DomainExceptionCode.BadRequest,
          message: '',
          extensions: [
            new Extension(
              'You cannot delete a question that has already been used in the game',
              'id',
            ),
          ],
        });

      throw error;
    }

    if (!isDeleted) {
      throw new DomainException({
        code: DomainExceptionCode.NotFound,
        message: `This question with ID:${id} was not found`,
      });
    }
  }
}
