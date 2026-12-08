// Generates the Prisma client after `npm ci` so a fresh clone can build.
// Skips when the schema is absent (e.g. Docker stages that copy only manifests).
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const schema = path.join(__dirname, "..", "apps", "server", "prisma", "schema.prisma");
if (!fs.existsSync(schema)) {
  console.log("postinstall: Prisma schema not present, skipping client generation.");
  process.exit(0);
}

const result = spawnSync("npx", ["prisma", "generate", "--schema", schema], {
  stdio: "inherit",
  shell: process.platform === "win32",
});
process.exit(result.status ?? 1);
