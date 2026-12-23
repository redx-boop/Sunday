import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentUser, Public } from '../common/decorators';
import type { AuthenticatedUser } from '../common/domain';
import { AuthService } from './auth.service';
import { clearRefreshCookie, REFRESH_COOKIE_NAME, setRefreshCookie } from './refresh-cookie';
import { LoginDto } from './dto/login.dto';

export { REFRESH_COOKIE_NAME };

interface PublicAuthResponse {
  accessToken: string;
  user: AuthenticatedUser;
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Sign in with username and PIN. Sets an HTTP-only refresh cookie.' })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PublicAuthResponse> {
    const result = await this.authService.login(dto, req.headers['user-agent']);
    this.setRefreshCookie(res, result);
    return { accessToken: result.accessToken, user: result.user };
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({ summary: 'Rotate the refresh cookie and return a new short-lived access token.' })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<PublicAuthResponse> {
    const raw = this.readRefreshCookie(req);
    const result = await this.authService.refresh(raw, req.headers['user-agent']);
    if (!result) {
      this.clearRefreshCookie(res);
      throw new UnauthorizedException('Your session has expired. Please sign in again.');
    }
    this.setRefreshCookie(res, result);
    return { accessToken: result.accessToken, user: result.user };
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  @ApiOperation({ summary: 'Revoke the current refresh token and clear the cookie.' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<{ success: true }> {
    await this.authService.logout(this.readRefreshCookie(req));
    this.clearRefreshCookie(res);
    return { success: true };
  }

  @Get('me')
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Return the signed-in family member.' })
  async me(@CurrentUser() user: AuthenticatedUser): Promise<{ user: AuthenticatedUser }> {
    return { user: await this.authService.getSessionUser(user.id) };
  }

  private readRefreshCookie(req: Request): string | undefined {
    const cookies = req.cookies as Record<string, string> | undefined;
    return cookies?.[REFRESH_COOKIE_NAME];
  }

  private setRefreshCookie(res: Response, result: { refreshToken: string }): void {
    setRefreshCookie(res, this.config, result.refreshToken, this.authService.getRefreshTtlMs());
  }

  private clearRefreshCookie(res: Response): void {
    clearRefreshCookie(res, this.config);
  }
}
