const fs = require('node:fs');
const path = require('node:path');

function missingClientModels(prisma, schema) {
  const expected = [...schema.matchAll(/^model\s+(\w+)\s*\{/gm)].map(match => match[1]);
  if (!expected.length) throw new Error('Bridge schema contains no models.');
  return expected.filter(name => prisma?.ModelName?.[name] !== name);
}

if (require.main === module) {
  const schema = fs.readFileSync(path.resolve(__dirname, '../apps/server/prisma/schema.prisma'), 'utf8');
  const missing = missingClientModels(require('@prisma/client').Prisma, schema);
  if (missing.length) {
    console.error('Bridge cannot start: Prisma Client has not been generated for this schema.');
    console.error('Missing models: ' + missing.join(', '));
    console.error('From the repository root, run: npx prisma generate --schema apps/server/prisma/schema.prisma');
    process.exitCode = 1;
  } else {
    console.log('Bridge Prisma Client models verified.');
  }
}
module.exports = { missingClientModels };
