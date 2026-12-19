import type { NextConfig } from "next";

const isMobileBuild = process.env.CAPACITOR_BUILD === "true";
const isSimulator = process.env.SPOTTR_SIMULATOR_NEXT === '1';
const isStagingBranch = process.env.VERCEL_GIT_COMMIT_REF === "staging";
const stagingApiUrl = "https://api-staging.spottr.ro/api/v1";
const stagingWeb = !isMobileBuild && !isSimulator && process.env.VERCEL_ENV !== "production" &&
  (!process.env.VERCEL || isStagingBranch) &&
  (process.env.NEXT_PUBLIC_API_URL ?? (isStagingBranch ? stagingApiUrl : "")) === stagingApiUrl;
// Public spottr-staging-wake stack outputs. Only the hosted staging branch
// uses defaults. A partial override must never pair two different deployments.
const configuredApiId = process.env.NEXT_PUBLIC_STAGING_WAKE_API_ID ?? process.env.EXPO_PUBLIC_STAGING_WAKE_API_ID;
const configuredClientId = process.env.NEXT_PUBLIC_STAGING_WAKE_CLIENT_ID ?? process.env.EXPO_PUBLIC_STAGING_WAKE_CLIENT_ID;
const useStagingDefaults = stagingWeb && isStagingBranch && process.env.VERCEL === "1" &&
  configuredApiId === undefined && configuredClientId === undefined;
const wakeApiId = useStagingDefaults ? "0radmp1zzc" : configuredApiId;
const wakeClientId = useStagingDefaults ? "4ae36ip61s5ln4biec4254l8qu" : configuredClientId;
const wakeEnabled = stagingWeb && /^[a-z0-9]{10}$/.test(wakeApiId ?? "") && /^[a-z0-9]{1,128}$/.test(wakeClientId ?? "");

const nextConfig: NextConfig = {
	distDir: isSimulator ? '.next-simulator' : undefined,
  transpilePackages: ['@packages/app-core', '@packages/browser-core'],
  output: isMobileBuild ? "export" : undefined,
  // An ALB without tasks may answer the catalog preflight without CORS headers.
  // Only proxy the fixed public health read. Operator credentials never go through Next.
  ...(wakeEnabled ? { async rewrites() {
    return [{ source: "/_spottr/staging-health", destination: "https://api-staging.spottr.ro/health" }];
  } } : {}),
  // The iOS association file has no extension; serve its actual JSON type.
  ...(isMobileBuild ? {} : { async headers() { return [{ source: '/.well-known/apple-app-site-association', headers: [{ key: 'Content-Type', value: 'application/json' }] }]; } }),
  // Keep the explicit Vercel environment variable as the primary source. The
  // branch fallback is a safety net: a staging deployment must never silently
  // fall back to the production API when its Preview variable is mis-scoped.
  env: {
    ...(isStagingBranch && !process.env.NEXT_PUBLIC_API_URL ? { NEXT_PUBLIC_API_URL: stagingApiUrl } : {}),
    NEXT_PUBLIC_STAGING_WEB: wakeEnabled ? "1" : "0",
    ...(wakeEnabled ? {
      NEXT_PUBLIC_STAGING_WAKE_API_ID: wakeApiId,
      NEXT_PUBLIC_STAGING_WAKE_CLIENT_ID: wakeClientId,
    } : {}),
  },
  images: {
    unoptimized: isMobileBuild || isSimulator,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "img.magnific.com",
        port: "",
        pathname: "/free-photo/**",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "guerrillaradio.b-cdn.net",
      },
      {
        protocol: "https",
        hostname: "api.spottr.ro",
        pathname: "/api/v1/media/**",
      },
      {
        protocol: "https",
        hostname: "api-staging.spottr.ro",
        pathname: "/api/v1/media/**",
      },
      {
        protocol: "https",
        hostname: "pulse-api.code-lab.ro",
        pathname: "/api/v1/media/**",
      },
    ],
  },
};

export default nextConfig;
