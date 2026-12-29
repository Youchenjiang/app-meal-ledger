import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.youchenjiang.mealledger",
  appName: "MealLedger",
  webDir: "dist",
  // What is recorded in the app is stored under this address. Changing either
  // word would make every earlier entry disappear from it.
  server: { androidScheme: "https", hostname: "localhost" },
  android: { allowMixedContent: false },
  // Bridge calls carry amounts and shops, which do not belong in the phone's log.
  loggingBehavior: "none",
};

export default config;
