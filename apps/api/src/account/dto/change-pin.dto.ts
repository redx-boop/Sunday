import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';
import { PIN_PATTERN } from '../../users/dto/create-user.dto';

export class ChangePinDto {
  @ApiProperty({ example: '246810', description: 'Current PIN, checked against the stored Argon2id hash.' })
  @IsString()
  @Matches(PIN_PATTERN, { message: 'Enter your current PIN (4 to 12 digits).' })
  currentPin: string;

  @ApiProperty({ example: '731904', description: 'New 4–12 digit PIN. Stored only as an Argon2id hash.' })
  @IsString()
  @Matches(PIN_PATTERN, { message: 'New PIN must be 4 to 12 digits.' })
  newPin: string;
}
