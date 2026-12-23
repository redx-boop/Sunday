import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import type { AuthenticatedUser } from '../common/domain';
import { CreatePollDto, QueryPollsDto, UpdatePollDto, VoteDto } from './dto/polls.dto';
import { PollsService, type PollPage, type PollView } from './polls.service';

@ApiTags('Polls')
@ApiBearerAuth('bearer')
@Controller('polls')
export class PollsController {
  constructor(private readonly polls: PollsService) {}

  @Get()
  @ApiOperation({ summary: 'List family polls with live results, newest first' })
  list(@Query() query: QueryPollsDto, @CurrentUser() viewer: AuthenticatedUser): Promise<PollPage> {
    return this.polls.listPolls(query, viewer);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read one poll with results and your vote' })
  getOne(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @CurrentUser() viewer: AuthenticatedUser,
  ): Promise<PollView> {
    return this.polls.getPoll(id, viewer);
  }

  @Post()
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Create a poll with answer options. Administrators only.' })
  create(@Body() dto: CreatePollDto, @CurrentUser() actor: AuthenticatedUser): Promise<PollView> {
    return this.polls.createPoll(actor, dto);
  }

  @Patch(':id')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Edit the question, description or closing time of a poll. Administrators only.' })
  update(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body() dto: UpdatePollDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<PollView> {
    return this.polls.updatePoll(actor, id, dto);
  }

  @Delete(':id')
  @Roles('ADMIN')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a poll and its votes. Administrators only.' })
  async remove(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    await this.polls.deletePoll(actor, id);
  }

  @Post(':id/vote')
  @HttpCode(200)
  @ApiOperation({ summary: 'Vote once in an open poll. All family roles can vote.' })
  vote(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body() dto: VoteDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PollView> {
    return this.polls.vote(user, id, dto.optionId);
  }
}
