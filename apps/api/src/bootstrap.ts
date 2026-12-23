import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { createRequestLogger, JsonLogger } from './common/logger';

export function configureApp(app: INestApplication, config: ConfigService): void {
  const express = app.getHttpAdapter().getInstance() as {
    set: (key: string, value: unknown) => void;
  };
  const trustProxyRaw = config.get<string>('TRUST_PROXY') ?? 'false';
  if (trustProxyRaw !== 'false') {
    const hops = trustProxyRaw === 'true' ? 1 : Number(trustProxyRaw);
    if (Number.isInteger(hops) && hops > 0) express.set('trust proxy', hops);
  }

  const allowedOrigins = (config.get<string>('CORS_ORIGINS') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.use(
    helmet({
      // Swagger UI uses inline scripts and styles. The API itself only returns JSON.
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.enableCors({
    origin: (origin: string | undefined, callback: (error: Error | null, allow?: boolean) => void) => {
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
    maxAge: 600,
  });

  app.use(createRequestLogger(config.get('LOG_LEVEL') ?? 'info', new JsonLogger(config.get('LOG_LEVEL') ?? 'info')));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      validateCustomDecorators: true,
    }),
  );

  const swaggerDefault = config.get<string>('NODE_ENV') !== 'production';
  const swaggerEnabled = config.get<string>('SWAGGER_ENABLED');
  if (swaggerEnabled ? swaggerEnabled === 'true' : swaggerDefault) {
    const documentConfig = new DocumentBuilder()
      .setTitle('Sunday Trip Journal API')
      .setDescription(
        'Private family travel journal API. All journal routes require a short-lived bearer access token. Refresh tokens live in an HTTP-only cookie.',
      )
      .setVersion('1.0.0')
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Access token returned by /api/auth/login or /api/auth/refresh',
        },
        'bearer',
      )
      .addTag('Auth', 'Sign in, refresh, sign out and current profile')
      .addTag('Posts', 'Journal feed, entries and filters')
      .addTag('Reactions', 'Emoji reactions on entries')
      .addTag('Comments', 'Comment threads, replies and comment likes')
      .addTag('Notifications', 'In-app notification center')
      .addTag('Announcements', 'Family announcements from administrators')
      .addTag('Gallery', 'Family photo gallery, albums and captions')
      .addTag('Polls', 'Family polls and voting')
      .addTag('Timeline', 'Chronological trip timeline')
      .addTag('Uploads', 'Private photograph uploads')
      .addTag('Admin', 'Family account management (administrators only)')
      .addTag('Health', 'Service health')
      .build();

    const document = SwaggerModule.createDocument(app, documentConfig);
    SwaggerModule.setup('api/docs', app, document, {
      customSiteTitle: 'Sunday Trip Journal API docs',
      swaggerOptions: { persistAuthorization: true },
    });
  }
}
