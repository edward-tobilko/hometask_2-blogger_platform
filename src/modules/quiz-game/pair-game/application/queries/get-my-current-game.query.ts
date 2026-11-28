import { IQueryHandler, Query, QueryHandler } from '@nestjs/cqrs';

import { PairGameViewModel } from '../../api/view-dto/pair-game.view-dto';
import { PairGameQueryRepository } from '../../infrastructure/repositories/pair-game-query.repo';
import { DomainException } from 'src/core/exceptions/domain.exception';
import { DomainExceptionCode } from 'src/core/exceptions/domain.exception-codes';

export class GetMyCurrentGameQuery extends Query<PairGameViewModel> {
  constructor(public readonly userId: string) {
    super();
  }
}

@QueryHandler(GetMyCurrentGameQuery)
export class GetMyCurrentGameHandler implements IQueryHandler<
  GetMyCurrentGameQuery,
  PairGameViewModel
> {
  constructor(private readonly currentGameQueryRepo: PairGameQueryRepository) {}

  async execute({ userId }: GetMyCurrentGameQuery): Promise<PairGameViewModel> {
    const unfinishedGame =
      await this.currentGameQueryRepo.findMyCurrentUnfinishedGame(userId);

    /**
     * End-point не должен отдавать завершённую игру ("status": "Finished") — возвращаем 404.
     * Фильтр по статусу (PENDING_SECOND_PLAYER | ACTIVE) живёт в репозитории:
     * @see {@link PairGameQueryRepository.findMyCurrentUnfinishedGame}
     */
    if (!unfinishedGame) {
      throw new DomainException({
        code: DomainExceptionCode.NotFound,
        message: 'No active pair for current user',
      });
    }

    return unfinishedGame;
  }
}
