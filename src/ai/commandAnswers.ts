import { friendlyDate, localToday } from "../appShell/dates";
import { t } from "../i18n";
import { formatAccountBalance } from "../manualLedger/balances";
import { flowTotals } from "../manualLedger/ledgerGroups";
import { formatAmountString } from "../manualLedger/money";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { readBudget } from "../overview/budget";
import { askedRecords, lastRecordOf, type Command } from "./command";

/** The commands that are answered and change nothing. */
export type Question = Exclude<Command, { kind: "fix" | "remove" | "save" | "set-budget" }>;

type Answer = Readonly<{ text: string; withBudget?: boolean }>;

/** 這個月花了多少: the total of what is meant, or that there is none. */
function totalAnswer(command: Extract<Question, { kind: "ask" }>, records: readonly LocalLedgerRecord[]): Answer {
  const { income, period, topic } = command;
  const found = askedRecords(records, command, localToday());
  const totals = flowTotals(found);
  const total = (income ? totals.income : totals.spent).map(({ currency, amount }) => formatAccountBalance(amount, currency)).join(" · ");
  const [some, none] = income ? ["command.income", "command.noIncome"] : ["command.spent", "command.noSpending"];
  return {
    text: t(total ? some : none, { period, topic: topic ? `「${topic}」` : "", total, count: found.length }),
    withBudget: !topic && !income,
  };
}

function lastAnswer(topic: string, records: readonly LocalLedgerRecord[]): Answer {
  const record = lastRecordOf(records, topic, localToday());
  if (!record) return { text: t("command.never", { topic }) };
  return { text: t("command.last", { topic, day: friendlyDate(record.localDate, localToday()), amount: formatAmountString(record.amount, record.currency) }) };
}

/** What the ledger says to a question, or to a remark that is no entry. */
export function answerTo(command: Question, records: readonly LocalLedgerRecord[], balanceOf?: (account: string) => string): Answer {
  switch (command.kind) {
    case "budget":
      return { text: readBudget() ? "" : t("command.noBudget"), withBudget: true };
    case "balance":
      return { text: t("command.balance", { name: command.account, amount: balanceOf?.(command.account) ?? t("balance.unknown") }) };
    case "last":
      return lastAnswer(command.topic, records);
    case "nothing":
      return { text: t("command.nothingSpent"), withBudget: true };
    case "owed":
      return { text: t(command.toMe ? "command.owedToMe" : "command.iOwe", { name: command.name, amount: command.amount }) };
    case "ask":
      return totalAnswer(command, records);
  }
}
