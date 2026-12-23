import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import type { AuthenticatedUser } from '../common/domain';
import { CreateUserDto } from '../users/dto/create-user.dto';
import { UpdateUserDto } from '../users/dto/update-user.dto';
import { UsersService, type AccountView } from '../users/users.service';
import { ResetPinDto } from './dto/reset-pin.dto';

@ApiTags('Admin')
@ApiBearerAuth('bearer')
@Roles('ADMIN')
@Controller('admin/users')
export class AdminController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @ApiOperation({ summary: 'List all family accounts with status and active session counts' })
  list(): Promise<AccountView[]> {
    return this.users.listAccounts();
  }

  @Post()
  @ApiOperation({ summary: 'Create a family account. The PIN is never returned by the API.' })
  create(@Body() dto: CreateUserDto, @CurrentUser() actor: AuthenticatedUser): Promise<AccountView> {
    return this.users.createAccount(dto, actor);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Edit an account, including its role. A role change revokes that account sessions.' })
  update(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<AccountView> {
    return this.users.updateAccount(id, dto, actor);
  }

  @Post(':id/reset-pin')
  @HttpCode(200)
  @ApiOperation({ summary: 'Set a new PIN and revoke all sessions for an account' })
  async resetPin(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body() dto: ResetPinDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<{ success: true }> {
    await this.users.resetPin(id, dto.pin, actor);
    return { success: true };
  }

  @Post(':id/disable')
  @HttpCode(200)
  @ApiOperation({ summary: 'Disable an account and invalidate all of its sessions immediately' })
  disable(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<AccountView> {
    return this.users.setAccountActive(id, false, actor);
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reactivate a disabled account' })
  reactivate(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<AccountView> {
    return this.users.setAccountActive(id, true, actor);
  }

  @Post(':id/revoke-sessions')
  @HttpCode(200)
  @ApiOperation({ summary: 'Sign an account out of every device' })
  async revokeSessions(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<{ success: true }> {
    await this.users.revokeSessions(id, actor);
    return { success: true };
  }
}
