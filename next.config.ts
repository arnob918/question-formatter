import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

/**
 * This machine's LAN addresses, so a phone on the same Wi-Fi can load the dev
 * server by the Network URL that `next dev` prints.
 *
 * Next blocks cross-origin requests to `/_next/*` dev resources by default. The
 * casualty is the HMR socket, and a dev client that cannot reach HMR reloads
 * the page every few seconds - which throws away a half-parsed PDF and reads as
 * "it will not open the file" rather than as a hot-reload problem. Listing the
 * hosts is what unblocks it; computing them rather than writing one down keeps
 * it working after DHCP hands out a different address or the network changes.
 */
function lanHosts(): string[] {
  return Object.values(networkInterfaces())
    .flatMap((nets) => nets ?? [])
    .filter((net) => net.family === "IPv4" && !net.internal)
    .map((net) => net.address);
}

const nextConfig: NextConfig = {
  // The repository root, so the bundler does not pick up an unrelated
  // lockfile from a parent directory.
  turbopack: { root: __dirname },
  // The floating dev badge sits on top of the settings sheet on a phone.
  devIndicators: false,
  // Development only; it has no effect on a production build.
  allowedDevOrigins: lanHosts(),
};

export default nextConfig;
