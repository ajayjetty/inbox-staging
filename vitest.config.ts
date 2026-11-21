import { defineConfig } from "vitest/config";
// Laptop rule: never more than 2 workers.
export default defineConfig({ test: { include: ["tests/**/*.test.ts"], pool: "forks", poolOptions: { forks: { maxForks: 2, minForks: 1 } }, testTimeout: 30000, hookTimeout: 60000 } });
