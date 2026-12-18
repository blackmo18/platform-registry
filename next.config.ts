import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets the dev server be opened by LAN address; without it the page never hydrates and boxes stay hidden.
  allowedDevOrigins: ["192.168.123.50"],
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
};

export default nextConfig;
