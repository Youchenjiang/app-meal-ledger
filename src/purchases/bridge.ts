import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

// What the Android app tells the page about purchases it read from messages.
// The message itself never comes along: only the amount, shop and day do.

export type PurchaseState =
  /** Recorded, but nobody said yet what was bought. */
  | "waiting"
  | "filled"
  /** The user chose to leave it without a name. */
  | "left"
  /** May be the same purchase as `sameAs`; not counted until the user says so. */
  | "unsure"
  | "removed";

export type Purchase = {
  id: string;
  source: "sms" | "app";
  amount: string;
  foreign: string;
  shop: string;
  date: string;
  /** When the message arrived, in milliseconds. */
  at: number;
  state: PurchaseState;
  answer: string;
  /** The answer came from the last time at this shop, not from the user. */
  remembered: boolean;
  sameAs: string;
  rev: number;
  /** The last revision the ledger has taken over; 0 when it never has. */
  taken: number;
};

export type NotRead = { at: number; why: "unknown" | "other" };

export type PurchaseSettings = {
  smsOn: boolean;
  senders: string[];
  appsOn: boolean;
  apps: string[];
  /** Hour and minute of the evening reminder, or empty for none. */
  remindAt: string;
};

export type PurchaseStatus = {
  settings: PurchaseSettings;
  smsAllowed: boolean;
  notificationsAllowed: boolean;
  appsAllowed: boolean;
  notRead: NotRead[];
  /** How many messages were left alone because they may hold a one-time code. */
  codes: number;
};

export type InstalledApp = { id: string; name: string };
export type Settled = { id: string; state: PurchaseState; answer?: string; shop?: string; amount?: string };

export interface PurchasesPlugin {
  status(): Promise<PurchaseStatus>;
  configure(settings: Partial<PurchaseSettings>): Promise<PurchaseStatus>;
  askForSms(): Promise<PurchaseStatus>;
  askForNotifications(): Promise<PurchaseStatus>;
  openAppSettings(): Promise<void>;
  openNotificationAccess(): Promise<void>;
  apps(): Promise<{ apps: InstalledApp[] }>;
  list(): Promise<{ purchases: Purchase[] }>;
  taken(options: { items: { id: string; rev: number }[] }): Promise<void>;
  settle(options: Settled): Promise<void>;
  /** Reads a text as if it had arrived. With `show`, the notification appears too; nothing is recorded. */
  tryText(options: { text: string; show: boolean }): Promise<{ kind: "code" | "other" | "unknown" | "purchase"; purchases?: { amount: string; foreign: string; shop: string; date: string }[] }>;
  shareFile(options: { name: string; type: string; base64: string }): Promise<void>;
  addListener(event: "changed", listener: () => void): Promise<PluginListenerHandle>;
}

/** True only inside the Android app; the web version has no messages to read. */
export const readsMessages = Capacitor.getPlatform() === "android";

export const Purchases = registerPlugin<PurchasesPlugin>("Purchases");
