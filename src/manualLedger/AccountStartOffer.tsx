import { friendlyDate, localToday } from "../appShell/dates";
import { useI18n } from "../i18n/react";
import type { LocalAccount } from "./accounts";
import { earlierStarts, type EarlierStart } from "./accountStart";
import { formatAmountString } from "./money";
import type { LocalLedgerRecord } from "./records";

/** Changes the day and amount an account starts with, or says why it cannot. */
export type MoveStart = (recordId: string, start: EarlierStart["to"]) => string | null;

/** Offers, right after an import, to start an account before the older entries it brought. */
export function AccountStartOffer({ importIds, moved, accounts, records, onMoveStart, onMoved, onError }: Readonly<{
  importIds: readonly string[];
  /** Those already moved for this import. */
  moved: readonly EarlierStart[];
  accounts: LocalAccount[];
  records: LocalLedgerRecord[];
  onMoveStart: MoveStart;
  onMoved: (start: EarlierStart, message: string) => void;
  onError: (reason: string) => void;
}>) {
  const { t } = useI18n();
  const starts = earlierStarts(importIds, accounts, records).filter(({ recordId }) => !moved.some((start) => start.recordId === recordId));
  const move = (start: EarlierStart, day: string, amount: string) => {
    const reason = onMoveStart(start.recordId, start.to);
    onError(reason ?? "");
    if (!reason) onMoved(start, t("import.startMoved", { name: start.account, day, amount }));
  };
  return starts.map((start) => {
    const [day, newDay] = [start.from, start.to].map(({ localDate }) => friendlyDate(localDate, localToday()));
    const [amount, newAmount] = [start.from, start.to].map((money) => formatAmountString(money.amount, start.currency));
    return (
      <div className="statement-opening" key={start.recordId}>
        <p>{t("import.startHint", { name: start.account, day, amount, newDay, newAmount })}</p>
        <button className="secondary-action" type="button" onClick={() => move(start, newDay, newAmount)}>{t("import.moveStart")}</button>
      </div>
    );
  });
}
