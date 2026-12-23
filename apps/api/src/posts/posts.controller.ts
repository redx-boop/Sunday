import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import type { AuthenticatedUser } from '../common/domain';
import { CreatePostDto } from './dto/create-post.dto';
import { QueryPostsDto } from './dto/query-posts.dto';
import { UpdatePostDto } from './dto/update-post.dto';
import {
  PostsService,
  type AuthorFilter,
  type ExploreStats,
  type FeedPage,
  type PostView,
} from './posts.service';

@ApiTags('Posts')
@ApiBearerAuth('bearer')
@Controller('posts')
export class PostsController {
  constructor(private readonly posts: PostsService) {}

  @Get()
  @ApiOperation({ summary: 'Read the journal feed, newest first. Supports subject, author, date and cursor filters.' })
  list(@Query() query: QueryPostsDto, @CurrentUser() user: AuthenticatedUser): Promise<FeedPage> {
    return this.posts.listPosts(query, user);
  }

  @Get('filters')
  @ApiOperation({ summary: 'List authors who have published entries, for the feed filter' })
  filters(): Promise<{ authors: AuthorFilter[] }> {
    return this.posts.getFilters();
  }

  @Get('stats')
  @ApiOperation({ summary: 'Journal totals, subject counts and storytellers for the Explore page' })
  stats(): Promise<ExploreStats> {
    return this.posts.getStats();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read one entry' })
  getOne(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PostView> {
    return this.posts.getPost(id, user);
  }

  @Post()
  @Roles('ADMIN', 'TRAVELER')
  @ApiOperation({ summary: 'Publish an entry. The author always comes from the signed-in session.' })
  create(@Body() dto: CreatePostDto, @CurrentUser() author: AuthenticatedUser): Promise<PostView> {
    return this.posts.createPost(author, dto);
  }

  @Patch(':id')
  @Roles('ADMIN', 'TRAVELER')
  @ApiOperation({ summary: 'Edit an entry. Only its author or an administrator can edit it.' })
  update(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body() dto: UpdatePostDto,
    @CurrentUser() editor: AuthenticatedUser,
  ): Promise<PostView> {
    return this.posts.updatePost(id, dto, editor);
  }

  @Delete(':id')
  @Roles('ADMIN', 'TRAVELER')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete an entry. Only its author or an administrator can delete it.' })
  async remove(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    await this.posts.deletePost(id, actor);
  }
}
