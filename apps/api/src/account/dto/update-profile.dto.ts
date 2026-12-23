import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, Matches } from 'class-validator';
import { USERNAME_PATTERN } from '../../users/dto/create-user.dto';

/**
 * Fields a signed-in administrator may change on their own account.
 * Role, active state and every other privileged field are deliberately absent:
 * the global ValidationPipe rejects unknown fields with 400.
 */
export class UpdateProfileDto {
  @ApiPropertyOptional({ example: 'Sunday Admin', minLength: 2, maxLength: 80 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @Length(2, 80, { message: 'Full name must be 2 to 80 characters.' })
  fullName?: string;

  @ApiPropertyOptional({ example: 'admin', description: 'Lowercase letters, numbers, dots, dashes and underscores. 3–24 characters.' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsString()
  @Matches(USERNAME_PATTERN, {
    message: 'Username must be 3–24 characters. Use lowercase letters, numbers, dots, dashes or underscores.',
  })
  username?: string;

  @ApiPropertyOptional({ example: 'Trip organizer', minLength: 2, maxLength: 60 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @Length(2, 60, { message: 'Relationship must be 2 to 60 characters.' })
  relationship?: string;
}
