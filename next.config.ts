import type { NextConfig } from "next";

// Keep this file free of host-specific settings (Vercel or Cloudflare). Hosting is undecided.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: { unoptimized: true },
  experimental: {
    // Resume uploads are up to 5 MB (FILE_LIMITS) and travel through a Server Action as form data,
    // which adds a little overhead. The default Server Action body limit is 1 MB.
    serverActions: { bodySizeLimit: "6mb" },
  },
};

export default nextConfig;
