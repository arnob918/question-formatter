import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The repository root, so the bundler does not pick up an unrelated
  // lockfile from a parent directory.
  turbopack: { root: __dirname },
  // The floating dev badge sits on top of the settings sheet on a phone.
  devIndicators: false,
};

export default nextConfig;
