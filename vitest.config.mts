import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Test files share one Postgres database (TEST_DATABASE_URL); the flow tests reset it between tests,
  // so files must not run at the same time or one wipes the other's data mid-test.
  test: { testTimeout: 60000, hookTimeout: 60000, fileParallelism: false },
});
