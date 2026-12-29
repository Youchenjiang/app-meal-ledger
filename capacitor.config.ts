import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.youchenjiang.mealledger",
  appName: "MealLedger",
  webDir: "dist",
  // What is recorded in the app is stored under this address. Changing either
  // word would make every earlier entry disappear from it.
  server: { androidScheme: "https", hostname: "localhost", errorPath: "update-webview.html" },
  // The page is built for this version of the phone's browser part and up. An
  // older one would show nothing at all, so it gets a page that says so.
  android: { allowMixedContent: false, minWebViewVersion: 87 },
  // Bridge calls carry amounts and shops, which do not belong in the phone's log.
  loggingBehavior: "none",
};

export default config;
