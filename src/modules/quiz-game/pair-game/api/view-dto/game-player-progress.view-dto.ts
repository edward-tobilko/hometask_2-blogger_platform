import { AnswerViewModel } from './answer.view-dto';
import { PlayerViewModel } from './player.view-dto';

export class GamePlayerProgressViewModel {
  answers!: AnswerViewModel[];
  player!: PlayerViewModel;
  score!: number;
}
