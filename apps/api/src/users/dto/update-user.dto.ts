import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';
import { ROLES, type Role } from '../../common/domain';
import { USERNAME_PATTERN } from './create-user.dto';

export class UpdateUserDto {
  @ApiPropertyOptional({ example: 'Maya Sunday', minLength: 2, maxLength: 80 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @Length(2, 80, { message: 'Full name must be 2 to 80 characters.' })
  fullName?: string;

  @ApiPropertyOptional({ example: 'maya', description: 'Lowercase letters, numbers, dots, dashes and underscores. 3–24 characters.' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsString()
  @Matches(USERNAME_PATTERN, {
    message: 'Username must be 3–24 characters. Use lowercase letters, numbers, dots, dashes or underscores.',
  })
  username?: string;

  @ApiPropertyOptional({ example: 'Daughter', minLength: 2, maxLength: 60 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @Length(2, 60, { message: 'Relationship must be 2 to 60 characters.' })
  relationship?: string;

  @ApiPropertyOptional({ enum: ROLES, example: 'TRAVELER' })
  @IsOptional()
  @IsIn(ROLES, { message: 'Role must be ADMIN, TRAVELER or FAMILY_VIEWER.' })
  role?: Role;
}
