import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  trailingSlash: true,
  poweredByHeader: false,
  serverExternalPackages: ["ioredis", "pg", "ali-oss"],
  outputFileTracingIncludes: {
    "/*": ["./lib/schema.sql"],
  },
  experimental: {
    serverActions: { bodySizeLimit: "10mb" },
  },
  turbopack: {},
};

export default nextConfig;
