import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { UploadsModule } from '../uploads/uploads.module';
import { PinService } from './pin.service';
import { UsersService } from './users.service';

@Module({
  imports: [AuditModule, UploadsModule],
  providers: [UsersService, PinService],
  exports: [UsersService, PinService],
})
export class UsersModule {}
