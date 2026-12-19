import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";

const config: NextConfig = {
  // This folder is not part of the root Bun workspace; keep Next from picking the root lockfile
  turbopack: { root: fileURLToPath(new URL(".", import.meta.url)) },
};

export default config;
