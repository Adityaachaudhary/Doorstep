import type { NextConfig } from "next";

// Keep this file free of host-specific settings (Vercel or Cloudflare). Hosting is undecided.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: { unoptimized: true },
};

export default nextConfig;
