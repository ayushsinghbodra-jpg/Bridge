// Applies Prisma migrations to the integration-test database only.
// Refuses any database whose name does not end in "_test".
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const url =
  process.env.TEST_DATABASE_URL ?? "postgresql://bridge:bridge_test@localhost:5433/bridge_test";
const dbName = new URL(url).pathname.replace(/^\//, "");
if (!dbName.endsWith("_test")) {
  console.error(`Refusing to migrate "${dbName}": database name must end in "_test".`);
  process.exit(1);
}

const schema = path.join(__dirname, "..", "apps", "server", "prisma", "schema.prisma");
const result = spawnSync("npx", ["prisma", "migrate", "deploy", "--schema", schema], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: url },
});
process.exit(result.status ?? 1);
