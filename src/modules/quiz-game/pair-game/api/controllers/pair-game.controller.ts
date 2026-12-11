import {
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';

import { API_ROUTES } from 'src/core/constants/api-routes.constants';
import { JwtAuthGuard } from 'src/modules/user-accounts/guards/bearer/jwt-auth.guard';
import { ConnectToPairCommand } from '../../application/use-cases/connect-to-pair.use-case';
import { CurrentUserFromRequest } from 'src/modules/user-accounts/guards/decorators/params/current-user.param-decorator';
import { PairGameViewModel } from '../view-dto/pair-game.view-dto';
import { GetMyCurrentGameQuery } from '../../application/queries/get-my-current-game.query';
import { UuidValidationPipe } from 'src/core/pipes/uuid-validation.pipe';
import { GetPairGameByIdQuery } from '../../application/queries/get-pair-game-by-id.query';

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

  // * Returns game by id.
  @Get(':id')
  async pairGameById(
    @Param('id', UuidValidationPipe) id: string,
    @CurrentUserFromRequest() user: { id: string },
  ): Promise<PairGameViewModel> {
    return this.queryBus.execute(new GetPairGameByIdQuery(id, user.id));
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
