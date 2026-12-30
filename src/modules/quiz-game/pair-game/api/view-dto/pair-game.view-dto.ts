import { PairGameReadModel } from '../../application/queries/dto/pair-game.read-model';
import { GameStatusEnum } from '../../domain/game-status.enum';
import { GamePlayerProgressViewModel } from './game-player-progress.view-dto';
import { GameQuestionViewModel } from './game-question.view-dto';

export class PairGameViewModel {
  id!: string;
  firstPlayerProgress!: GamePlayerProgressViewModel;
  secondPlayerProgress!: GamePlayerProgressViewModel | null;
  questions!: GameQuestionViewModel[] | null;
  status!: GameStatusEnum;
  pairCreatedDate!: string;
  startGameDate!: string | null;
  finishGameDate!: string | null;

  static mapToView(
    game: PairGameReadModel,
    logins: Map<string, string>,
  ): PairGameViewModel {
    const dto = new PairGameViewModel();

    const [firstPlayer, secondPlayer] = game.players; // 1-й и 2-й игроки;

    dto.id = game.id;
    dto.firstPlayerProgress = {
      answers: firstPlayer.answers,
      player: {
        id: firstPlayer.userId,
        login: logins.get(firstPlayer.userId) ?? '', // get может не найти ключ (string | undefined) -> добавляем ?? '';
      },
      score: firstPlayer.score,
    };
    dto.secondPlayerProgress = secondPlayer
      ? {
          answers: secondPlayer.answers,
          player: {
            id: secondPlayer.userId,
            login: logins.get(secondPlayer.userId) ?? '',
          },
          score: secondPlayer.score,
        }
      : null;
    dto.questions =
      game.status === GameStatusEnum.PENDING_SECOND_PLAYER
        ? null
        : game.questions;
    dto.status = game.status;
    dto.pairCreatedDate = game.pairCreatedDate;
    dto.startGameDate = game.startGameDate;
    dto.finishGameDate = game.finishGameDate;

    return dto;
  }
}
