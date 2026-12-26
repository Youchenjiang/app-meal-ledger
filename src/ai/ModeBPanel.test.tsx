import { render, screen, waitFor } from "@testing-library/react";
import { localToday } from "../appShell/dates";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createLocalAccount } from "../manualLedger/accounts";
import { LanguageProvider } from "../i18n/react";
import { ModeBPanel } from "./ModeBPanel";
import { readPendingSteps, renamePendingAccount } from "./pendingCapture";
import type { SpeechRecognitionLike } from "./speech";

vi.mock("./config", () => ({ isAiConfigured: vi.fn(() => true) }));
vi.mock("./client", () => ({ requestAiJson: vi.fn() }));

import { isAiConfigured } from "./config";
import { noteAiResult } from "./availability";
import { requestAiJson } from "./client";

function renderPanel(ui: ReactElement) {
  return render(<LanguageProvider>{ui}</LanguageProvider>);
}

const accounts = [{ name: "Daily wallet", currency: "TWD" }];
const categories = ["午餐"];

// A fake Web Speech API implementation that emits one transcript per start,
// so the panel's per-field capture path is exercised without a browser. The
// class is stubbed on the global, so the transcript is read from a mutable
// holder at start time.
let nextTranscript = "";

class FakeRecognition implements SpeechRecognitionLike {
  lang = "zh-TW";
  interimResults = false;
  onstart: SpeechRecognitionLike["onstart"] = null;
  onresult: SpeechRecognitionLike["onresult"] = null;
  onend: SpeechRecognitionLike["onend"] = null;
  onerror: SpeechRecognitionLike["onerror"] = null;
  start() {
    this.onstart?.();
    this.onresult?.({ results: [heard(nextTranscript, true)] });
    this.onend?.();
  }
  // skipcq: JS-0321, JS-0105 -- the fake has nothing to stop; the panel's
  // stop() calls must be tolerated without side effects.
  stop() {}
}

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(requestAiJson).mockReset();
  noteAiResult(true);
  vi.mocked(isAiConfigured).mockReturnValue(true);
  nextTranscript = "";
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// A result as the browser delivers it: isFinal sits beside the wordings.
function heard(transcript: string, isFinal: boolean) {
  return Object.assign([{ transcript }], { isFinal });
}

describe("ModeBPanel", () => {
  test("starts on what most entries say, so an ordinary one takes a tap per field", async () => {
    const user = userEvent.setup();
    renderPanel(<ModeBPanel accounts={accounts} categories={categories} defaultAccount="Daily wallet" onSaveRecord={vi.fn()} />);
    const next = () => user.click(screen.getByRole("button", { name: /填入此欄/u }));

    expect(screen.getByLabelText("日期")).toHaveValue(localToday());
    await next();
    expect(screen.getByLabelText("類型")).toHaveValue("支出");
    await next();
    expect(screen.getByLabelText("帳戶")).toHaveValue("Daily wallet");
    await next();
    // A category has no usual value; it is asked for.
    expect(screen.getByLabelText("類別")).toHaveValue("");
  });

  test("asks where the money goes when the kind is said as 轉帳", async () => {
    const user = userEvent.setup();
    renderPanel(<ModeBPanel accounts={accounts} categories={categories} defaultAccount="Daily wallet" onSaveRecord={vi.fn()} />);
    const next = () => user.click(screen.getByRole("button", { name: /填入此欄/u }));

    await next();
    await user.clear(screen.getByLabelText("類型"));
    await user.type(screen.getByLabelText("類型"), "轉帳");
    await next();
    await next();
    await user.type(screen.getByLabelText("轉帳目標"), "Daily wallet");
    await next();
    // Moving money between accounts has no shop and no item.
    expect(screen.getByLabelText("金額")).toBeInTheDocument();
  });

  test("a shop or an item nobody knows can be skipped", async () => {
    const onSaveRecord = vi.fn((_draft: unknown, _extra?: unknown[]) => null);
    const user = userEvent.setup();
    renderPanel(<ModeBPanel accounts={accounts} categories={categories} defaultAccount="Daily wallet" onSaveRecord={onSaveRecord} />);
    const next = () => user.click(screen.getByRole("button", { name: /填入此欄/u }));
    const skip = () => user.click(screen.getByRole("button", { name: "跳過，不填" }));

    await next();
    await next();
    await next();
    expect(screen.queryByRole("button", { name: "跳過，不填" })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("類別"), "午餐");
    await next();
    await skip();
    await skip();
    expect(screen.queryByRole("button", { name: "跳過，不填" })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("金額"), "120");
    await next();
    expect(screen.getAllByText("沒填").length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "✓ 存入明細" }));
    expect(onSaveRecord.mock.calls[0][0]).toMatchObject({ counterpartyMissing: true, itemNameMissing: true, amount: "120" });
  });

  test("walks the fields step by step and saves the assembled draft", async () => {
    const onSaveRecord = vi.fn((_draft: unknown, _extra?: unknown[]) => null);
    const user = userEvent.setup();
    renderPanel(<ModeBPanel accounts={accounts} categories={categories} onSaveRecord={onSaveRecord} />);

    const fill = async (label: string, value: string) => {
      await user.clear(screen.getByLabelText(label));
      await user.type(screen.getByLabelText(label), value);
      await user.click(screen.getByRole("button", { name: /填入此欄/u }));
    };

    await fill("日期", "2026-07-25");
    await fill("類型", "expense");
    await fill("帳戶", "Daily wallet");
    await fill("類別", "午餐");
    await fill("對象", "麵店");
    await fill("品項", "牛肉麵");
    await fill("金額", "480");

    expect(screen.getByText("確認這筆記錄")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /存入明細/u }));

    expect(onSaveRecord).toHaveBeenCalledTimes(1);
    const draft = onSaveRecord.mock.calls[0][0] as { amount: string; account: string; category: string };
    expect(draft.amount).toBe("480");
    expect(draft.account).toBe("Daily wallet");
    expect(draft.category).toBe("午餐");
  });

  test("goes on at the field where it was left, and forgets the answers once saved", async () => {
    const user = userEvent.setup();
    const onSaveRecord = vi.fn(() => null);
    const panel = <ModeBPanel accounts={accounts} categories={categories} defaultAccount="Daily wallet" onSaveRecord={onSaveRecord} />;
    const next = () => user.click(screen.getByRole("button", { name: /填入此欄/u }));
    const first = renderPanel(panel);
    await next();
    await next();
    await next();
    await user.type(screen.getByLabelText("類別"), "午餐");
    await next();
    first.unmount();

    renderPanel(panel);
    for (const [label, value] of [["對象", "麵店"], ["品項", "牛肉麵"], ["金額", "120"]]) {
      await user.type(screen.getByLabelText(label), value);
      await next();
    }
    expect(readPendingSteps().step).toBe(7);
    await user.click(screen.getByRole("button", { name: /存入明細/u }));

    expect(onSaveRecord).toHaveBeenCalledWith(expect.objectContaining({ account: "Daily wallet", category: "午餐", counterparty: "麵店", itemName: "牛肉麵", amount: "120" }), []);
    expect(readPendingSteps()).toEqual({ values: {}, step: 0 });
  });

  test("an account renamed meanwhile is renamed in the waiting answers", () => {
    window.localStorage.setItem("mealledger.capture.steps", JSON.stringify({ values: { date: "2026-12-26", kind: "支出", account: "現金", counterparty: "現金" }, step: 3 }));
    renamePendingAccount("現金", "皮夾");
    expect(readPendingSteps()).toEqual({ values: { date: "2026-12-26", kind: "支出", account: "皮夾", counterparty: "現金" }, step: 3 });
  });

  test("takes back a saved record and returns to its fields", async () => {
    const onSaveRecord = vi.fn((_draft: { id: string }) => null);
    const onUndoSave = vi.fn();
    const user = userEvent.setup();
    renderPanel(<ModeBPanel accounts={accounts} categories={categories} defaultAccount="Daily wallet" onSaveRecord={onSaveRecord} onUndoSave={onUndoSave} />);
    const next = () => user.click(screen.getByRole("button", { name: /填入此欄/u }));

    await next();
    await next();
    await next();
    for (const value of ["午餐", "麵店", "牛肉麵", "480"]) {
      await user.type(screen.getByRole("textbox"), value);
      await next();
    }
    await user.click(screen.getByRole("button", { name: /存入明細/u }));
    await user.click(screen.getByRole("button", { name: "復原" }));

    expect(onUndoSave).toHaveBeenCalledWith([onSaveRecord.mock.calls[0][0].id]);
    expect(screen.getByText("確認這筆記錄")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /存入明細/u }));
    expect(onSaveRecord).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole("button", { name: "再記一筆" }));
    expect(screen.getByLabelText("日期")).toHaveValue(localToday());
  });

  test("corrects a spoken field through the per-field AI prompt", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({ ok: true, data: { value: "2026-08-07" } });
    nextTranscript = "父親節前一天";
    vi.stubGlobal("SpeechRecognition", FakeRecognition);
    const user = userEvent.setup();
    renderPanel(<ModeBPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "用說的" }));

    await waitFor(() => expect(screen.getByLabelText("日期")).toHaveValue("2026-08-07"));
    // 聽到的 row shows the raw transcript, the AI 校對 row carries the value.
    expect(screen.getByText("父親節前一天")).toBeInTheDocument();
    expect(requestAiJson).toHaveBeenCalledWith(expect.objectContaining({ user: "父親節前一天" }));
  });

  test("reads a plain answer on the device, without waiting for the model", async () => {
    nextTranscript = "七月二十五";
    vi.stubGlobal("SpeechRecognition", FakeRecognition);
    const user = userEvent.setup();
    renderPanel(<ModeBPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "用說的" }));
    expect(screen.getByLabelText("日期")).toHaveValue(`${localToday().slice(0, 4)}-07-25`);
    expect(requestAiJson).not.toHaveBeenCalled();
  });

  test("falls back to the raw transcript when AI is not configured", async () => {
    vi.mocked(isAiConfigured).mockReturnValue(false);
    nextTranscript = "2026-07-25";
    vi.stubGlobal("SpeechRecognition", FakeRecognition);
    const user = userEvent.setup();
    renderPanel(<ModeBPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "用說的" }));

    await waitFor(() => expect(screen.getByLabelText("日期")).toHaveValue("2026-07-25"));
    expect(requestAiJson).not.toHaveBeenCalled();
    expect(screen.getByText(/這裡沒有用 AI/u)).toBeInTheDocument();
  });

  test("resolves an offline spoken Chinese date into the date picker", async () => {
    vi.mocked(isAiConfigured).mockReturnValue(false);
    nextTranscript = "七月二十五";
    vi.stubGlobal("SpeechRecognition", FakeRecognition);
    const user = userEvent.setup();
    renderPanel(<ModeBPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "用說的" }));

    await waitFor(() => expect(screen.getByLabelText("日期")).toHaveValue("2026-07-25"));
    expect(requestAiJson).not.toHaveBeenCalled();
  });

  test("applies the last interim transcript when the session ends without a final result", async () => {
    // Some engines stream interim results and then end without ever flagging
    // the last item isFinal (common when the user pauses). The panel must
    // promote the last interim words so the field still gets filled.
    let fired = false;
    class InterimOnlyRecognition implements SpeechRecognitionLike {
      lang = "zh-TW";
      interimResults = true;
      onstart: SpeechRecognitionLike["onstart"] = null;
      onresult: SpeechRecognitionLike["onresult"] = null;
      onend: SpeechRecognitionLike["onend"] = null;
      onerror: SpeechRecognitionLike["onerror"] = null;
      start() {
        // One interim result, then the session ends without a final one.
        this.onstart?.();
        this.onresult?.({ results: [heard("昨天", false)] });
        this.onend?.();
        fired = true;
      }
      // skipcq: JS-0321, JS-0105 -- no-op fake stop, see FakeRecognition.
      stop() {}
    }
    vi.mocked(requestAiJson).mockResolvedValue({ ok: true, data: { value: "" } });
    vi.stubGlobal("SpeechRecognition", InterimOnlyRecognition);
    const user = userEvent.setup();
    renderPanel(<ModeBPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "用說的" }));

    expect(fired).toBe(true);
    // The interim transcript is promoted and resolved into the date field.
    await waitFor(() => {
      const value = (screen.getByLabelText("日期") as HTMLInputElement).value;
      expect(value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
    expect(screen.getByText("昨天")).toBeInTheDocument();
  });

  test("shows the starting hint until the engine fires onstart", async () => {
    // The browser may take a few seconds to load the speech model / grant the
    // microphone; the panel must say it is starting instead of pretending to
    // listen (or looking dead) during that window.
    class SlowRecognition implements SpeechRecognitionLike {
      lang = "zh-TW";
      interimResults = true;
      onstart: SpeechRecognitionLike["onstart"] = null;
      onresult: SpeechRecognitionLike["onresult"] = null;
      onend: SpeechRecognitionLike["onend"] = null;
      onerror: SpeechRecognitionLike["onerror"] = null;
      // skipcq: JS-0105 -- the fake deliberately never fires onstart.
      start() {
        // The engine has not started listening yet — onstart is deferred.
      }
      // skipcq: JS-0321, JS-0105 -- no-op fake stop, see FakeRecognition.
      stop() {}
    }
    vi.stubGlobal("SpeechRecognition", SlowRecognition);
    const user = userEvent.setup();
    renderPanel(<ModeBPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "用說的" }));

    expect(screen.getByText("正在打開麥克風…")).toBeInTheDocument();
    // The button becomes the stop control while starting.
    expect(screen.getByRole("button", { name: "說完了" })).toBeInTheDocument();
  });

  test("shows a date picker for the date field and keeps the raw value for others", async () => {
    const user = userEvent.setup();
    renderPanel(<ModeBPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} />);

    expect(screen.getByLabelText("日期")).toHaveAttribute("type", "date");
    await user.clear(screen.getByLabelText("日期"));
    await user.type(screen.getByLabelText("日期"), "2026-07-25");
    await user.click(screen.getByRole("button", { name: /填入此欄/u }));

    await user.clear(screen.getByLabelText("類型"));
    await user.type(screen.getByLabelText("類型"), "expense");
    expect(screen.getByLabelText("類型")).toHaveAttribute("type", "text");
  });

  test("inserts a transfer destination step for transfers", async () => {
    const user = userEvent.setup();
    renderPanel(<ModeBPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} />);

    await user.clear(screen.getByLabelText("日期"));
    await user.type(screen.getByLabelText("日期"), "2026-07-25");
    await user.click(screen.getByRole("button", { name: /填入此欄/u }));
    await user.clear(screen.getByLabelText("類型"));
    await user.type(screen.getByLabelText("類型"), "transfer");
    await user.click(screen.getByRole("button", { name: /填入此欄/u }));
    await user.clear(screen.getByLabelText("帳戶"));
    await user.type(screen.getByLabelText("帳戶"), "Daily wallet");
    await user.click(screen.getByRole("button", { name: /填入此欄/u }));

    // The next step is the transfer destination; the category step is skipped.
    expect(screen.getByLabelText("轉帳目標")).toBeInTheDocument();
    expect(screen.queryByLabelText("類別")).not.toBeInTheDocument();
  });

  test("creates a new account on save under the auto policy", async () => {
    const createdAccount = createLocalAccount("新錢包", "TWD", "account-1");
    const onResolveNewEntities = vi.fn(() => (createdAccount ? [createdAccount] : []));
    const onSaveRecord = vi.fn(() => null);
    const user = userEvent.setup();
    renderPanel(
      <ModeBPanel
        accounts={accounts}
        categories={categories}
        entityPolicy={{ account: "auto", category: "existing" }}
        onResolveNewEntities={onResolveNewEntities}
        onSaveRecord={onSaveRecord}
      />,
    );

    const fill = async (label: string, value: string) => {
      await user.clear(screen.getByLabelText(label));
      await user.type(screen.getByLabelText(label), value);
      await user.click(screen.getByRole("button", { name: /填入此欄/u }));
    };

    await fill("日期", "2026-07-25");
    await fill("類型", "expense");
    await fill("帳戶", "新錢包");
    await fill("類別", "午餐");
    await fill("對象", "麵店");
    await fill("品項", "牛肉麵");
    await fill("金額", "480");

    await user.click(screen.getByRole("button", { name: /存入明細/u }));

    expect(onResolveNewEntities).toHaveBeenCalledTimes(1);
    expect(onResolveNewEntities).toHaveBeenCalledWith(expect.objectContaining({ newAccount: "新錢包" }));
    expect(onSaveRecord).toHaveBeenCalledTimes(1);
  });
});
