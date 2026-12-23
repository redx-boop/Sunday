import type { LoggerService } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

/** Writes one JSON object per log line, which is easy for log tools to index. */
export class JsonLogger implements LoggerService {
  constructor(private readonly minLevel: LogLevel = 'info') {}

  private write(level: Exclude<LogLevel, 'silent'>, message: unknown, context?: string): void {
    if (LEVEL_WEIGHT[level] < LEVEL_WEIGHT[this.minLevel]) return;
    const text = typeof message === 'string' ? message : message instanceof Error ? message.message : JSON.stringify(message);
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      context: context ?? 'Application',
      message: text,
    };
    process.stdout.write(`${JSON.stringify(entry)}\n`);
  }

  log(message: unknown, context?: string): void {
    this.write('info', message, context);
  }

  error(message: unknown, stack?: string, context?: string): void {
    const text = stack ? `${typeof message === 'string' ? message : JSON.stringify(message)} ${stack}` : message;
    this.write('error', text, context);
  }

  warn(message: unknown, context?: string): void {
    this.write('warn', message, context);
  }

  debug(message: unknown, context?: string): void {
    this.write('debug', message, context);
  }

  verbose(message: unknown, context?: string): void {
    this.write('debug', message, context);
  }

  fatal(message: unknown, context?: string): void {
    this.write('error', message, context);
  }
}

/** Logs method, path, status and duration. Never logs bodies, headers or query strings. */
export function createRequestLogger(logLevel: LogLevel, logger: { log: (message: string, context?: string) => void }) {
  if (logLevel === 'silent') {
    return (_req: Request, _res: Response, next: NextFunction) => next();
  }

  return (req: Request, res: Response, next: NextFunction) => {
    const startedAt = process.hrtime.bigint();
    const requestId = req.header('x-request-id')?.slice(0, 80) || crypto.randomUUID();
    res.setHeader('X-Request-Id', requestId);

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      const path = req.originalUrl.split('?')[0];
      logger.log(`${req.method} ${path} ${res.statusCode} ${durationMs.toFixed(1)}ms`, 'HTTP');
    });
    next();
  };
}
