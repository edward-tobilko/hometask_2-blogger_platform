import { AnswerStatuses } from 'src/core/enums/answer-status.enum';

export class AnswerViewModel {
  questionId!: string;
  answerStatus!: AnswerStatuses;
  addedAt!: string;
}
