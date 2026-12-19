import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // MBT の網羅テストなどは単独で約 3 秒かかり、全件並列の混雑や CI では既定の 5 秒を超えるため延ばす
    testTimeout: 60_000,
  },
})
