import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { LanguageProvider } from "../i18n/react";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { openStatement } from "./readPdf";
import { StatementImport, type StatementImportProps } from "./StatementImport";

vi.mock("./readPdf", () => ({ openStatement: vi.fn() }));

const line = (top: number, ...cells: Array<[string, number]>) => ({ page: 1, top, height: 10, cells: cells.map(([text, left]) => ({ text, left, right: left + text.length * 8 })) });
const lines = [
  line(20, ["中華郵政 對帳單 115年11月", 40]),
  line(50, ["日期", 40], ["摘要", 120], ["支出", 260], ["存入", 340], ["餘額", 420], ["備註", 500]),
  line(70, ["115/11/03", 40], ["金融卡消費", 120], ["350", 252], ["650", 412], ["全聯", 500]),
  line(90, ["115/11/05", 40], ["金融卡消費", 120], ["95", 260], ["555", 412], ["街角咖啡", 500]),
  line(110, ["115/11/08", 40], ["轉帳", 120], ["500", 252], ["55", 420], ["房東", 500]),
];
const accounts = [{ id: "a", name: "郵局", currency: "TWD" }, { id: "b", name: "錢包", currency: "TWD" }];
const coffee = { id: "r", kind: "expense", recordState: "active", localDate: "2026-11-04", amount: "95", currency: "TWD", counterparty: "街角咖啡", itemName: "拿鐵", accountName: "錢包", category: "早餐", createdAt: "2026-11-04T00:00:00Z" } as LocalLedgerRecord;

function show(patch: Partial<StatementImportProps> = {}) {
  const props: StatementImportProps = {
    accounts: accounts as never, records: [coffee], categories: ["日用", "早餐", "其他"], onAddAccount: vi.fn(),
    onImport: vi.fn<StatementImportProps["onImport"]>((entries) => ({ imported: entries.map(({ importId }) => importId), reason: null })), onUndoImport: vi.fn(), onMoveStart: vi.fn(() => null), onOpenLedger: vi.fn(), ...patch,
  };
  render(<LanguageProvider><StatementImport {...props} /></LanguageProvider>);
  return props;
}
const choose = (name = "bill.pdf") => fireEvent.change(screen.getByLabelText("選擇銀行帳單 PDF"), { target: { files: [new File(["%PDF-"], name)] } });

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(openStatement).mockReset();
});

describe("StatementImport", () => {
  test("goes through several statements in order, and asks for one bank's password once", async () => {
    vi.mocked(openStatement).mockImplementation(async (_, password) => password === "SECRET99" ? { kind: "lines", lines } : { kind: "password", wrong: Boolean(password) });
    const user = userEvent.setup();
    show();
    fireEvent.change(screen.getByLabelText("選擇銀行帳單 PDF"), { target: { files: ["11月.pdf", "9月.pdf", "10月.pdf"].map((name) => new File(["%PDF-"], name)) } });
    await user.type(await screen.findByLabelText("「9月.pdf」有密碼"), "secret99");
    await user.click(screen.getByRole("button", { name: "打開" }));
    expect(await screen.findByText("9月.pdf")).toBeInTheDocument();
    expect(screen.getByText("後面還有 2 份")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^存入/u }));
    await user.click(screen.getByRole("button", { name: "看下一份（還有 2 份）" }));
    expect(await screen.findByText("10月.pdf")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "先跳過這份" }));
    expect(await screen.findByText("11月.pdf")).toBeInTheDocument();
    expect(screen.queryByText(/後面還有/u)).toBeNull();

    // The next choice starts without it.
    choose();
    expect(await screen.findByLabelText("「bill.pdf」有密碼")).toBeInTheDocument();
  });

  test("offers Gmail only when the app was built with its client ID, and never asks a user for one", () => {
    vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "");
    show();
    expect(screen.queryByText(/Gmail/u)).toBeNull();
    vi.unstubAllEnvs();
    show();
    expect(screen.getByRole("button", { name: "連結 Gmail 信箱" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  test("opens with a password, saves the purchases together, and takes them back", async () => {
    vi.mocked(openStatement).mockImplementation(async (_, password) => password === "SECRET99" ? { kind: "lines", lines } : { kind: "password", wrong: Boolean(password) });
    const user = userEvent.setup();
    const props = show();
    choose();

    const box = await screen.findByLabelText("「bill.pdf」有密碼");
    await user.type(box, "nope");
    await user.click(screen.getByRole("button", { name: "打開" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("密碼不對");
    expect(box).toHaveValue("");
    await user.type(box, "secret99");
    await user.click(screen.getByRole("button", { name: "打開" }));

    const purchases = await screen.findByRole("list", { name: "帳單裡的消費" });
    expect(within(purchases).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText(/對得起來/u)).toBeInTheDocument();
    expect(screen.getByLabelText("這是哪個帳戶的帳單？")).toHaveValue("郵局");
    // Recorded already, and a transfer: both listed, neither ticked.
    expect(screen.getByRole("checkbox", { name: /街角咖啡/u, hidden: true })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: /房東/u, hidden: true })).not.toBeChecked();
    expect(document.body.innerHTML).not.toMatch(/secret99/iu);
    expect(JSON.stringify(Object.entries(window.localStorage))).not.toMatch(/secret99/iu);

    await user.click(screen.getByRole("button", { name: "存入 1 筆 · 支出 $350" }));
    const [entries] = vi.mocked(props.onImport).mock.calls[0];
    expect(entries.map(({ row }) => row)).toEqual([expect.objectContaining({ date: "2026-11-03", account: "郵局", amount: "350", merchant: "全聯", category: "日用" })]);
    await user.click(screen.getByRole("button", { name: "復原" }));
    expect(props.onUndoImport).toHaveBeenCalledWith([entries[0].importId]);
  });

  test("records a transfer between the user's own accounts as one, when they say so", async () => {
    vi.mocked(openStatement).mockResolvedValue({ kind: "lines", lines });
    const user = userEvent.setup();
    const props = show();
    choose();
    await user.click(await screen.findByRole("checkbox", { name: /房東/u, hidden: true }));
    await user.selectOptions(screen.getByLabelText("「房東」的類別"), "轉到「錢包」");
    expect(screen.getByText("會記成轉到「錢包」，不算支出。")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /存入 2 筆 · 支出 \$350/u }));
    const rows = vi.mocked(props.onImport).mock.calls[0][0].map(({ row }) => row);
    expect(rows).toContainEqual(expect.objectContaining({ kind: "transfer", account: "郵局", target_account: "錢包" }));
  });

  test("gives the other rows of a shop the category chosen for one of them", async () => {
    const more = [...lines.slice(0, 3), line(90, ["115/11/05", 40], ["金融卡消費", 120], ["40", 260], ["610", 412], ["阿明的店", 500]),
      line(110, ["115/11/06", 40], ["金融卡消費", 120], ["50", 260], ["560", 412], ["阿明的店", 500]), line(130, ["115/11/07", 40], ["金融卡消費", 120], ["60", 260], ["500", 412], ["別家", 500])];
    vi.mocked(openStatement).mockResolvedValue({ kind: "lines", lines: more });
    const user = userEvent.setup();
    show();
    choose();
    const [first, second] = await screen.findAllByLabelText("「阿明的店」的類別");
    expect(second).toHaveValue("其他");
    await user.selectOptions(first, "早餐");
    expect(second).toHaveValue("早餐");
    expect(screen.getByLabelText("「別家」的類別")).toHaveValue("其他");
    // One that was chosen by hand stays.
    await user.selectOptions(second, "日用");
    expect(first).toHaveValue("早餐");
  });

  test("offers to start the account so that it ends where the statement does, with one undo", async () => {
    vi.mocked(openStatement).mockResolvedValue({ kind: "lines", lines });
    const user = userEvent.setup();
    const props = show();
    choose();
    await user.click(await screen.findByRole("button", { name: /^存入 1 筆/u }));
    await user.click(screen.getByRole("button", { name: "補上，讓餘額一樣" }));
    const [[first], [second]] = vi.mocked(props.onImport).mock.calls;
    expect(second[0].row).toMatchObject({ kind: "fund-addition", account: "郵局", amount: "55" });
    expect(screen.getByText(/餘額和帳單一樣了，\$55/u)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "復原" }));
    expect(props.onUndoImport).toHaveBeenCalledWith([first[0].importId, second[0].importId]);
  });

  test("saves nothing when the ledger refuses, and says why", async () => {
    vi.mocked(openStatement).mockResolvedValue({ kind: "lines", lines });
    const user = userEvent.setup();
    show({ onImport: vi.fn(() => ({ imported: [], reason: "郵局會變成負的" })) });
    choose();
    await user.click(await screen.findByRole("button", { name: /^存入 1 筆/u }));
    expect(screen.getByRole("alert")).toHaveTextContent("郵局會變成負的");
    expect(screen.queryByRole("button", { name: "復原" })).toBeNull();
  });

  test("asks for the account when none fits, and offers to add it", async () => {
    vi.mocked(openStatement).mockResolvedValue({ kind: "lines", lines });
    const user = userEvent.setup();
    const props = show({ accounts: [accounts[1]] as never });
    choose();
    expect(await screen.findByRole("button", { name: /^存入/u })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "新增「郵局」帳戶" }));
    expect(props.onAddAccount).toHaveBeenCalledWith(expect.objectContaining({ name: "郵局", currency: "TWD" }));
  });

  test("asks what a wallet paid for, since the bank does not say", async () => {
    const paid = [["115/11/02", "120", "880"], ["115/11/03", "29", "851"], ["115/11/04", "80", "771"], ["115/11/05", "9", "762"]];
    vi.mocked(openStatement).mockResolvedValue({ kind: "lines", lines: [...lines.slice(0, 2), ...paid.map(([date, amount, balance], index) =>
      line(70 + index * 20, [date, 40], ["轉帳支取", 120], [amount, 260], [balance, 412], ["街口支付扣款", 500]))] });
    const user = userEvent.setup();
    const props = show({ records: [], categories: ["日用", "飲料", "午餐", "早餐", "其他"] });
    choose();
    expect(await screen.findByRole("heading", { name: "街口支付 4 筆" })).toBeInTheDocument();
    const rows = within(screen.getByRole("region", { name: "街口支付" })).getAllByRole("listitem");
    const category = (row: number) => within(rows[row]).getByRole("combobox");

    // One payment says nothing about the others.
    await user.selectOptions(category(3), "日用");
    expect(category(2)).toHaveValue("其他");
    await user.type(within(rows[0]).getByRole("textbox"), "咖啡");
    expect(category(0)).toHaveValue("飲料");
    await user.type(within(rows[1]).getByRole("textbox"), "全聯");
    await user.selectOptions(screen.getByLabelText("街口支付 全部的類別"), "午餐");
    // What was chosen or written for a single row stays.
    expect([0, 1, 2, 3].map((row) => (category(row) as HTMLSelectElement).value)).toEqual(["飲料", "日用", "午餐", "日用"]);

    await user.click(screen.getByRole("button", { name: "存入 4 筆 · 支出 $238" }));
    expect(vi.mocked(props.onImport).mock.calls[0][0].map(({ row }) => [row.merchant, row.item_name, row.category])).toEqual([
      ["街口支付", "咖啡", "飲料"], ["全聯", "", "日用"], ["街口支付", "", "午餐"], ["街口支付", "", "日用"],
    ]);
  });

  test("lets a new account be named when the statement does not say its bank", async () => {
    vi.mocked(openStatement).mockResolvedValue({ kind: "lines", lines: lines.slice(1) });
    const user = userEvent.setup();
    const props = show();
    choose();
    await user.type(await screen.findByLabelText(/或新增帳戶/u), "台新銀行");
    await user.click(screen.getByRole("button", { name: "新增" }));
    expect(props.onAddAccount).toHaveBeenCalledWith(expect.objectContaining({ name: "台新銀行", currency: "TWD" }));
  });

  test("opens the other rows when there is no purchase among them", async () => {
    vi.mocked(openStatement).mockResolvedValue({ kind: "lines", lines: [...lines.slice(0, 2), lines[4]] });
    show();
    choose();
    expect(await screen.findByRole("checkbox", { name: /房東/u })).not.toBeChecked();
  });

  test("says so when the layout makes no sense, and shows it with the details covered", async () => {
    vi.mocked(openStatement).mockResolvedValue({ kind: "lines", lines: [line(20, ["王小明 您好", 40]), line(40, ["帳號 12345678", 40])] });
    show();
    choose();
    expect(await screen.findByRole("alert")).toHaveTextContent("看不懂");
    const layout = screen.getByRole("region", { name: /遮掉個資/u });
    expect(layout).toHaveTextContent("帳號 00000000");
    expect(layout.textContent).not.toMatch(/王|小|明|123/u);
  });

  test.each([["not-pdf", "不是 PDF"], ["no-text", "是圖片"], ["broken", "打不開"], ["reader-missing", "沒有載入"]] as const)("explains %s", async (kind, words) => {
    vi.mocked(openStatement).mockResolvedValue({ kind });
    show();
    choose();
    expect(await screen.findByRole("alert")).toHaveTextContent(words);
  });
});
