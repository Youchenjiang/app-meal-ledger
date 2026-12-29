import { isOneTimeCode, readBankText } from "../ai/bankText";

// The Android app runs this file by itself, without the page, when a message
// arrives while the app is closed (android/.../MessageReader.java). It is the
// same reading the page uses for a pasted bank text, so there is one set of
// rules. Nothing of the message leaves this file except what is listed here.

export type ReadPurchase = {
  /** Empty when the message names a foreign price only. */
  amount: string;
  /** The price as written, such as "USD 12.5", when it is a foreign one. */
  foreign: string;
  shop: string;
  /** Empty when the message says no day. */
  date: string;
};

export type MessageReading =
  /** May hold a one-time code: to be forgotten at once. */
  | { kind: "code" }
  /** Not a finished purchase, such as a deposit or a refused payment. */
  | { kind: "other" }
  /** Not understood. The user is told that it came, not what it said. */
  | { kind: "unknown" }
  | { kind: "purchase"; purchases: ReadPurchase[] };

/** Stricter than the page: anything that speaks of a password or a code is left alone. */
const SECRET_WORDS = /密碼|驗證|認證|校驗|確認碼|安全碼|動態|一次性|OTP|passcode|password|\bPIN\b|verif|\bcode\b/iu;
const SPENT_WORDS = /消費|刷卡|簽帳|感應|付款|支付|扣款|交易/u;

export function readMessage(raw: string, today: string): MessageReading {
  const text = raw.normalize("NFKC");
  if (isOneTimeCode(text) || (SECRET_WORDS.test(text) && /\d{4,8}/u.test(text))) return { kind: "code" };
  const reading = readBankText(raw, { accounts: [], categories: [], today });
  if (reading.kind === "code") return reading;
  if (reading.kind === "purchase") {
    return {
      kind: "purchase",
      purchases: reading.inputs.map((input) => {
        const said = new Set(Array.isArray(input.explicit) ? input.explicit : []);
        return {
          amount: String(input.amount ?? ""),
          foreign: String(input.note ?? ""),
          shop: String(input.counterparty ?? ""),
          date: said.has("date") ? String(input.date ?? "") : "",
        };
      }),
    };
  }
  if (reading.kind === "no-purchase") return { kind: "other" };
  // It speaks of spending and holds a number, but does not look like a notice
  // these rules know. Guessing an amount would be worse than saying so.
  return { kind: SPENT_WORDS.test(text) && /\d/u.test(text) ? "unknown" : "other" };
}

(globalThis as { readMessageAsJson?: (raw: string, today: string) => string }).readMessageAsJson = (raw, today) => JSON.stringify(readMessage(raw, today));
