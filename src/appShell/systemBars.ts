import { SystemBars, SystemBarsStyle } from "@capacitor/core";
import { inAndroidApp } from "../purchases/shareFile";

/** The clock above the page is drawn by the phone, which does not know the page's own theme. */
export function matchSystemBars(theme: "dark" | "light"): void {
  if (!inAndroidApp) return;
  SystemBars.setStyle({ style: theme === "dark" ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => undefined);
}
