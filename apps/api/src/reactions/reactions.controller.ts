import { Body, Controller, Delete, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators';
import type { AuthenticatedUser } from '../common/domain';
import { SetReactionDto } from './dto/set-reaction.dto';
import { ReactionsService, type ReactionState } from './reactions.service';

@ApiTags('Reactions')
@ApiBearerAuth('bearer')
@Controller('posts/:postId/reaction')
export class ReactionsController {
  constructor(private readonly reactions: ReactionsService) {}

  @Put()
  @ApiOperation({ summary: 'Add or change your reaction. One reaction per person per entry.' })
  setReaction(
    @CurrentUser() user: AuthenticatedUser,
    @Param('postId', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) postId: string,
    @Body() dto: SetReactionDto,
  ): Promise<ReactionState> {
    return this.reactions.setReaction(user, postId, dto.emoji);
  }

  @Delete()
  @ApiOperation({ summary: 'Remove your reaction from an entry' })
  removeReaction(
    @CurrentUser() user: AuthenticatedUser,
    @Param('postId', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) postId: string,
  ): Promise<ReactionState> {
    return this.reactions.removeReaction(user, postId);
  }
}
