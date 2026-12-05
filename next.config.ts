import type { NextConfig } from "next";

/**
 * Deliberately plain. WaveCenter uses only standard Next.js features that
 * run on any host (Dane's condition, 2026-10-11: the stack must stay
 * replaceable). Before adding an option here, ask whether it would only
 * work on Vercel.
 */
const nextConfig: NextConfig = {
  // The Projects section used to be called the Forum. Old links (bookmarks,
  // website buttons) keep working: a permanent redirect to the same path.
  async redirects() {
    return [
      { source: "/forum", destination: "/projects", permanent: true },
      // Each Topic is now called a Project (WC-323): its pages moved from
      // /projects/topics/... to /projects/items/..., in one hop from /forum too.
      { source: "/forum/topics/:path*", destination: "/projects/items/:path*", permanent: true },
      { source: "/projects/topics/:path*", destination: "/projects/items/:path*", permanent: true },
      { source: "/forum/:path*", destination: "/projects/:path*", permanent: true },
    ];
  },
};

export default nextConfig;
