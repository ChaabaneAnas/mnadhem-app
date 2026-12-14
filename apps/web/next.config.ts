import path from "node:path";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

// `next dev` / `next build` both run with cwd = apps/web.
const monorepoRoot = path.resolve(process.cwd(), "../..");

// Docker-image build only (apps/web/Dockerfile sets DOCKER_BUILD=1).
const isDockerBuild = process.env.DOCKER_BUILD === "1";

const nextConfig: NextConfig = {
  // npm hoists `next` (and every other dependency) to the monorepo root, so the
  // bundler has to be rooted there to resolve it -- Turbopack cannot resolve
  // anything above its root, and rooted at apps/web it panics with "Next.js
  // package not found" on every request. Next derives this root from
  // `turbopack.root || outputFileTracingRoot || <project dir>`, so setting the
  // dedicated `turbopack.root` keeps the dev bundler correct without forcing
  // `outputFileTracingRoot` (and the whole-monorepo file tracing it implies)
  // onto non-Docker builds.
  turbopack: {
    root: monorepoRoot,
  },
  ...(isDockerBuild
    ? {
        output: "standalone",
        outputFileTracingRoot: monorepoRoot,
      }
    : {}),
  serverExternalPackages: ['pg', '@prisma/adapter-pg', '@mnadhem/database'],
  typescript: {
    ignoreBuildErrors: true,
  },
  // In development we often reach the app through a proxy/tunnel (e.g. VS Code
  // dev tunnels for testing on a phone), whose forwarded host differs from the
  // browser `origin`. Next.js aborts Server Actions on that mismatch, so allow
  // tunnel hosts here. Dev-only — production keeps the strict origin check.
  ...(process.env.NODE_ENV === 'development'
    ? {
        experimental: {
          serverActions: {
            // `**` matches multi-label subdomains like `abc-3001.euw.devtunnels.ms`
            // (a single `*` only matches one label).
            allowedOrigins: ['**.devtunnels.ms', 'localhost:3001'],
          },
        },
      }
    : {}),
};

export default withNextIntl(nextConfig);
