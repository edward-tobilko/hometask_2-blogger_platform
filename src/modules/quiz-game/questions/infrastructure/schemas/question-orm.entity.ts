import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { CreateQuestionDomainDto } from '../../domain/dto/create-question-domain.dto';
import { UpdateQuestionDomainDto } from '../../domain/dto/update-question-domain.dto';
import {
  DomainException,
  Extension,
} from 'src/core/exceptions/domain.exception';
import { DomainExceptionCode } from 'src/core/exceptions/domain.exception-codes';
import { AnswerStatuses } from 'src/core/enums/answer-status.enum';

@Entity('quiz_questions')
export class QuestionOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 500 })
  body!: string;

  @Column({ name: 'correct_answers', type: 'jsonb' })
  correctAnswers!: string[];

  @Column({ default: false, type: 'boolean' })
  published!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @Column({ name: 'updated_at', type: 'timestamptz', nullable: true })
  updatedAt!: Date | null;

  static createQuestion(dto: CreateQuestionDomainDto): QuestionOrmEntity {
    const instance = new QuestionOrmEntity();

    instance.body = dto.body;
    instance.correctAnswers = dto.correctAnswers;
    instance.published = false;
    instance.updatedAt = null;

    return instance;
  }

  update(dto: UpdateQuestionDomainDto): void {
    if (this.published && !dto.correctAnswers.length) {
      throw new DomainException({
        code: DomainExceptionCode.BadRequest,
        message: 'published question must keep at least one correct answer',
        extensions: [
          new Extension(
            `this input has incorrect values or property 'correctAnswers' are not passed but property 'published' is true`,
            'correctAnswers',
          ),
        ], // <- error 400 throw extensions message for client;
      });
    }

    this.body = dto.body;
    this.correctAnswers = dto.correctAnswers;

    this.updatedAt = new Date();
  }

  changePublishStatus(publish: boolean): void {
    if (publish && this.correctAnswers.length === 0) {
      throw new DomainException({
        code: DomainExceptionCode.BadRequest,
        message:
          'question must have at least one correct answer to be published',
        extensions: [
          new Extension(
            `this input has incorrect values or specified question doesn't have correct answers`,
            'correctAnswers',
          ),
        ],
      });
    }

    this.published = publish;

    this.updatedAt = new Date();
  }

  checkAnswer(answer: string): AnswerStatuses {
    const normalizedAnswer = answer.trim().toLowerCase();

    if (
      this.correctAnswers.some(
        (correct) => correct.trim().toLowerCase() === normalizedAnswer,
      )
    ) {
      return AnswerStatuses.Correct;
    } else {
      return AnswerStatuses.Incorrect;
    }
  }
}

// ? jsonb - принимает любой валидный JSON, будь то {"a": 1} / 42 или "текст".
