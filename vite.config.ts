import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import type { Plugin } from "vite";
import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

/** Writes /sw.js with the files of this build, so the app opens without a network. */
function serviceWorker(): Plugin {
  return {
    name: "mealledger-service-worker",
    apply: "build",
    enforce: "post",
    generateBundle(_, bundle) {
      const built = Object.keys(bundle).filter((name) => /\.(js|css|woff2?)$/.test(name)).map((name) => `/${name}`);
      const fixed = ["/favicon.svg", "/manifest.webmanifest", ...readdirSync("public/icons").map((name) => `/icons/${name}`)];
      const files = [...built, ...fixed].sort((a, b) => a.localeCompare(b));
      const page = bundle["index.html"];
      const build = createHash("sha256")
        .update(files.join("\n"))
        .update(page?.type === "asset" ? String(page.source) : "")
        .digest("hex")
        .slice(0, 12);
      const source = readFileSync("src/pwa/serviceWorker.js", "utf8")
        .replace("self.__APP_FILES__", JSON.stringify(files))
        .replace("self.__APP_BUILD__", JSON.stringify(build));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  envPrefix: ["VITE_", "AI_"],
  build: {
    rollupOptions: {
      output: {
        // Split vendored libraries into their own chunks so the app entry
        // stays under Vite's 500 kB warning threshold and unchanged vendors
        // are cached by browsers across deploys.
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("@supabase")) return "supabase-vendor";
          if (id.includes("lucide-react")) return "icons-vendor";
          if (id.includes("react") || id.includes("scheduler")) return "react-vendor";
          return "vendor";
        },
      },
    },
  },
  test: {
    environment: "happy-dom",
    globals: true,
    exclude: [...configDefaults.exclude, "tests/e2e/**", "supabase/functions/**"],
    setupFiles: "./src/test/setup.ts",
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/main.tsx", "src/test/**", "src/vite-env.d.ts"],
      thresholds: {
        lines: 70,
        functions: 70,
        branches: 60,
        statements: 70,
      },
    },
  },
});
