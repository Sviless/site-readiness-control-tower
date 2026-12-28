import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite loads its own WebAssembly files, so it must stay out of the bundle.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  outputFileTracingIncludes: { "/**": ["./drizzle/**"] },
};

export default nextConfig;
