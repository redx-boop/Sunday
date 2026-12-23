import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';
import { PIN_PATTERN } from '../../users/dto/create-user.dto';

export class ResetPinDto {
  @ApiProperty({ example: '731904', description: 'New 4–12 digit PIN. It is shown once to the admin and never returned by the API.' })
  @IsString()
  @Matches(PIN_PATTERN, { message: 'PIN must be 4 to 12 digits.' })
  pin: string;
}
