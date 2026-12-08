import { defineConfig } from "vitest/config";

// benchmarks/ holds a seed app with its own node:test suite; keep it out.
export default defineConfig({ test: { include: ["src/**/*.test.ts"] } });
