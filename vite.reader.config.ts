import { defineConfig } from "vite";

/** Builds the message reader the Android app runs while the page is closed. */
export default defineConfig({
  publicDir: false,
  build: {
    outDir: "android/app/src/main/assets",
    emptyOutDir: false,
    target: "es2020",
    lib: { entry: "src/purchases/nativeReader.ts", formats: ["iife"], name: "PurchaseReader", fileName: () => "purchase-reader.js" },
  },
});
