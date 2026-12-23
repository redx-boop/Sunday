import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';

export const MAX_COMMENT_LENGTH = 3000;

export class CreateCommentDto {
  @ApiProperty({ example: 'That sunrise was worth the early alarm.', minLength: 1, maxLength: MAX_COMMENT_LENGTH })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Write a comment first.' })
  @Length(1, MAX_COMMENT_LENGTH, { message: `Comments must be 1 to ${MAX_COMMENT_LENGTH} characters.` })
  body: string;

  @ApiPropertyOptional({ description: 'Comment ID to reply to. The parent must belong to the same entry.' })
  @IsOptional()
  @IsUUID('all', { message: 'parentId must be a valid comment ID.' })
  parentId?: string;
}

export class UpdateCommentDto {
  @ApiProperty({ example: 'That sunrise was worth the very early alarm.', minLength: 1, maxLength: MAX_COMMENT_LENGTH })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Write a comment first.' })
  @Length(1, MAX_COMMENT_LENGTH, { message: `Comments must be 1 to ${MAX_COMMENT_LENGTH} characters.` })
  body: string;
}

export class QueryCommentsDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 50, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit must be a whole number.' })
  @Min(1, { message: 'limit must be at least 1.' })
  @Max(50, { message: 'limit can be at most 50.' })
  limit?: number;

  @ApiPropertyOptional({ description: 'Opaque cursor from the previous page (nextCursor)' })
  @IsOptional()
  @IsString()
  @MaxLength(400)
  cursor?: string;
}
