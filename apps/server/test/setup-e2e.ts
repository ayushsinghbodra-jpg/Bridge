import { beforeAll, afterAll } from '@jest/globals';
import { ThrottlerGuard } from '@nestjs/throttler';
import { createTestDb, dropTestDb } from './utils/test-db';
import { resolveTestDatabaseUrl, TEST_JWT_SECRET, TEST_JWT_REFRESH_SECRET } from './test-env';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = resolveTestDatabaseUrl();
process.env.JWT_SECRET = TEST_JWT_SECRET;
process.env.JWT_REFRESH_SECRET = TEST_JWT_REFRESH_SECRET;

// Disable rate limiting during E2E testing
ThrottlerGuard.prototype.canActivate = async () => true;

beforeAll(async () => {
  await createTestDb();
});

afterAll(async () => {
  await dropTestDb();
});
