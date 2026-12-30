import { IQueryHandler, Query, QueryHandler } from '@nestjs/cqrs';

import { PairGameViewModel } from '../../api/view-dto/pair-game.view-dto';
import { PairGameQueryRepository } from '../../infrastructure/repositories/pair-game-query.repo';
import { DomainException } from 'src/core/exceptions/domain.exception';
import { DomainExceptionCode } from 'src/core/exceptions/domain.exception-codes';
import { UsersExternalQueryRepository } from 'src/modules/user-accounts/infrastructure/external-repo/users.external-query-repo';

export class GetPairGameByIdQuery extends Query<PairGameViewModel> {
  constructor(
    public gameId: string,
    public userId: string,
  ) {
    super();
  }
}

@QueryHandler(GetPairGameByIdQuery)
export class GetPairGameByIdHandler implements IQueryHandler<
  GetPairGameByIdQuery,
  PairGameViewModel
> {
  constructor(
    private readonly pairGameQueryRepo: PairGameQueryRepository,
    private readonly usersQueryRepo: UsersExternalQueryRepository,
  ) {}

  async execute({
    gameId,
    userId,
  }: GetPairGameByIdQuery): Promise<PairGameViewModel> {
    const pairGame = await this.pairGameQueryRepo.findPairGameById(gameId);

    if (!pairGame)
      throw new DomainException({
        code: DomainExceptionCode.NotFound,
        message: 'Game not found',
      });

    // * Проверка на "есть ли среди игроков я ?".
    if (!pairGame.players.some((player) => player.userId === userId))
      throw new DomainException({
        code: DomainExceptionCode.Forbidden,
        message: 'User tries to get pair in which user is not participant',
      });

    const userIds = pairGame.players.map((user) => user.userId);

    const userLogins = await this.usersQueryRepo.findLoginsByIds(userIds);

    const userLoginsMap = new Map<string, string>();

    for (const user of userLogins) {
      userLoginsMap.set(user.id, user.login);
    }

    return PairGameViewModel.mapToView(pairGame, userLoginsMap);
  }
}
