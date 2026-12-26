import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { useState, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { localToday } from "../appShell/dates";
import { LanguageProvider } from "../i18n/react";
import { AiLedgerPanel } from "./AiLedgerPanel";

vi.mock("./config", () => ({ isAiConfigured: () => true }));
vi.mock("./client", () => ({ requestAiJson: vi.fn() }));

function renderPanel(ui: ReactElement) {
  return render(<LanguageProvider>{ui}</LanguageProvider>);
}

import { noteAiResult } from "./availability";
import { requestAiJson } from "./client";

const accounts = [{ name: "Daily wallet", currency: "TWD" }];
const categories = ["午餐"];

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(requestAiJson).mockReset();
  noteAiResult(true);
});

describe("AiLedgerPanel", () => {
  test("switches to the step-by-step mode B panel", async () => {
    const user = userEvent.setup();
    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} onApplyToForm={vi.fn()} />);

    await user.click(screen.getByRole("tab", { name: "逐欄口說" }));

    expect(screen.getByText(/欄位會一個一個亮起/u)).toBeInTheDocument();
    expect(screen.getByLabelText("日期")).toBeInTheDocument();
  });

  test("reads a pasted bank text on the device and never sends it to the model", async () => {
    const user = userEvent.setup();
    renderPanel(<AiLedgerPanel accounts={accounts} categories={["午餐", "日用"]} defaultAccount="Daily wallet" onSaveRecord={vi.fn(() => null)} onSaveDraft={vi.fn()} />);

    await user.click(screen.getByLabelText("記帳內容"));
    await user.paste("您的信用卡末四碼1234於12/26 13:05在全聯消費新臺幣350元，可用餘額 98,765 元");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    expect(screen.getByText(/\$350/u)).toBeInTheDocument();
    expect(screen.getByText(/沒有傳出去/u)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "存入" })).toBeEnabled();
    expect(requestAiJson).not.toHaveBeenCalled();
  });

  describe("an entry that is in the ledger already", () => {
    const record = { id: "r", kind: "expense", recordState: "active", localDate: "2026-12-25", amount: "350", currency: "TWD", counterparty: "全聯", counterpartyMissing: false, itemName: "衛生紙", itemNameMissing: false } as unknown as LocalLedgerRecord;
    const enter = async (text: string) => {
      const user = userEvent.setup();
      renderPanel(<AiLedgerPanel accounts={accounts} categories={["午餐", "日用", "其他"]} defaultAccount="Daily wallet" records={[record]} onSaveRecord={vi.fn(() => null)} onSaveDraft={vi.fn()} />);
      await user.click(screen.getByLabelText("記帳內容"));
      await user.paste(text);
      await user.click(screen.getByRole("button", { name: "整理成記錄" }));
      await screen.findByRole("region", { name: "等你確認的記錄" });
    };
    beforeEach(() => vi.mocked(requestAiJson).mockResolvedValue({ ok: false, message: "" } as never));

    test("is pointed out for a bank text, whatever name it was written down under", async () => {
      await enter("您的信用卡末四碼1234於2026/12/26 00:05在全家消費新臺幣350元");
      expect(screen.getByText(/已經有「衛生紙」/u)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "存入" })).toBeEnabled();
    });

    test("is pointed out for a sentence only when it names the same thing on the same day", async () => {
      await enter("2026/12/25 全聯 衛生紙 350，2026/12/25 牛肉麵 350，2026/12/24 全聯 衛生紙 350");
      expect(screen.getAllByText(/已經有「衛生紙」/u)).toHaveLength(1);
    });

    test("is pointed out when one text is pasted twice", async () => {
      const text = "您的信用卡末四碼1234於2026/12/20 09:00在全家消費新臺幣60元";
      await enter(`${text}\n${text}`);
      expect(screen.getAllByText(/上面已經有一筆一樣的/u)).toHaveLength(1);
    });
  });

  test("records nothing from a one-time code, and forgets it", async () => {
    const user = userEvent.setup();
    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} defaultAccount="Daily wallet" onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} />);

    const box = screen.getByLabelText("記帳內容");
    await user.click(box);
    await user.paste("您正在全聯消費350元，驗證碼123456");
    expect(window.localStorage.getItem("mealledger.capture.pending")).toBeNull();
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    expect(screen.getByRole("alert")).toHaveTextContent("沒有記帳");
    expect(box).toHaveValue("");
    expect(screen.queryByRole("button", { name: "存入" })).toBeNull();
    expect(requestAiJson).not.toHaveBeenCalled();
  });

  describe("a sentence about the ledger", () => {
    const say = async (user: ReturnType<typeof userEvent.setup>, sentence: string) => {
      await user.type(screen.getByLabelText("記帳內容"), sentence);
      await user.click(screen.getByRole("button", { name: "整理成記錄" }));
    };
    const coffee = { id: "record-1", kind: "expense", recordState: "confirmed", itemName: "咖啡", counterparty: "", counterpartyMissing: true, category: "飲料", amount: "95", currency: "TWD", localDate: localToday(), createdAt: "2026-01-01T00:00:00.000Z" } as unknown as LocalLedgerRecord;

    test("changes a saved amount only after the button says so", async () => {
      const user = userEvent.setup();
      const onFixRecord = vi.fn(() => null);
      renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} records={[coffee]} defaultAccount="Daily wallet" onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} onFixRecord={onFixRecord} />);

      await say(user, "剛剛那筆改成80");
      expect(screen.getByText(/今天的「咖啡」\$95，要改成 \$80 嗎/)).toBeVisible();
      expect(onFixRecord).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "改成 $80" }));
      expect(onFixRecord).toHaveBeenCalledWith("record-1", { amount: "80" });
      expect(screen.getByText("「咖啡」改成 $80 了。")).toBeVisible();
      expect(requestAiJson).not.toHaveBeenCalled();
    });

    test("takes a saved entry out only after the button says so", async () => {
      const user = userEvent.setup();
      const onRemoveRecord = vi.fn();
      renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} records={[coffee]} defaultAccount="Daily wallet" onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} onRemoveRecord={onRemoveRecord} />);

      await say(user, "刪掉上一筆");
      expect(onRemoveRecord).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "刪掉" }));
      expect(onRemoveRecord).toHaveBeenCalledWith("record-1");
    });

    test("saves what is waiting when told to", async () => {
      vi.mocked(requestAiJson).mockResolvedValue({ ok: false, message: "" } as never);
      const user = userEvent.setup();
      const onSaveRecord = vi.fn(() => null);
      renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} defaultAccount="Daily wallet" onSaveRecord={onSaveRecord} onSaveDraft={vi.fn()} />);

      await say(user, "午餐80");
      await screen.findByRole("button", { name: "存入" });
      expect(onSaveRecord).not.toHaveBeenCalled();
      await say(user, "存入");
      expect(onSaveRecord).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("button", { name: "存入" })).toBeNull();
    });

    test("answers what was spent and makes no entry of it", async () => {
      const user = userEvent.setup();
      renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} records={[coffee]} defaultAccount="Daily wallet" onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} />);

      await say(user, "今天花了多少");
      expect(screen.getByText("今天花了 $95，1 筆。")).toBeVisible();
      await say(user, "今天機票花了多少");
      expect(screen.getByText("今天還沒有記到「機票」的花費。")).toBeVisible();
      expect(screen.queryByRole("button", { name: "存入" })).toBeNull();
      expect(screen.getByLabelText("記帳內容")).toHaveValue("");
    });
  });

  test("records nothing when somebody else paid, and says who", async () => {
    const user = userEvent.setup();
    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} defaultAccount="Daily wallet" onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "家庭聚餐3200爸爸付的");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    expect(await screen.findByText(/爸爸付的，不算你的花費/)).toBeVisible();
    expect(screen.getByLabelText("記帳內容")).toHaveValue("家庭聚餐3200爸爸付的");
    expect(requestAiJson).not.toHaveBeenCalled();
  });

  test("turns typed text into a confirmable draft and saves it", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ kind: "expense", date: "7/25", account: "Daily wallet", category: "午餐", counterparty: "麵店", itemName: "牛肉麵", amount: 480, currency: "TWD" }] },
    });
    const onSaveRecord = vi.fn(() => null);
    const user = userEvent.setup();

    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} onSaveRecord={onSaveRecord} onSaveDraft={vi.fn()} onApplyToForm={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "中午吃牛肉麵 480");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    expect(await screen.findByRole("button", { name: "存入" })).toBeInTheDocument();
    expect(screen.getByText(/\$480/u)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "存入" }));

    expect(onSaveRecord).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/已存入 1 筆/u)).toBeInTheDocument();
  });

  test("tops a card up from another account, and shows what is still to come back", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({ ok: false, message: "" } as never);
    const user = userEvent.setup();
    const two = [{ id: "acc-easy", name: "悠遊卡", currency: "TWD" }, { id: "acc-cash", name: "現金", currency: "TWD" }];
    renderPanel(<AiLedgerPanel accounts={two} categories={["午餐", "其他"]} defaultAccount="悠遊卡" onSaveRecord={vi.fn(() => null)} onSaveDraft={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "儲值悠遊卡500，牛肉麵我付了360他之後要還我180");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));
    expect(await screen.findByText("現金 → 悠遊卡")).toBeInTheDocument();
    expect(screen.getByText("他之後要還我 180")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /全部存入|存入/u })).toBeEnabled();
  });

  test("an entry said to come every month is saved that way, and the card can change it", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ account: "Daily wallet", category: "午餐", itemName: "便當月費", amount: 900 }] },
    });
    const onSaveRecord = vi.fn(() => null);
    const user = userEvent.setup();
    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} onSaveRecord={onSaveRecord} onSaveDraft={vi.fn()} onApplyToForm={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "每個月便當月費 900");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));
    expect(await screen.findByText("每個月，到時候先問你")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /便當月費/u, expanded: false }));
    await user.selectOptions(screen.getByLabelText("每個月重複"), "到時候自動記");
    await user.click(screen.getByRole("button", { name: "存入" }));
    expect(onSaveRecord).toHaveBeenCalledWith(expect.objectContaining({ recurrenceChoice: "auto-record-next-cycle", amount: "900" }), expect.anything());
  });

  test("can move a suggestion into the draft queue instead", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ account: "Daily wallet", category: "午餐", amount: 90 }] },
    });
    const onSaveDraft = vi.fn();
    const user = userEvent.setup();

    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} onSaveDraft={onSaveDraft} onApplyToForm={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "早餐 90");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    await user.click(await screen.findByRole("button", { name: "先存草稿" }));

    expect(onSaveDraft).toHaveBeenCalledTimes(1);
  });

  test("does not offer to save when every entry is invalid", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ account: "消失的帳戶", amount: 100 }] },
    });
    const user = userEvent.setup();

    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} onApplyToForm={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "測試 100");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    expect(await screen.findByText(/消失的帳戶.*不存在/u)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "存入" })).toBeDisabled();
  });

  test("does not mislabel an unsupported kind as expense", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ kind: "refund", account: "Daily wallet", category: "午餐", amount: 100 }] },
    });
    const user = userEvent.setup();

    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} onApplyToForm={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "退款 100");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    expect(await screen.findByText("未知類型")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "支出" })).toHaveAttribute("aria-pressed", "false");
  });

  test("shows what the model recognized even when the draft is rejected", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ kind: "expense", date: "7/25", counterparty: "同事", itemName: "便當", amount: 480 }] },
    });
    const user = userEvent.setup();

    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} onApplyToForm={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "7/25 中午和同事吃便當 480");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    expect(await screen.findByRole("button", { name: "編輯 便當" })).toHaveTextContent("$480");
    expect(screen.getByLabelText("對象")).toHaveValue("同事");
    expect(screen.getByText(/帳戶.*不存在/u)).toBeInTheDocument();
  });

  test("shows issues instead of confirm buttons for invalid suggestions", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ account: "消失的帳戶", amount: 100 }] },
    });
    const user = userEvent.setup();

    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} onApplyToForm={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "測試 100");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    expect(await screen.findByText(/帳戶.*不存在/u)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "存入" })).toBeDisabled();
  });

  test("lets the user prefill the ledger form when the account is missing", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ kind: "expense", date: "7/25", itemName: "牛肉麵", amount: 480 }] },
    });
    const onApplyToForm = vi.fn();
    const user = userEvent.setup();

    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} onApplyToForm={onApplyToForm} />);

    await user.type(screen.getByLabelText("記帳內容"), "7/25 牛肉麵 480");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    const button = await screen.findByRole("button", { name: "用完整表單填" });
    expect(button).toBeInTheDocument();

    await user.click(button);

    expect(onApplyToForm).toHaveBeenCalledTimes(1);
  });

  test("offers the apply-to-form action for valid suggestions too", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ kind: "expense", account: "Daily wallet", category: "午餐", itemName: "牛肉麵", amount: 480 }] },
    });
    const onApplyToForm = vi.fn();
    const user = userEvent.setup();

    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} onApplyToForm={onApplyToForm} />);

    await user.type(screen.getByLabelText("記帳內容"), "牛肉麵 480");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    await user.click(await screen.findByRole("button", { name: "編輯 牛肉麵" }));
    const button = screen.getByRole("button", { name: "用完整表單填" });
    expect(screen.getByRole("button", { name: "存入" })).toBeEnabled();

    await user.click(button);

    expect(onApplyToForm).toHaveBeenCalledTimes(1);
  });

  test("shows the item name even when the model omits the counterparty", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ kind: "expense", date: "7/25", account: "Daily wallet", category: "午餐", itemName: "牛肉麵", amount: 480, currency: "TWD" }] },
    });
    const user = userEvent.setup();

    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} onApplyToForm={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "7/25 中午吃牛肉麵 480");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    expect(await screen.findByRole("button", { name: "存入" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "編輯 牛肉麵" })).toBeInTheDocument();
    expect(screen.queryByText(/商家不詳/u)).not.toBeInTheDocument();
  });

  test("lets the user edit a field in place before confirming", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ kind: "expense", date: "7/25", account: "Daily wallet", category: "午餐", counterparty: "麵店", itemName: "牛肉麵", amount: 480, currency: "TWD" }] },
    });
    const onSaveRecord = vi.fn((_draft: unknown, _extra?: unknown[]) => null);
    const user = userEvent.setup();
    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} onSaveRecord={onSaveRecord} onSaveDraft={vi.fn()} onApplyToForm={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "7/25 中午吃牛肉麵 480");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));
    await screen.findByRole("button", { name: "存入" });

    await user.click(screen.getByRole("button", { name: "編輯 牛肉麵" }));
    const amount = screen.getByLabelText("金額");
    await user.clear(amount);
    await user.type(amount, "500");

    expect(screen.getByRole("button", { name: "編輯 牛肉麵" })).toHaveTextContent("$500");
    await user.click(screen.getByRole("button", { name: "存入" }));

    expect(onSaveRecord).toHaveBeenCalledTimes(1);
    const draft = onSaveRecord.mock.calls[0][0] as { amount: string };
    expect(draft.amount).toBe("500");
  });

  test("creates a mentioned new account on confirm under the auto policy", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ kind: "expense", date: "7/25", account: "新錢包", category: "午餐", itemName: "牛肉麵", amount: 480 }] },
    });
    const autoPolicy = { account: "auto", category: "auto" } as const;
    const onResolveNewEntities = vi.fn(() => []);
    const onSaveRecord = vi.fn(() => null);
    const user = userEvent.setup();

    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} entityPolicy={autoPolicy} onResolveNewEntities={onResolveNewEntities} onSaveRecord={onSaveRecord} onSaveDraft={vi.fn()} onApplyToForm={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "新錢包 中午吃牛肉麵 480");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    expect(await screen.findByRole("button", { name: "存入" })).toBeInTheDocument();
    expect(screen.getByText("新帳戶")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "存入" }));

    expect(onResolveNewEntities).toHaveBeenCalledTimes(1);
    expect(onResolveNewEntities).toHaveBeenCalledWith(expect.objectContaining({ newAccount: "新錢包" }));
    expect(onSaveRecord).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/已存入 1 筆/u)).toBeInTheDocument();
  });

  test("asks before creating a new entity under the ask policy and writes on approval", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ kind: "expense", date: "7/25", account: "新錢包", category: "午餐", itemName: "牛肉麵", amount: 480 }] },
    });
    const askPolicy = { account: "ask", category: "ask" } as const;
    const onResolveNewEntities = vi.fn(() => []);
    const onSaveRecord = vi.fn(() => null);
    const user = userEvent.setup();

    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} entityPolicy={askPolicy} onResolveNewEntities={onResolveNewEntities} onSaveRecord={onSaveRecord} onSaveDraft={vi.fn()} onApplyToForm={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "新錢包 中午吃牛肉麵 480");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    await user.click(await screen.findByRole("button", { name: "存入" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(/帳戶「新錢包」/u);
    expect(onSaveRecord).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "新增並存入" }));

    expect(onResolveNewEntities).toHaveBeenCalledTimes(1);
    expect(onSaveRecord).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText(/已存入 1 筆/u)).toBeInTheDocument();
  });

  test("auto-creates a not-yet-existing transfer destination and writes with it", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ kind: "transfer", date: "7/25", account: "Daily wallet", transferAccount: "新儲蓄戶", amount: 100, currency: "TWD" }] },
    });
    const autoPolicy = { account: "auto", category: "auto" } as const;
    const onResolveNewEntities = vi.fn(() => []);
    const onSaveRecord = vi.fn(() => null);
    const user = userEvent.setup();

    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} entityPolicy={autoPolicy} onResolveNewEntities={onResolveNewEntities} onSaveRecord={onSaveRecord} onSaveDraft={vi.fn()} onApplyToForm={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "7/25 錢包轉 100 到新儲蓄戶");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    const confirm = await screen.findByRole("button", { name: "存入" });
    // The card shows the destination (beyond the input field) and marks it
    // as not existing yet.
    expect(screen.getByRole("button", { name: "編輯 轉帳" })).toHaveTextContent("Daily wallet → 新儲蓄戶");
    expect(screen.getAllByText("新帳戶").length).toBeGreaterThan(0);

    await user.click(confirm);

    expect(onResolveNewEntities).toHaveBeenCalledTimes(1);
    expect(onResolveNewEntities).toHaveBeenCalledWith(expect.objectContaining({ newTransferAccount: "新儲蓄戶" }));
    expect(onSaveRecord).toHaveBeenCalledTimes(1);
    expect(onSaveRecord).toHaveBeenCalledWith(expect.objectContaining({ transferAccount: "新儲蓄戶" }), []);
    expect(screen.getByText(/已存入 1 筆/u)).toBeInTheDocument();
  });

  test("asks before creating a new transfer destination under the ask policy", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ kind: "transfer", date: "7/25", account: "Daily wallet", transferAccount: "新儲蓄戶", amount: 100, currency: "TWD" }] },
    });
    const askPolicy = { account: "ask", category: "ask" } as const;
    const onResolveNewEntities = vi.fn(() => []);
    const onSaveRecord = vi.fn(() => null);
    const user = userEvent.setup();

    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} entityPolicy={askPolicy} onResolveNewEntities={onResolveNewEntities} onSaveRecord={onSaveRecord} onSaveDraft={vi.fn()} onApplyToForm={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "7/25 錢包轉 100 到新儲蓄戶");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    await user.click(await screen.findByRole("button", { name: "存入" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(/帳戶「新儲蓄戶」/u);
    expect(onSaveRecord).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "新增並存入" }));

    expect(onResolveNewEntities).toHaveBeenCalledTimes(1);
    expect(onResolveNewEntities).toHaveBeenCalledWith(expect.objectContaining({ newTransferAccount: "新儲蓄戶" }));
    expect(onSaveRecord).toHaveBeenCalledTimes(1);
    expect(onSaveRecord).toHaveBeenCalledWith(expect.objectContaining({ transferAccount: "新儲蓄戶" }), []);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText(/已存入 1 筆/u)).toBeInTheDocument();
  });

  test("keeps the suggestion unconfirmed when the ask dialog is cancelled", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ kind: "expense", date: "7/25", account: "新錢包", category: "午餐", itemName: "牛肉麵", amount: 480 }] },
    });
    const askPolicy = { account: "ask", category: "ask" } as const;
    const onResolveNewEntities = vi.fn(() => []);
    const onSaveRecord = vi.fn(() => null);
    const user = userEvent.setup();

    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} entityPolicy={askPolicy} onResolveNewEntities={onResolveNewEntities} onSaveRecord={onSaveRecord} onSaveDraft={vi.fn()} onApplyToForm={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "新錢包 中午吃牛肉麵 480");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    await user.click(await screen.findByRole("button", { name: "存入" }));
    await user.click(screen.getByRole("button", { name: "取消" }));

    expect(onSaveRecord).not.toHaveBeenCalled();
    expect(onResolveNewEntities).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "存入" })).toBeInTheDocument();
  });

  test("marks inferred fields and leaves explicitly stated ones unmarked", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ kind: "expense", date: "7/25", account: "Daily wallet", category: "午餐", counterparty: "麵店", itemName: "牛肉麵", amount: 480, currency: "TWD", explicit: ["date", "counterparty", "itemName", "amount"] }] },
    });
    const user = userEvent.setup();

    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} onApplyToForm={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "7/25 中午吃牛肉麵 480");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    const card = await screen.findByRole("button", { name: "編輯 牛肉麵" });
    const marked = Array.from(card.querySelectorAll(".inferred-field"), (element) => element.textContent);
    expect(marked).toEqual(["午餐", "Daily wallet"]);
    expect(screen.getByText(/有底線的是猜的/u)).toBeInTheDocument();
  });

  test("fills the account and category a sentence leaves out", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({ ok: true, data: { items: [{ kind: "expense", itemName: "牛肉麵", amount: 180, explicit: ["itemName", "amount"] }] } });
    const onSaveRecord = vi.fn((_draft: { account: string; category: string }) => null);
    const user = userEvent.setup();
    renderPanel(<AiLedgerPanel accounts={accounts} categories={["午餐", "其他"]} defaultAccount="Daily wallet" onSaveRecord={onSaveRecord} onSaveDraft={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "牛肉麵 180{Enter}");
    await user.click(await screen.findByRole("button", { name: "存入" }));

    expect(onSaveRecord.mock.calls[0][0]).toMatchObject({ account: "Daily wallet", category: "其他" });
  });
});

describe("AiLedgerPanel usual entries", () => {
  test("adds a usual entry for today with one tap, without asking the AI", async () => {
    const onSaveRecord = vi.fn((_draft: { itemName: string; date: string }) => null);
    const user = userEvent.setup();
    const input = { kind: "expense", account: "Daily wallet", category: "午餐", counterparty: "", itemName: "便當", amount: "110", currency: "TWD" };
    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} usual={[{ name: "便當", category: "午餐", amount: "110", currency: "TWD", input }]} onSaveRecord={onSaveRecord} onSaveDraft={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /便當/u }));
    await user.click(screen.getByRole("button", { name: "存入" }));

    expect(onSaveRecord.mock.calls[0][0]).toMatchObject({ itemName: "便當", date: localToday() });
    expect(requestAiJson).not.toHaveBeenCalled();
  });
});

describe("AiLedgerPanel without a working AI", () => {
  const spoken = "午餐牛肉麵 180 咖啡 80";

  test("reads the sentence on the device and says so", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({ ok: false, message: "現在連不上 AI" });
    const user = userEvent.setup();
    renderPanel(<AiLedgerPanel accounts={accounts} categories={["午餐", "飲料"]} defaultAccount="Daily wallet" onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), `${spoken}{Enter}`);

    expect(await screen.findByRole("button", { name: "編輯 牛肉麵" })).toHaveTextContent("$180");
    expect(screen.getByRole("button", { name: "編輯 咖啡" })).toHaveTextContent("飲料");
    expect(screen.getByText(/內建的規則/u)).toBeInTheDocument();
    expect(screen.queryByText("現在連不上 AI")).not.toBeInTheDocument();
  });

  test("asks a missing AI once, then reads the next sentences at once", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({ ok: false, message: "offline" });
    const user = userEvent.setup();
    renderPanel(<AiLedgerPanel accounts={accounts} categories={["午餐", "飲料"]} defaultAccount="Daily wallet" onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "午餐牛肉麵 180{Enter}");
    expect(await screen.findByText(/內建的規則/u)).toBeInTheDocument();

    await user.type(screen.getByLabelText("記帳內容"), "咖啡 80{Enter}");
    expect(await screen.findByRole("button", { name: "編輯 咖啡" })).toBeInTheDocument();
    expect(screen.queryByText(/內建的規則/u)).not.toBeInTheDocument();
    expect(requestAiJson).toHaveBeenCalledTimes(1);
  });

  test("saves every entry in one tap, each against the state the last one left", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({ ok: false, message: "offline" });
    const created: string[] = [];
    const saved: string[] = [];

    function Harness() {
      const [known, setKnown] = useState<Array<{ name: string; currency: string }>>([]);
      return (
        <AiLedgerPanel
          accounts={known}
          categories={["午餐", "飲料"]}
          defaultAccount="現金"
          entityPolicy={{ account: "auto", category: "existing" }}
          onResolveNewEntities={({ newAccount }) => {
            if (newAccount && !known.some((account) => account.name === newAccount)) {
              created.push(newAccount);
              setKnown([...known, { name: newAccount, currency: "TWD" }]);
            }
            return [];
          }}
          onSaveRecord={(draft) => { saved.push(draft.itemName); return null; }}
          onSaveDraft={vi.fn()}
        />
      );
    }

    const user = userEvent.setup();
    renderPanel(<Harness />);
    await user.type(screen.getByLabelText("記帳內容"), `${spoken}{Enter}`);
    await user.click(await screen.findByRole("button", { name: "全部存入（2 筆）" }));

    expect(await screen.findByText("已存入 2 筆，共 $260")).toBeInTheDocument();
    expect(saved).toEqual(["牛肉麵", "咖啡"]);
    // Both entries name the same new account; it is created once.
    expect(created).toEqual(["現金"]);
  });

  test("keeps what is left when one entry cannot be saved", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({ ok: false, message: "offline" });
    const onSaveRecord = vi.fn((draft: { itemName: string }) => draft.itemName === "咖啡" ? "餘額不足" : null);
    const user = userEvent.setup();
    renderPanel(<AiLedgerPanel accounts={accounts} categories={["午餐", "飲料"]} defaultAccount="Daily wallet" onSaveRecord={onSaveRecord} onSaveDraft={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), `${spoken}{Enter}`);
    await user.click(await screen.findByRole("button", { name: "全部存入（2 筆）" }));

    expect(await screen.findByText("餘額不足")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "編輯 牛肉麵" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "編輯 咖啡" })).toBeInTheDocument();
  });

  test("keeps unsaved entries and typed text when the page is left and reopened", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({ ok: false, message: "offline" });
    const user = userEvent.setup();
    const panel = <AiLedgerPanel accounts={accounts} categories={categories} defaultAccount="Daily wallet" onSaveRecord={() => null} onSaveDraft={vi.fn()} />;

    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 6, 25, 12) });
    try {
      const first = renderPanel(panel);
      await user.type(screen.getByLabelText("記帳內容"), "午餐牛肉麵 180{Enter}");
      await screen.findByRole("button", { name: "存入" });
      await user.type(screen.getByLabelText("記帳內容"), "還有咖啡");
      first.unmount();

      // The next day it is still the entry of the day it was said.
      vi.setSystemTime(new Date(2026, 6, 26, 12));
      const second = renderPanel(panel);
      expect(screen.getByRole("button", { name: "編輯 牛肉麵" })).toHaveTextContent("昨天");
      expect(screen.getByLabelText("記帳內容")).toHaveValue("還有咖啡");

      await user.clear(screen.getByLabelText("記帳內容"));
      await user.click(screen.getByRole("button", { name: "存入" }));
      second.unmount();

      renderPanel(panel);
      expect(screen.queryByRole("button", { name: "編輯 牛肉麵" })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  test("asks for the price when none was said, and accepts it on the card", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({ ok: false, message: "offline" });
    const user = userEvent.setup();
    renderPanel(<AiLedgerPanel accounts={accounts} categories={["午餐", "其他"]} defaultAccount="Daily wallet" onSaveRecord={vi.fn(() => null)} onSaveDraft={vi.fn()} />);

    await user.type(screen.getByLabelText("記帳內容"), "牛肉麵{Enter}");
    expect(await screen.findByText("多少錢？")).toBeInTheDocument();
    await user.type(screen.getByLabelText("金額"), "180");

    expect(screen.getByRole("button", { name: "存入" })).toBeEnabled();
  });
});

describe("AiLedgerPanel speech", () => {
  class FakeRecognition {
    static last: FakeRecognition;
    lang = "";
    interimResults = false;
    onstart: (() => void) | null = null;
    onresult: ((event: { results: Array<Array<{ transcript: string }>> }) => void) | null = null;
    onend: (() => void) | null = null;
    onerror: ((event: { error: string }) => void) | null = null;
    start = vi.fn(() => { FakeRecognition.last = this; });
    stop = vi.fn(() => this.onend?.());
  }

  beforeEach(() => {
    vi.stubGlobal("webkitSpeechRecognition", FakeRecognition);
    vi.mocked(requestAiJson).mockResolvedValue({ ok: false, message: "offline" });
  });
  afterEach(() => vi.unstubAllGlobals());

  test("shows the words live and sorts them out when the speaker stops", async () => {
    const user = userEvent.setup();
    renderPanel(<AiLedgerPanel accounts={accounts} categories={["午餐", "其他"]} defaultAccount="Daily wallet" onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "用說的" }));
    act(() => FakeRecognition.last.onstart?.());
    act(() => FakeRecognition.last.onresult?.({ results: [[{ transcript: "午餐牛肉麵" }], [{ transcript: "180" }]] }));
    expect(screen.getByText("午餐牛肉麵180")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "說完了" }));

    expect(await screen.findByRole("button", { name: "編輯 牛肉麵" })).toHaveTextContent("$180");
  });

  test("explains a blocked microphone", async () => {
    const user = userEvent.setup();
    renderPanel(<AiLedgerPanel accounts={accounts} categories={categories} onSaveRecord={vi.fn()} onSaveDraft={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "用說的" }));
    act(() => {
      FakeRecognition.last.onerror?.({ error: "not-allowed" });
      FakeRecognition.last.onend?.();
    });

    expect(screen.getByRole("alert")).toHaveTextContent("麥克風被擋住了");
  });
});
