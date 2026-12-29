import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import type { Purchase, PurchaseStatus, Settled } from "./bridge";

// Stands in for the phone. Everything it holds is made up.
const phone = vi.hoisted(() => ({
  purchases: [] as Purchase[],
  settings: { smsOn: false, senders: [] as string[], appsOn: false, apps: [] as string[], remindAt: "21:00" },
  smsAllowed: false,
  changed: () => {},
}));

vi.mock("./bridge", () => {
  const status = (): PurchaseStatus => ({
    settings: { ...phone.settings }, smsAllowed: phone.smsAllowed, notificationsAllowed: true, appsAllowed: false, notRead: [], codes: 0,
  });
  const edit = (id: string, change: (item: Purchase) => Purchase) => {
    phone.purchases = phone.purchases.map((item) => item.id === id ? change(item) : item);
  };
  return {
    readsMessages: true,
    Purchases: {
      status: async () => status(),
      list: async () => ({ purchases: phone.purchases }),
      configure: async (next: object) => { Object.assign(phone.settings, next); return status(); },
      askForSms: async () => status(),
      askForNotifications: async () => status(),
      openAppSettings: vi.fn(async () => undefined),
      apps: async () => ({ apps: [] }),
      taken: async ({ items }: { items: { id: string; rev: number }[] }) => items.forEach(({ id, rev }) => edit(id, (item) => ({ ...item, taken: rev }))),
      settle: async ({ id, ...next }: Settled) => edit(id, (item) => ({ ...item, ...next, rev: item.rev + 1, taken: item.taken > 0 ? item.rev + 1 : 0 })),
      addListener: async (_: string, listener: () => void) => { phone.changed = listener; return { remove: async () => undefined }; },
    },
  };
});

import { App } from "../App";
import { LanguageProvider } from "../i18n/react";

const RECORDS = "mealledger.manual-ledger.records";
const stored = () => JSON.parse(window.localStorage.getItem(RECORDS) ?? "[]") as { amount: string; itemName: string; tags: string[]; recordState: string }[];
const arrive = async (item: Partial<Purchase>) => {
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  phone.purchases = [...phone.purchases, {
    id: "p1", source: "sms", amount: "249", foreign: "", shop: "", date, at: Date.now(), state: "waiting",
    answer: "", remembered: false, sameAs: "", rev: 1, taken: 0, ...item,
  }];
  await act(async () => { phone.changed(); });
};

beforeEach(() => {
  phone.purchases = [];
  Object.assign(phone.settings, { smsOn: false, senders: [] });
  phone.smsAllowed = false;
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
  window.localStorage.setItem("mealledger.manual-ledger.accounts", JSON.stringify([{ id: "card", name: "郵局 VISA", currency: "TWD" }]));
});

it("records what a message brought and fills it in on the overview", async () => {
  window.localStorage.setItem("mealledger.purchases.account", "card");
  render(<LanguageProvider><App /></LanguageProvider>);
  await arrive({});
  await waitFor(() => expect(stored()).toHaveLength(1));
  await waitFor(() => expect(phone.purchases[0].taken).toBe(1));

  const user = userEvent.setup();
  await user.type(await screen.findByRole("textbox", { name: /買了什麼.*249/ }), "午餐{Enter}");
  await waitFor(() => expect(stored()[0]).toMatchObject({ amount: "249", itemName: "午餐", tags: [] }));
  await waitFor(() => expect(phone.purchases[0]).toMatchObject({ state: "filled", answer: "午餐" }));
  expect(screen.queryByRole("textbox", { name: /買了什麼/ })).toBeNull();
  expect(stored()).toHaveLength(1);
});

it("takes over an answer given in the notification", async () => {
  window.localStorage.setItem("mealledger.purchases.account", "card");
  render(<LanguageProvider><App /></LanguageProvider>);
  await arrive({});
  await waitFor(() => expect(phone.purchases[0]?.taken).toBe(1));
  phone.purchases = [{ ...phone.purchases[0], state: "filled", answer: "咖啡", rev: 2 }];
  await act(async () => { phone.changed(); });
  await waitFor(() => expect(stored()[0]).toMatchObject({ itemName: "咖啡" }));
  await waitFor(() => expect(phone.purchases[0].taken).toBe(2));
});

it("records nothing before an account is chosen, and says so", async () => {
  render(<LanguageProvider><App /></LanguageProvider>);
  await arrive({});
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "去設定" }));
  expect(stored()).toHaveLength(0);
  await user.selectOptions(await screen.findByRole("combobox", { name: "記到哪個帳戶" }), "card");
  await waitFor(() => expect(stored()).toHaveLength(1));
});

it("reads no one before a sender is named, and explains a refused permission", async () => {
  window.history.replaceState(null, "", "/settings#purchases");
  render(<LanguageProvider><App /></LanguageProvider>);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: "收到消費簡訊就自動記一筆" }));
  expect(within(await screen.findByRole("alert")).getByText(/允許受限制的設定/)).toBeTruthy();
  expect(phone.settings.senders).toEqual([]);
  await user.type(screen.getByRole("textbox", { name: "消費簡訊的寄件號碼或名稱" }), "0912345678{Enter}");
  await waitFor(() => expect(phone.settings.senders).toEqual(["0912345678"]));
});
