// Render the actual homepage with React SSR; no browser, Next server, or API required.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const filename = path.resolve(__dirname, '../apps/web/src/app/page.tsx');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  fileName: filename,
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
}).outputText;
const componentModule = { exports: {} };
new Function('require', 'module', 'exports', compiled)(require, componentModule, componentModule.exports);
const html = renderToStaticMarkup(React.createElement(componentModule.exports.default));

test('homepage exposes the registration route with a clear create-account action', () => {
  assert.match(html, /<a\b[^>]*href="\/register"[^>]*>\s*Create account\s*<\/a>/);
});
test('homepage exposes the login route for existing accounts', () => {
  assert.match(html, /<a\b[^>]*href="\/login"[^>]*>\s*Sign in\s*<\/a>/);
});
