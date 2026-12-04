import { existsSync, readFileSync } from "node:fs";
import type { NextConfig } from "next";

// scripts/write-version.mjs (prebuild) yozadi; dev'da fayl yo'q - "dev"
const buildId = existsSync(".build-id") ? readFileSync(".build-id", "utf8").trim() : "dev";

const nextConfig: NextConfig = {
  output: "standalone",
  generateBuildId: async () => buildId,
  env: { NEXT_PUBLIC_BUILD_ID: buildId },
  async headers() {
    return [
      // version.json hech qachon keshlanmasin - aks holda banner chiqmaydi
      { source: "/version.json", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
  },
};

export default nextConfig;
