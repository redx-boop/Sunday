import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators';
import type { AuthenticatedUser } from '../common/domain';
import { QueryNotificationsDto } from './dto/query-notifications.dto';
import { NotificationsService, type NotificationPage } from './notifications.service';
import { NotFoundException } from '@nestjs/common';

@ApiTags('Notifications')
@ApiBearerAuth('bearer')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: "List the signed-in member's notifications, newest first, with an unread count" })
  list(@Query() query: QueryNotificationsDto, @CurrentUser() user: AuthenticatedUser): Promise<NotificationPage> {
    return this.notifications.list(user.id, query);
  }

  @Get('unread-count')
  @ApiOperation({ summary: "Count the signed-in member's unread notifications" })
  async unreadCount(@CurrentUser() user: AuthenticatedUser): Promise<{ unreadCount: number }> {
    return { unreadCount: await this.notifications.unreadCount(user.id) };
  }

  @Post('read-all')
  @HttpCode(200)
  @ApiOperation({ summary: "Mark all of the signed-in member's notifications as read" })
  markAllRead(@CurrentUser() user: AuthenticatedUser): Promise<{ unreadCount: number }> {
    return this.notifications.markAllRead(user.id);
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark one of your notifications as read' })
  async markRead(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ unreadCount: number }> {
    const result = await this.notifications.markRead(user.id, id);
    if (!result) throw new NotFoundException('Notification not found.');
    return result;
  }
}
