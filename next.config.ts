import type { NextConfig } from "next";

// Keep this file free of host-specific settings. The app runs on Vercel (D-055) but must stay portable
// (Architecture.md section 12): no Vercel-only features.

/**
 * Security headers on every response (T33). No Content-Security-Policy yet: the theme script and Next.js
 * inline scripts would need nonces, which is a separate change.
 */
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  // Opt-out links carry a token in the path; never send the path to other sites.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: { unoptimized: true },
  // No raised Server Action body limit: resume and LinkedIn files go straight from the browser to Supabase
  // Storage (D-056), so no request to the web host carries a file. The default limit is 1 MB.
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
