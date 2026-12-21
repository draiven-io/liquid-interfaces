import { defineConfig } from "tsup";

// ESM only: this is a command-line tool and a test library, not something a
// CommonJS agent links against. The schemas are copied next to the output
// by scripts/copy-schemas.mjs after the build.
export default defineConfig({
  entry: ["src/index.ts", "src/cli.ts"],
  format: ["esm"],
  dts: { entry: "src/index.ts" },
  sourcemap: true,
  clean: true,
  target: "node20",
});
