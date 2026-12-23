import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

/**
 * Normalises every error response. Unknown errors are logged and returned as a
 * generic 500 so database details never reach the client.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request>();

    if (!(exception instanceof HttpException)) {
      this.logger.error(
        `Unhandled error on ${request.method} ${request.originalUrl.split('?')[0]}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
      response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        error: 'Internal Server Error',
        message: 'Something went wrong on our side. Please try again.',
        path: request.originalUrl.split('?')[0],
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const status = exception.getStatus();
    const payload = exception.getResponse();
    let message: string | string[] = exception.message;
    let error = HttpStatus[status] ?? 'Error';

    if (typeof payload === 'string') {
      message = payload;
    } else if (payload && typeof payload === 'object') {
      const body = payload as Record<string, unknown>;
      if (typeof body.message === 'string' || Array.isArray(body.message)) {
        message = body.message as string | string[];
      }
      if (typeof body.error === 'string') {
        error = body.error;
      }
    }

    if (status >= 500) {
      this.logger.error(`${request.method} ${request.originalUrl.split('?')[0]} failed with ${status}: ${String(message)}`);
    }

    response.status(status).json({
      statusCode: status,
      error,
      message,
      path: request.originalUrl.split('?')[0],
      timestamp: new Date().toISOString(),
    });
  }
}
