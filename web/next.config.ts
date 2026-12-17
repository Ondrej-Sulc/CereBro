import type { NextConfig } from 'next';
import path from 'path';
import TsconfigPathsPlugin from 'tsconfig-paths-webpack-plugin';
import { execSync } from 'child_process';
import { createHash } from 'crypto';
import { withPostHogConfig } from '@posthog/nextjs-config';
import { getSourceMapConfig } from './src/lib/observability/source-map-config';
import { isBetaEnvironment } from './src/lib/deployment-tier';

function deriveServerActionsKey(secret: string): string {
  return createHash('sha256')
    .update(`cerebro-next-server-actions:${secret}`)
    .digest('base64');
}

function resolveBuildId(): string {
  const envBuildId =
    process.env.APP_VERSION ||
    process.env.RAILWAY_GIT_COMMIT_SHA ||
    process.env.RAILWAY_DEPLOYMENT_ID ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.DEPLOYMENT_ID ||
    process.env.SOURCE_VERSION;

  if (envBuildId) return envBuildId;

  try {
    return execSync('git rev-parse HEAD').toString().trim();
  } catch {
    return process.env.NODE_ENV === 'production' ? 'unknown-deployment' : 'dev';
  }
}

const buildId = resolveBuildId();
process.env.APP_VERSION = process.env.APP_VERSION || buildId;

const questDataRoot = path.resolve(__dirname, '../src/data/game-quests').replaceAll('\\', '/') + '/';

function isQuestDataJson(resource: string): boolean {
  return resource.endsWith('.json') &&
    path.posix.normalize(resource.replaceAll('\\', '/')).startsWith(questDataRoot);
}

if (!process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY) {
  const actionKeySecret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (actionKeySecret && actionKeySecret !== 'your-auth-secret-here') {
    process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY = deriveServerActionsKey(actionKeySecret);
  }
}

const nextConfig: NextConfig = {
  generateBuildId: async () => buildId,
  env: {
    APP_VERSION: buildId,
    NEXT_PUBLIC_DEPLOYMENT_TIER: isBetaEnvironment() ? 'beta' : process.env.NODE_ENV,
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '10000mb',
    },
    proxyClientMaxBodySize: '50mb',
  },
  outputFileTracingRoot: path.join(__dirname, '../../'),
  serverExternalPackages: ['tesseract.js', '@tesseract.js-data/eng'],
  outputFileTracingIncludes: {
    '/nodes/*': ['../src/data/game-node-modifiers/v2/details/*.json'],
    '/api/war-planning/defender-import': ['../node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'],
  },
  images: {
    qualities: [10, 75, 90],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'storage.googleapis.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'cdn.discordapp.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'img.youtube.com',
        port: '',
        pathname: '/**',
      },
    ],
  },
  transpilePackages: ['@cerebro/core'],
  webpack: (config, { dev, isServer, nextRuntime }) => {
    // Pages and save actions read the same maps. Their separate server layers
    // otherwise compile every lazy quest and tower JSON twice, exhausting the
    // production heap. Share only the data and keep the original lazy imports.
    if (!dev && isServer && nextRuntime === 'nodejs') {
      config.module.rules.push({ test: isQuestDataJson, layer: 'quest-data' });
    }

    if (config.resolve.plugins) {
      config.resolve.plugins.push(new TsconfigPathsPlugin());
    } else {
      config.resolve.plugins = [new TsconfigPathsPlugin()];
    }
    
    // Handle .js imports resolving to .ts files for shared core code
    config.resolve.extensionAlias = {
      '.js': ['.ts', '.tsx', '.js', '.jsx'],
    };

    return config;
  },
};

type ConfigFactory = (phase: string, context: { defaultConfig: NextConfig }) => NextConfig | Promise<NextConfig>;

const config: ConfigFactory = (phase, context) => {
  const sourceMapConfig = getSourceMapConfig(process.env, buildId, phase);
  if (!sourceMapConfig) return nextConfig;
  // The official wrapper returns a phase-aware function (typed as NextConfig).
  // Invoke it here so upload hooks run, while runtime needs no upload credential.
  const configured = withPostHogConfig(nextConfig, sourceMapConfig) as NextConfig | ConfigFactory;
  return typeof configured === 'function' ? configured(phase, context) : configured;
};

export default config;
