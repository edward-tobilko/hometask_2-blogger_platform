import { IQueryHandler, Query, QueryHandler } from '@nestjs/cqrs';

import { PairGameViewModel } from '../../api/view-dto/pair-game.view-dto';
import { PairGameQueryRepository } from '../../infrastructure/repositories/pair-game-query.repo';
import { DomainException } from 'src/core/exceptions/domain.exception';
import { DomainExceptionCode } from 'src/core/exceptions/domain.exception-codes';
import { UsersExternalQueryRepository } from 'src/modules/user-accounts/infrastructure/external-repo/users.external-query-repo';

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
  constructor(
    private readonly currentGameQueryRepo: PairGameQueryRepository,
    private readonly usersQueryRepo: UsersExternalQueryRepository,
  ) {}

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

    const userIds = unfinishedGame.players.map((user) => user.userId);

    const userLogins = await this.usersQueryRepo.findLoginsByIds(userIds);

    const userLoginsMap = new Map<string, string>();

    for (const user of userLogins) {
      userLoginsMap.set(user.id, user.login);
    }

    return PairGameViewModel.mapToView(unfinishedGame, userLoginsMap);
  }
}
