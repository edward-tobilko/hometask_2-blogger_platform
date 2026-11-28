import { Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';

import { API_ROUTES } from 'src/core/constants/api-routes.constants';
import { JwtAuthGuard } from 'src/modules/user-accounts/guards/bearer/jwt-auth.guard';
import { ConnectToPairCommand } from '../../application/use-cases/connect-to-pair.use-case';
import { CurrentUserFromRequest } from 'src/modules/user-accounts/guards/decorators/params/current-user.param-decorator';
import { PairGameViewModel } from '../view-dto/pair-game.view-dto';
import { GetMyCurrentGameQuery } from '../../application/queries/get-my-current-game.query';

@UseGuards(JwtAuthGuard)
@Controller(API_ROUTES.pairQuizGame)
export class PairGameController {
  constructor(
    private commandBus: CommandBus,
    private queryBus: QueryBus,
  ) {}

  // * Returns current unfinished user game.
  @Get('/my-current')
  async myCurrent(
    @CurrentUserFromRequest() currentUser: { id: string },
  ): Promise<PairGameViewModel> {
    const query = new GetMyCurrentGameQuery(currentUser.id);

    return this.queryBus.execute(query);
  }

  // * Connect current user to existing random pending pair or create new pair which will be waiting second player.
  @HttpCode(200)
  @Post('/connection')
  async connection(
    @CurrentUserFromRequest() currentUser: { id: string },
  ): Promise<PairGameViewModel> {
    const command = new ConnectToPairCommand(currentUser.id);

    await this.commandBus.execute(command);

    const query = new GetMyCurrentGameQuery(currentUser.id);

    return this.queryBus.execute(query);
  }
}
