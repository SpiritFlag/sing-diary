import { defineConfig } from "drizzle-kit";

// Generation never reads credentials or connects to any database.
export default defineConfig({ dialect: "postgresql", schema: "./src/server/schema.ts", out: "./drizzle" });
