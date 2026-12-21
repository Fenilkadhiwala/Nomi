import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      { source: "/login", destination: "/", permanent: false },
      { source: "/register", destination: "/", permanent: false },
      { source: "/dashboard", destination: "/", permanent: false },
      { source: "/buddy/:path*", destination: "/", permanent: false },
      { source: "/onboarding/:path*", destination: "/", permanent: false },
    ];
  },
};

export default nextConfig;
