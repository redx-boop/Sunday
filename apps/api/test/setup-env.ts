import 'reflect-metadata';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://stj:stj_test_password@localhost:5433/stj_test';
process.env.DATABASE_SSL = 'false';
process.env.JWT_ACCESS_SECRET = 'test-only-access-secret-with-more-than-thirty-two-characters';
process.env.JWT_ACCESS_TTL_SECONDS = '600';
process.env.REFRESH_TOKEN_TTL_DAYS = '14';
process.env.CORS_ORIGINS = 'http://localhost:5173';
process.env.COOKIE_SECURE = 'false';
process.env.COOKIE_SAMESITE = 'lax';
process.env.TRUST_PROXY = '1';
process.env.LOG_LEVEL = 'silent';
process.env.GLOBAL_RATE_LIMIT = '10000';
process.env.STORAGE_DRIVER = 'local';
process.env.STORAGE_BUCKET = 'journal-media';
process.env.LOCAL_STORAGE_DIR = './tmp/test-uploads';
process.env.PUBLIC_API_URL = 'http://journal.test/api';
process.env.SWAGGER_ENABLED = 'false';
