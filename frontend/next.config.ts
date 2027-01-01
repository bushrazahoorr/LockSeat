import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const isolated = process.env.LOCKSEAT_ISOLATED_DEV;
const devDir = isolated === "1" ? ".next-test"
  : isolated && /^\d{4,5}$/.test(isolated) ? `.next-dev-${isolated}` : ".next-dev";

const nextConfig = (phase: string): NextConfig => ({
  // Running a build must not replace modules used by a live dev server.
  distDir: phase === PHASE_DEVELOPMENT_SERVER ? devDir : ".next",
  reactStrictMode: true, devIndicators: false,
});

export default nextConfig;
