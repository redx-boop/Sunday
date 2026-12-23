import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { UploadsModule } from '../uploads/uploads.module';
import { UsersModule } from '../users/users.module';
import { AccountController } from './account.controller';
import { AvatarsController } from './avatars.controller';

@Module({
  imports: [UsersModule, AuthModule, UploadsModule],
  controllers: [AccountController, AvatarsController],
})
export class AccountModule {}
