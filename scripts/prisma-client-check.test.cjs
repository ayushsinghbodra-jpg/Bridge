const { test } = require('node:test');
const assert = require('node:assert/strict');
const { missingClientModels } = require('./verify-prisma-client.cjs');
const schema = 'model User {\n id String\n}\nmodel Session {\n id String\n}\n';
test('rejects the ungenerated Prisma placeholder', () => {
  assert.deepEqual(missingClientModels({}, schema), ['User', 'Session']);
});
test('rejects a stale client missing a current schema model', () => {
  assert.deepEqual(missingClientModels({ ModelName: { User: 'User' } }, schema), ['Session']);
});
test('accepts a client with all current schema models', () => {
  assert.deepEqual(missingClientModels({ ModelName: { User: 'User', Session: 'Session' } }, schema), []);
});
test('does not report success when schema parsing finds no models', () => {
  assert.throws(() => missingClientModels({}, ''), /contains no models/);
});
