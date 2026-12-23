import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { REACTION_EMOJIS, type ReactionEmoji } from '../../common/domain';

export class SetReactionDto {
  @ApiProperty({ enum: REACTION_EMOJIS, example: '❤️' })
  @IsIn(REACTION_EMOJIS, { message: 'Choose one of the available reactions.' })
  emoji: ReactionEmoji;
}
