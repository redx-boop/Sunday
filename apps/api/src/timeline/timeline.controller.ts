import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import type { AuthenticatedUser } from '../common/domain';
import { CreateTimelineEventDto, QueryTimelineDto, UpdateTimelineEventDto } from './dto/timeline.dto';
import { TimelineService, type TimelineEventView, type TimelinePage } from './timeline.service';

@ApiTags('Timeline')
@ApiBearerAuth('bearer')
@Controller('timeline')
export class TimelineController {
  constructor(private readonly timeline: TimelineService) {}

  @Get()
  @ApiOperation({ summary: 'Chronological trip timeline with title, description, location and time. All roles can read.' })
  list(@Query() query: QueryTimelineDto): Promise<TimelinePage> {
    return this.timeline.list(query);
  }

  @Post()
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Add an activity to the trip timeline. Administrators only.' })
  create(@Body() dto: CreateTimelineEventDto, @CurrentUser() actor: AuthenticatedUser): Promise<TimelineEventView> {
    return this.timeline.create(actor, dto);
  }

  @Patch(':id')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Edit a timeline activity. Administrators only.' })
  update(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body() dto: UpdateTimelineEventDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<TimelineEventView> {
    return this.timeline.update(actor, id, dto);
  }

  @Delete(':id')
  @Roles('ADMIN')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a timeline activity. Administrators only.' })
  async remove(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    await this.timeline.remove(actor, id);
  }
}
