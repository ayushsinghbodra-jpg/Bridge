const path = require('path');

const monorepoRoot = path.join(__dirname, '../..');

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Must be relative: Next resolves distDir against the app directory, so an absolute
  // path was embedded verbatim (apps/web/run/media/... locally, apps/web/app/... in
  // Docker, where it also shadowed src/app and produced an app with no routes).
  distDir: '.next-cache/web',
  output: 'standalone',
  // Trace deps from the monorepo root so standalone output lands at a stable path in Docker.
  outputFileTracingRoot: monorepoRoot,
  turbopack: { root: monorepoRoot },
};

module.exports = nextConfig;
