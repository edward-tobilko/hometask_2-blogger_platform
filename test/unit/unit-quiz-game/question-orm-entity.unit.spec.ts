import { AnswerStatuses } from 'src/core/enums/answer-status.enum';
import { QuestionOrmEntity } from 'src/modules/quiz-game/questions/infrastructure/schemas/question-orm.entity';

// * Вопрос «как из БД»: correctAnswers уже trim-нуты на входе (CreateQuestionInputDto), но регистр админа сохранён.
const makeQuestion = (correctAnswers: string[]): QuestionOrmEntity => {
  const question = new QuestionOrmEntity();

  question.correctAnswers = correctAnswers;

  return question;
};

describe('QuestionOrmEntity.isCorrectAnswer', () => {
  it('returns Correct for exact match', () => {
    const question = makeQuestion(['answer 92', '92']);

    expect(question.checkAnswer('92')).toBe(AnswerStatuses.Correct);
  });

  it('ignores surrounding spaces in player answer', () => {
    const question = makeQuestion(['92']);

    expect(question.checkAnswer('  92  ')).toBe(AnswerStatuses.Correct);
  });

  it('ignores case of player answer', () => {
    const question = makeQuestion(['paris']);

    expect(question.checkAnswer('PARIS')).toBe(AnswerStatuses.Correct);
  });

  it('ignores case of stored correct answer', () => {
    const question = makeQuestion(['Answer 92']);

    expect(question.checkAnswer('answer 92')).toBe(AnswerStatuses.Correct);
    expect(question.checkAnswer('Answer 92')).toBe(AnswerStatuses.Correct);
  });

  it('returns Incorrect when no correct answer matches', () => {
    const question = makeQuestion(['answer 92', '92']);

    expect(question.checkAnswer('93')).toBe(AnswerStatuses.Incorrect);
  });

  it('does not collapse inner spaces', () => {
    const question = makeQuestion(['answer 92']);

    expect(question.checkAnswer('answer  92')).toBe(AnswerStatuses.Incorrect);
  });

  it('does not accept partial match', () => {
    const question = makeQuestion(['answer 92']);

    expect(question.checkAnswer('92 answer')).toBe(AnswerStatuses.Incorrect);
    expect(question.checkAnswer('answer')).toBe(AnswerStatuses.Incorrect);
  });
});
