import { GameStatusEnum } from '../../../domain/game-status.enum';

// * Промежуточный тип для хендлера.
export interface PairGameReadModel {
  id: string;
  status: GameStatusEnum;
  pairCreatedDate: string;
  startGameDate: string | null;
  finishGameDate: string | null;
  players: { userId: string; score: number }[];
  questions: { id: string; body: string }[];
}
