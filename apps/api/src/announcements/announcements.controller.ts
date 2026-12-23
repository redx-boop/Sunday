import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import type { AuthenticatedUser } from '../common/domain';
import { AnnouncementsService, type AnnouncementPage, type AnnouncementView } from './announcements.service';
import { CreateAnnouncementDto, QueryAnnouncementsDto } from './dto/announcements.dto';

@ApiTags('Announcements')
@ApiBearerAuth('bearer')
@Controller('announcements')
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  @Get()
  @ApiOperation({ summary: 'List family announcements, newest first' })
  list(@Query() query: QueryAnnouncementsDto): Promise<AnnouncementPage> {
    return this.announcements.list(query);
  }

  @Post()
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Publish an announcement and notify every active family member' })
  create(@Body() dto: CreateAnnouncementDto, @CurrentUser() actor: AuthenticatedUser): Promise<AnnouncementView> {
    return this.announcements.create(actor, dto);
  }

  @Delete(':id')
  @Roles('ADMIN')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove an announcement' })
  async remove(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    await this.announcements.remove(actor, id);
  }
}
