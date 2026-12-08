/**
 * Single source of truth for the database used by integration tests.
 *
 * The suites TRUNCATE tables, so refuse to run against anything that is not
 * clearly a test database.
 */
const DEFAULT_TEST_DATABASE_URL = "postgresql://bridge:bridge_test@localhost:5433/bridge_test";

export function resolveTestDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL;
  const dbName = new URL(url).pathname.replace(/^\//, "");
  if (!dbName.endsWith("_test")) {
    throw new Error(
      `Refusing to run integration tests against "${dbName}": the database name must end in "_test".`,
    );
  }
  return url;
}

export const TEST_JWT_SECRET = "test-jwt-secret-key-for-integration-tests-0123456789";
export const TEST_JWT_REFRESH_SECRET = "test-jwt-refresh-secret-must-be-at-least-32-chars-long";
