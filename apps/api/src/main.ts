import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';
import { JsonLogger } from './common/logger';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const config = app.get(ConfigService);
  const logLevel = config.get<'debug' | 'info' | 'warn' | 'error' | 'silent'>('LOG_LEVEL') ?? 'info';
  app.useLogger(new JsonLogger(logLevel));
  configureApp(app, config);

  const port = Number(config.get('PORT') ?? 3001);
  await app.listen(port);
  app.flushLogs();
}

bootstrap().catch((error: unknown) => {
  console.error('API failed to start:', error instanceof Error ? error.message : error);
  process.exit(1);
});
