const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const app = path.join(root, 'apps/web');
const config = require('../apps/web/next.config.js');

test('Turbopack resolves from the Bridge monorepo containing shared dependencies', () => {
  assert.equal(config.turbopack?.root, root);
  assert.ok(fs.existsSync(path.join(config.turbopack.root, 'package-lock.json')));
  assert.equal(config.outputFileTracingRoot, config.turbopack.root);
});
test('Next and Socket.IO runtime dependencies resolve from the web workspace', () => {
  for (const name of ['next', 'socket.io-client', 'debug', 'engine.io-client']) {
    assert.doesNotThrow(() => require.resolve(`${name}/package.json`, { paths: [app] }), name);
  }
});
