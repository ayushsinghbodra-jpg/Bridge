// Check the real production shared types without auto-loading the incomplete
// installation's unrelated @types packages. This is not an application build.
const path = require('node:path');
const ts = require('typescript');
const program = ts.createProgram([path.resolve(__dirname, '../packages/types/src/index.ts')], {
  target: ts.ScriptTarget.ES2020,
  module: ts.ModuleKind.CommonJS,
  moduleResolution: ts.ModuleResolutionKind.Node10,
  strict: true,
  esModuleInterop: true,
  skipLibCheck: true,
  noEmit: true,
  types: [],
});
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) {
  process.stderr.write(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCanonicalFileName: file => file,
    getCurrentDirectory: () => process.cwd(),
    getNewLine: () => '\n',
  }));
  process.exitCode = 1;
} else {
  console.log('Shared production types: PASS (isolated check; excludes app wiring and tests)');
}
