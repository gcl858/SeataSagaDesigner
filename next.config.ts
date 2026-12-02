import type {NextConfig} from 'next';

const buildTarget = process.env.BUILD_TARGET;
const isGitHubPages = buildTarget === 'github-pages';
const isVsCodeExtension = buildTarget === 'vscode-extension';
const isStaticExportBuild = isGitHubPages || isVsCodeExtension;
const rawPagesBasePath = (
  process.env.GITHUB_PAGES_BASE_PATH || '/SeataSagaDesigner'
).trim();
const githubPagesBasePath = rawPagesBasePath.startsWith('/')
  ? rawPagesBasePath.replace(/\/+$/, '')
  : `/${rawPagesBasePath.replace(/\/+$/, '')}`;
const basePath = isGitHubPages ? githubPagesBasePath : '';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
    // For vscode-extension, the embedded local Node.js server natively serves /api/saga/ai-layout.
    NEXT_PUBLIC_IS_STATIC_EXPORT: isGitHubPages ? 'true' : 'false',
  },
  // Allow access to remote image placeholder.
  images: {
    ...(isStaticExportBuild ? {unoptimized: true} : {}),
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**', // This allows any path under the hostname
      },
    ],
  },
  output: isStaticExportBuild ? 'export' : 'standalone',
  ...(isStaticExportBuild
    ? {
        ...(basePath ? {basePath} : {}),
        trailingSlash: true,
        pageExtensions: ['tsx', 'jsx'],
      }
    : {}),
  transpilePackages: ['motion'],
  webpack: (config, {dev}) => {
    // HMR is disabled in AI Studio via DISABLE_HMR env var.
    // Do not modify—file watching is disabled to prevent flickering during agent edits.
    if (dev && process.env.DISABLE_HMR === 'true') {
      config.watchOptions = {
        ignored: /.*/,
      };
    }
    return config;
  },
};

export default nextConfig;
