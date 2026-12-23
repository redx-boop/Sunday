import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators';
import type { AuthenticatedUser } from '../common/domain';
import { CommentsService, type CommentLikeState, type CommentPage, type CommentView } from './comments.service';
import { CreateCommentDto, QueryCommentsDto, UpdateCommentDto } from './dto/comment.dto';

@ApiTags('Comments')
@ApiBearerAuth('bearer')
@Controller()
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Get('posts/:postId/comments')
  @ApiOperation({ summary: 'List comment threads for an entry, oldest first, with replies and like state' })
  list(
    @Param('postId', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) postId: string,
    @Query() query: QueryCommentsDto,
    @CurrentUser() viewer: AuthenticatedUser,
  ): Promise<CommentPage> {
    return this.comments.listComments(postId, query, viewer);
  }

  @Post('posts/:postId/comments')
  @ApiOperation({ summary: 'Comment on an entry or reply to a comment. All signed-in roles can comment.' })
  create(
    @Param('postId', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) postId: string,
    @Body() dto: CreateCommentDto,
    @CurrentUser() author: AuthenticatedUser,
  ): Promise<CommentView> {
    return this.comments.createComment(author, postId, dto);
  }

  @Patch('comments/:id')
  @ApiOperation({ summary: 'Edit your own comment' })
  update(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body() dto: UpdateCommentDto,
    @CurrentUser() editor: AuthenticatedUser,
  ): Promise<CommentView> {
    return this.comments.updateComment(editor, id, dto);
  }

  @Delete('comments/:id')
  @ApiOperation({ summary: 'Delete your own comment, or any comment as an administrator' })
  remove(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<{ postId: string; commentCount: number }> {
    return this.comments.deleteComment(actor, id);
  }

  @Put('comments/:id/like')
  @HttpCode(200)
  @ApiOperation({ summary: 'Like a comment. Repeating a like keeps one like per person.' })
  like(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CommentLikeState> {
    return this.comments.likeComment(user, id);
  }

  @Delete('comments/:id/like')
  @HttpCode(200)
  @ApiOperation({ summary: 'Remove your like from a comment' })
  unlike(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CommentLikeState> {
    return this.comments.unlikeComment(user, id);
  }
}
