import { useCallback, useEffect, useRef, useState } from "react";
import type { LocalAccount } from "../manualLedger/accounts";
import type { LocalAuditEvent, LocalLedgerRecord } from "../manualLedger/records";
import { Purchases, readsMessages, type NotRead, type Purchase } from "./bridge";
import { isWaiting, takeOver, takenBy, type TakeOver } from "./takeOver";

const ACCOUNT_KEY = "mealledger.purchases.account";

export type PurchasesView = Readonly<{
  /** Entries that still lack a name, the newest first. */
  waiting: readonly LocalLedgerRecord[];
  /** May be the same purchase as another message. */
  unsure: readonly Purchase[];
  /** Look like an entry the user wrote down. */
  alike: TakeOver["alike"];
  /** Bought in a foreign currency; the local price is not known yet. */
  priceless: readonly Purchase[];
  /** Read, but there is no account to record them to. */
  homeless: number;
  notRead: readonly NotRead[];
  accountId: string;
  setAccountId: (id: string) => void;
  name: (record: LocalLedgerRecord, itemName: string) => void;
  leave: (purchaseId: string) => void;
  decide: (purchaseId: string, same: boolean) => void;
  decideAlike: (purchaseId: string, same: boolean) => void;
  price: (purchaseId: string, amount: string) => void;
}>;

/** Keeps the ledger and the purchases the phone read in step, while the app is open and whenever it is opened. */
export function usePurchases({ records, accounts, categories, userId, saved, onChange, onName }: Readonly<{
  records: LocalLedgerRecord[];
  accounts: LocalAccount[];
  categories: readonly string[];
  userId: string;
  /** False while the device does not take the ledger; the phone's list must then not be let go. */
  saved: boolean;
  onChange: (created: LocalLedgerRecord[], updated: LocalLedgerRecord[], events: LocalAuditEvent[]) => void;
  onName: (record: LocalLedgerRecord, itemName: string) => void;
}>): PurchasesView | null {
  const [purchases, setPurchases] = useState<readonly Purchase[]>([]);
  const [notRead, setNotRead] = useState<readonly NotRead[]>([]);
  const [accountId, setAccount] = useState(() => window.localStorage.getItem(ACCOUNT_KEY) ?? "");
  const [apart, setApart] = useState<ReadonlySet<string>>(new Set());
  const [alike, setAlike] = useState<TakeOver["alike"]>([]);
  const latest = useRef({ onChange, onName });
  latest.current = { onChange, onName };

  const load = useCallback(() => {
    if (!readsMessages) return;
    Promise.all([Purchases.list(), Purchases.status()]).then(([list, status]) => {
      setPurchases(list.purchases);
      setNotRead(status.notRead);
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!readsMessages) return undefined;
    load();
    const listening = Purchases.addListener("changed", load);
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      listening.then((listener) => listener.remove()).catch(() => undefined);
    };
  }, [load]);

  const account = accounts.find((item) => item.id === accountId && !item.closedAt);

  useEffect(() => {
    if (!readsMessages || purchases.length === 0) return;
    const result = takeOver(purchases, { records, accounts, account, categories, userId, now: new Date().toISOString(), apart });
    setAlike((current) => current.length === 0 && result.alike.length === 0 ? current : result.alike);
    if (result.created.length + result.updated.length > 0) {
      // The next run, with these in the ledger, tells the phone.
      latest.current.onChange(result.created, result.updated, result.auditEvents);
      return;
    }
    const taken = saved ? takenBy(purchases, records) : [];
    if (taken.length === 0 && result.settled.length === 0) return;
    (async () => {
      if (taken.length > 0) await Purchases.taken({ items: taken });
      for (const item of result.settled) await Purchases.settle(item);
      load();
    })().catch(() => undefined);
  }, [account, accounts, apart, categories, load, purchases, records, saved, userId]);

  if (!readsMessages) return null;

  const settle = (item: Parameters<typeof Purchases.settle>[0]) => {
    Purchases.settle(item).then(load).catch(() => undefined);
  };
  const open = purchases.filter(({ state }) => state === "waiting" || state === "filled");
  return {
    waiting: records.filter(isWaiting).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    unsure: purchases.filter(({ state }) => state === "unsure"),
    alike,
    priceless: open.filter(({ amount }) => !amount),
    homeless: account ? 0 : open.filter(({ taken }) => taken === 0).length,
    notRead,
    accountId: account?.id ?? "",
    setAccountId: (id) => {
      window.localStorage.setItem(ACCOUNT_KEY, id);
      setAccount(id);
    },
    name: (record, itemName) => latest.current.onName(record, itemName),
    leave: (id) => settle({ id, state: "left" }),
    decide: (id, same) => settle({ id, state: same ? "removed" : "waiting" }),
    decideAlike: (id, same) => {
      if (same) settle({ id, state: "removed" });
      else setApart((current) => new Set([...current, id]));
    },
    price: (id, amount) => settle({ id, state: "waiting", amount }),
  };
}
