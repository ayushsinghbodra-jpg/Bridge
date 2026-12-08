const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const web = JSON.parse(read('apps/web/package.json'));
const portOf = command => Number(command.match(/(?:-p|--port)\s+(\d+)/)?.[1] ?? 3000);
const frontendPort = portOf(web.scripts.dev);
const frontendOrigin = `http://localhost:${frontendPort}`;

test('Bridge frontend does not use the port currently serving Grafana', () => {
  assert.notEqual(frontendPort, 3001);
});
test('development, start and preview use the same frontend port', () => {
  assert.equal(portOf(web.scripts.start), frontendPort);
  assert.equal(portOf(web.scripts.preview), frontendPort);
});
test('HTTP and both socket namespaces allow the configured frontend origin by default', () => {
  for (const file of ['apps/server/src/main.ts', 'apps/server/src/message/message/chat.gateway.ts', 'apps/server/src/dm/dm/dm.gateway.ts']) {
    const fallback = read(file).match(/process\.env\.FRONTEND_URL\s*\?\?\s*"([^"]+)"/)?.[1];
    assert.equal(fallback, frontendOrigin, file);
  }
});
test('Docker exposes the frontend on the same host port as local development', () => {
  const webService = read('infrastructure/docker/docker-compose.yml').split(/\n  web:/)[1];
  const mapping = webService.match(/ports:\s*\n\s*-\s*"(\d+):(\d+)"/);
  assert.ok(mapping);
  assert.equal(Number(mapping[1]), frontendPort);
  assert.equal(Number(mapping[2]), 3000);
});
test('example environment config points to the same frontend origin', () => {
  const origin = read('infrastructure/docker/.env.example').match(/^FRONTEND_URL=(.+)$/m)?.[1].trim();
  assert.equal(origin, frontendOrigin);
});
