import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
const alias = { "@": fileURLToPath(new URL("./src", import.meta.url)), "server-only": fileURLToPath(new URL("./tests/server-only.ts", import.meta.url)) };

export default defineConfig({
  test: { projects: [
    { plugins: [react()], resolve: { alias }, test: { name: "unit", environment: "jsdom", include: ["tests/unit/**/*.test.{ts,tsx}"], setupFiles: ["./tests/setup.ts"], clearMocks: true } },
    { resolve: { alias }, test: { name: "database", environment: "node", include: ["tests/database/**/*.test.ts"], testTimeout: 20_000 } },
  ] },
});
