import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "./App";
import { localToday, shiftMonth, shortDate } from "./appShell/dates";
import { readList, writeList } from "./appShell/listStorage";
import { LanguageProvider } from "./i18n/react";
import type { LocalLedgerRecord } from "./manualLedger/records";

vi.mock("./ai/client", () => ({ requestAiJson: vi.fn() }));
vi.mock("./statements/readPdf", () => ({ openStatement: vi.fn() }));

// happy-dom has no IndexedDB, so the photo store is a map that outlives a render
// the way the browser's database outlives a page.
const photoStore = vi.hoisted(() => new Map<string, File>());
vi.mock("./captureMedia/mediaStore", () => ({
  storePhotos: async (photos: Array<{ id: string; file: File }>) => { photos.forEach(({ id, file }) => photoStore.set(id, file)); return true; },
  loadPhotos: async (ids: Set<string>) => new Map([...photoStore].filter(([id]) => ids.has(id))),
  deletePhotos: async (ids: Iterable<string>) => { for (const id of ids) photoStore.delete(id); },
}));

import { requestAiJson } from "./ai/client";
import { openStatement } from "./statements/readPdf";

function renderWorkspace(path = "/") {
  window.history.pushState(null, "", path);
  return render(<LanguageProvider><App /></LanguageProvider>);
}

function testLocalDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

async function openWorkspace(user: ReturnType<typeof userEvent.setup>) {
  const skipSetup = screen.queryByRole("button", { name: "瀏覽工作區" });
  if (skipSetup) {
    await user.click(skipSetup);
  }
}

async function goToCapture(user: ReturnType<typeof userEvent.setup>) {
  // 新增 is now the voice-capture flow; the manual/scan/meal/attachment tools
  // live on the Zone page, which is where these tests interact with them.
  await user.click(screen.getByRole("button", { name: "專區" }));
}

async function addCaptureAccount(user: ReturnType<typeof userEvent.setup>, name: string, currency = "TWD", trigger = "新增帳戶") {
  const firstAccountButton = screen.queryByRole("button", { name: "建立別的帳戶" });
  if (firstAccountButton) {
    await user.click(firstAccountButton);
  } else {
    await user.click(screen.getByRole("button", { name: trigger }));
  }
  await user.type(screen.getByLabelText("帳戶名稱"), name);
  await user.selectOptions(screen.getByLabelText("幣別"), currency);
  await user.click(screen.getByRole("button", { name: "新增並選用" }));
}

async function addAccount(user: ReturnType<typeof userEvent.setup>, name: string, currency = "TWD") {
  await user.click(screen.getByRole("button", { name: "設定" }));
  await user.click(screen.getByRole("tab", { name: "帳戶" }));
  if (!screen.queryByLabelText("帳戶名稱")) await user.click(screen.getByRole("button", { name: "新增帳戶" }));
  await user.clear(screen.getByLabelText("帳戶名稱"));
  await user.selectOptions(screen.getByLabelText("幣別"), currency);
  await user.type(screen.getByLabelText("帳戶名稱"), name);
  await user.click(screen.getByRole("button", { name: "新增帳戶" }));
}

async function createExpenseRecord(user: ReturnType<typeof userEvent.setup>) {
  await addAccount(user, "Daily wallet");
  await goToCapture(user);
  expect(screen.getByLabelText("帳戶")).toHaveTextContent("Daily wallet");
  await user.selectOptions(screen.getByLabelText("帳戶"), "Daily wallet");
  await user.selectOptions(screen.getByLabelText("類別"), "日用");
  await user.clear(screen.getByLabelText("商家"));
  await user.type(screen.getByLabelText("商家"), "全聯");
  await user.clear(screen.getByLabelText("品項名稱"));
  await user.type(screen.getByLabelText("品項名稱"), "香蕉");
  await user.clear(screen.getByLabelText("金額"));
  await user.type(screen.getByLabelText("金額"), "417");
  await user.click(screen.getByRole("button", { name: "儲存記錄" }));
}

describe("App shell draft flow", () => {
  beforeEach(() => {
    photoStore.clear();
    let nextId = 0;
    vi.stubGlobal("scrollTo", vi.fn());
    vi.stubGlobal("crypto", {
      randomUUID: vi.fn(() => `local-${++nextId}`),
    });
    window.localStorage.clear();
    window.history.pushState(null, "", "/");
  });

  test("opens first-account setup from the overview empty state", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole("button", { name: "建立帳戶" }));
    expect(screen.getByRole("heading", { name: "建立你的第一個帳戶" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("帳戶名稱"), "Travel wallet");
    await user.click(screen.getByRole("button", { name: "建立帳戶" }));
    await user.click(screen.getByRole("button", { name: "概覽" }));

    expect(await screen.findByRole("heading", { name: "概覽" })).toBeInTheDocument();
    expect(screen.getAllByText("Travel wallet").length).toBeGreaterThan(0);
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.custom-categories") ?? "[]")).toEqual(expect.arrayContaining(["飲食", "AI"]));
    expect(JSON.parse(window.localStorage.getItem("mealledger.taxonomy.tags") ?? "[]")).toEqual(expect.arrayContaining(["訂閱"]));
  });

  test("stores the spoken-capture entity policy chosen in Settings", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("tab", { name: "相關設定" }));
    expect(screen.getByRole("heading", { name: "說到沒有的帳戶或類別時" })).toBeInTheDocument();

    const accountRow = screen.getByRole("group", { name: "帳戶" });
    await user.click(within(accountRow).getByRole("radio", { name: "直接新增" }));

    const categoryRow = screen.getByRole("group", { name: "類別" });
    await user.click(within(categoryRow).getByRole("radio", { name: "先問我" }));

    expect(JSON.parse(window.localStorage.getItem("mealledger.ai.entity-policy") ?? "{}")).toEqual({
      account: "auto",
      category: "ask",
    });
  });

  test("switches the UI language from 相關設定 and persists the preference", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("tab", { name: "相關設定" }));
    const languageGroup = screen.getByRole("group", { name: "語言" });
    await user.click(within(languageGroup).getByRole("radio", { name: "English" }));

    // The whole shell re-renders in en-US: nav, settings headings, and <html lang>.
    expect(screen.getByRole("button", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Preferences" })).toBeInTheDocument();
    expect(window.localStorage.getItem("mealledger.locale")).toBe("en-US");
    expect(document.documentElement.lang).toBe("en");

    // Switching back restores the zh-TW baseline.
    const englishLanguageGroup = screen.getByRole("group", { name: "Language" });
    await user.click(within(englishLanguageGroup).getByRole("radio", { name: "繁體中文" }));
    expect(screen.getByRole("button", { name: "設定" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("zh-Hant");
  });

  test("gives several entries one category at once, and takes it back without undoing a later change", async () => {
    const user = userEvent.setup();
    const { unmount } = renderWorkspace();
    await openWorkspace(user);
    await createExpenseRecord(user);
    const [record] = storedRecords();
    const before = record.category;
    unmount();
    window.localStorage.setItem("mealledger.manual-ledger.records", JSON.stringify(["a", "b", "c"].map((id) => ({
      ...record, id, idempotencyKey: id, itemName: `街口支付${id}`, itemNameMissing: false,
    }))));
    renderWorkspace("/ledger");
    const categories = () => storedRecords().map(({ category }) => category);

    await user.click(screen.getByRole("button", { name: "選取" }));
    expect(screen.queryByRole("button", { name: "編輯" })).toBeNull();
    await user.click(screen.getByRole("checkbox", { name: "街口支付a" }));
    await user.click(screen.getByRole("button", { name: "全選 3 筆" }));
    await user.click(screen.getByRole("checkbox", { name: "街口支付c" }));
    expect(screen.getByText("已選 2 筆")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("改成哪個類別"), "交通");
    await user.click(screen.getByRole("button", { name: "改類別" }));
    expect(screen.getByText("2 筆都改成「交通」了。")).toBeInTheDocument();
    expect(categories()).toEqual(["交通", "交通", before]);

    await user.click(screen.getAllByRole("button", { name: "編輯" })[0]);
    const dialog = within(screen.getByRole("dialog"));
    await user.selectOptions(dialog.getByLabelText("類別"), "娛樂");
    await user.click(dialog.getByRole("button", { name: /儲存/u }));
    await user.click(screen.getByRole("button", { name: "復原" }));
    expect(categories().filter((category) => category === before)).toHaveLength(2);
    expect(categories()).toContain("娛樂");
  });

  test("renames an account with its entries and drafts, and deletes only an unused one", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await openWorkspace(user);
    await createExpenseRecord(user);
    await user.type(screen.getByLabelText("商家"), "書店");
    await user.click(screen.getByRole("button", { name: "取消輸入" }));
    await user.click(screen.getByRole("button", { name: "保留為草稿" }));
    await addAccount(user, "Savings");

    await user.click(screen.getByRole("button", { name: "編輯「Daily wallet」" }));
    const dialog = () => within(screen.getByRole("dialog"));
    expect(dialog().getByText(/有 1 筆記錄用到這個帳戶/u)).toBeInTheDocument();
    expect(dialog().queryByRole("button", { name: "刪除帳戶" })).not.toBeInTheDocument();
    await user.clear(dialog().getByLabelText("帳戶名稱"));
    await user.type(dialog().getByLabelText("帳戶名稱"), "savings");
    await user.click(dialog().getByRole("button", { name: "儲存" }));
    expect(dialog().getByRole("alert")).toHaveTextContent("已有同名帳戶");
    await user.clear(dialog().getByLabelText("帳戶名稱"));
    await user.type(dialog().getByLabelText("帳戶名稱"), "錢包");
    await user.click(dialog().getByRole("button", { name: "儲存" }));

    expect(screen.getByLabelText("可用帳戶")).toHaveTextContent("錢包");
    expect(storedRecords()[0]).toMatchObject({ accountName: "錢包", version: 2 });
    expect(JSON.parse(window.localStorage.getItem("mealledger.app-shell.drafts") ?? "[]")).toMatchObject([{ account: "錢包" }]);

    await user.click(screen.getByRole("button", { name: "編輯「Savings」" }));
    await user.click(dialog().getByRole("button", { name: "刪除帳戶" }));
    expect(screen.getByLabelText("可用帳戶")).not.toHaveTextContent("Savings");
  });

  test("puts away an account no longer in use, and keeps its entries and balance", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await openWorkspace(user);
    await createExpenseRecord(user);
    await addAccount(user, "Savings");

    await user.click(screen.getByRole("button", { name: "編輯「Daily wallet」" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("checkbox", { name: /不再使用/u }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "儲存" }));
    expect(within(screen.getByLabelText("可用帳戶")).getAllByRole("listitem").map((item) => item.querySelector("strong")?.textContent)).toEqual(["Savings", "Daily wallet"]);

    await user.click(screen.getByRole("button", { name: "概覽" }));
    const accounts = within(screen.getByRole("region", { name: "帳戶報表" }));
    expect(accounts.getByText("不再使用的 1 個帳戶")).toBeInTheDocument();
    expect(accounts.queryByRole("button", { name: "核對「Daily wallet」的餘額" })).not.toBeInTheDocument();
    expect(accounts.getByRole("button", { name: "核對「Savings」的餘額" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "專區" }));
    const names = within(screen.getByLabelText("帳戶")).getAllByRole("option").map((option) => option.textContent);
    expect(names).toContain("Savings");
    expect(names).not.toContain("Daily wallet");
    expect(storedRecords()[0]).toMatchObject({ accountName: "Daily wallet" });
  });

  test("records an entered starting balance as fund addition", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("tab", { name: "帳戶" }));
    await user.type(screen.getByLabelText("帳戶名稱"), "Bank account");
    await user.click(screen.getByRole("radio", { name: "輸入目前餘額" }));
    await user.type(screen.getByLabelText("目前餘額"), "2500");
    await user.click(screen.getByRole("button", { name: "新增帳戶" }));
    await user.click(screen.getByRole("button", { name: "概覽" }));

    expect(await screen.findByRole("heading", { name: "概覽" })).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]")).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "fund-addition", amount: "2500" })]),
    );

    // The opening balance is an account anchor, not a transaction: it stays
    // out of the ledger history and is surfaced on the account report card.
    await user.click(screen.getByRole("button", { name: "明細" }));
    expect(screen.getByText("還沒有明細。")).toBeInTheDocument();
    expect(screen.queryByText("Initial funds")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "概覽" }));
    const reports = screen.getByLabelText("帳戶報表");
    const bankRow = within(reports).getByText("Bank account").closest(".account-overview-row");
    expect(bankRow?.textContent).toMatch(/原本就有/);
    expect(bankRow?.textContent).toMatch(/\$2,500/);
  });

  test("creates an official local expense record", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await createExpenseRecord(user);

    expect(screen.getByText("已存入明細。")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "開啟明細" }));

    expect(screen.getByRole("heading", { name: "明細" })).toBeInTheDocument();
    const recordList = screen.getByLabelText("已確認的明細記錄");
    expect(within(recordList).getByRole("heading", { name: "今天" })).toBeInTheDocument();
    expect(within(recordList).getByText("全聯")).toBeInTheDocument();
    expect(within(recordList).getByText("$417")).toBeInTheDocument();
    expect(screen.queryByText("No confirmed ledger records yet.")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "概覽" }));
    expect(screen.getAllByText("Daily wallet").length).toBeGreaterThan(0);
    // A code comment left between two elements once printed itself here.
    expect(document.body.textContent).not.toContain("//");
    expect(screen.getAllByText("-$417").length).toBeGreaterThan(0);
  });

  test("switches between all capture intents without creating a ledger record", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await user.click(screen.getByRole("button", { name: /掃描發票/ }));
    expect(screen.getByRole("heading", { name: "掃描發票" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "儲存記錄" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /記錄餐點/ }));
    expect(screen.getByRole("heading", { name: "記錄餐點" })).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]")).toEqual([]);

  });

  test("warns when browser storage cannot persist local changes", async () => {
    const user = userEvent.setup();
    const setItem = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("storage denied");
    });

    try {
      renderWorkspace();
      await openWorkspace(user);
      expect(await screen.findByLabelText(/這台裝置存不了資料/)).toBeInTheDocument();
      expect(screen.getByLabelText(/變更可能會不見/)).toBeInTheDocument();
    } finally {
      setItem.mockRestore();
    }
  });

  test("opens and adds to a ledger with hundreds of entries, even after a failed save", async () => {
    const user = userEvent.setup();
    const first = renderWorkspace();
    await openWorkspace(user);
    await createExpenseRecord(user);
    const [entry] = storedRecords();
    first.unmount();
    writeList("mealledger.manual-ledger.records", Array.from({ length: 700 }, (_, index) => ({ ...entry, id: `old-${index}`, idempotencyKey: `old-${index}` })));

    const setItem = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("storage full");
    });
    try {
      renderWorkspace("/ledger");
      expect(await screen.findByLabelText(/這台裝置存不了資料/)).toBeInTheDocument();
    } finally {
      setItem.mockRestore();
    }
    // What could not be written stays in the store as it was.
    expect(readList("mealledger.manual-ledger.records")).toHaveLength(700);

    await user.click(screen.getAllByRole("button", { name: "編輯" })[0]);
    await user.click(screen.getByRole("button", { name: "作廢" }));
    expect(readList<{ id: string; recordState: string }>("mealledger.manual-ledger.records").filter((record) => record.recordState === "voided")).toHaveLength(1);
  });

  test("saves a meal with multiple photos without creating a ledger record", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await user.click(screen.getByRole("button", { name: /記錄餐點/ }));
    await user.upload(screen.getByLabelText("餐點照片"), [
      new File(["one"], "meal-1.jpg", { type: "image/jpeg" }),
      new File(["two"], "meal-2.jpg", { type: "image/jpeg" }),
    ]);
    await user.click(screen.getByRole("button", { name: "儲存餐點" }));

    expect(screen.getByText("餐點記好了。")).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("mealledger.capture.meals") ?? "[]")).toEqual(
      [expect.objectContaining({ transactionIds: [], mediaAssetIds: [expect.stringContaining("meal-local-1-0-meal-1.jpg"), expect.stringContaining("meal-local-1-1-meal-2.jpg")] })],
    );
    expect(JSON.parse(window.localStorage.getItem("mealledger.capture.upload-queue") ?? "[]")).toEqual(
      expect.arrayContaining([expect.objectContaining({ status: "queued", kind: "meal-photo", name: "meal-1.jpg" }), expect.objectContaining({ kind: "meal-photo", name: "meal-2.jpg" })]),
    );
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]")).toEqual([]);

    await user.click(screen.getByRole("button", { name: "概覽" }));
    expect(within(screen.getByRole("region", { name: "目前的狀況" })).getByText("2 張照片只在這台裝置")).toBeInTheDocument();
    expect(screen.getByText("2 張照片只在這台裝置")).toBeInTheDocument();
  });

  test("opens a real camera capture dialog for meal photos", async () => {
    const user = userEvent.setup();
    const stop = vi.fn();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] }) },
    });
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await user.click(screen.getByRole("button", { name: /記錄餐點/ }));
    await user.click(screen.getByRole("button", { name: "拍照" }));

    expect(await screen.findByRole("dialog", { name: "拍攝餐點照片" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(stop).toHaveBeenCalledOnce();
  });

  test("keeps scanned sources separate from official ledger records", async () => {
    const user = userEvent.setup();
    const originalCreateObjectURL = window.URL.createObjectURL;
    const originalRevokeObjectURL = window.URL.revokeObjectURL;
    const createObjectURL = vi.fn(() => "blob:scan-preview");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(window.URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(window.URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await user.click(screen.getByRole("button", { name: /掃描收據/ }));
    await user.upload(screen.getByLabelText("發票或收據照片"), new File(["scan"], "receipt.jpg", { type: "image/jpeg" }));

    expect(screen.getByText("24 小時後自動刪除")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "receipt.jpg 的預覽" })).toHaveAttribute("src", "blob:scan-preview");
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]")).toEqual([]);
    // What waits is counted on the page that holds it.
    expect(screen.getByRole("button", { name: /^專區/u }).querySelector(".nav-badge")).toHaveTextContent("1");
    expect(screen.getByRole("button", { name: /^明細/u }).querySelector(".nav-badge")).toBeNull();

    await user.click(screen.getByRole("button", { name: "一直留著" }));
    expect(screen.getByText("會一直留著")).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("mealledger.capture.temporary-scans") ?? "[]")).toEqual(
      [expect.objectContaining({ state: "retained", expiresAt: null })],
    );

    await user.click(screen.getByRole("button", { name: "刪掉照片" }));
    expect(screen.queryByText("receipt.jpg")).not.toBeInTheDocument();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:scan-preview");
    expect(photoStore.size).toBe(0);
    expect(JSON.parse(window.localStorage.getItem("mealledger.capture.temporary-scans") ?? "[]")).toEqual(
      [expect.objectContaining({ state: "discarded" })],
    );
    Object.defineProperty(window.URL, "createObjectURL", { configurable: true, value: originalCreateObjectURL });
    Object.defineProperty(window.URL, "revokeObjectURL", { configurable: true, value: originalRevokeObjectURL });
  });

  test("types a record in from a receipt photo, which goes once the record is saved", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    await goToCapture(user);
    await user.click(screen.getByRole("button", { name: /掃描收據/ }));
    await user.upload(screen.getByLabelText("發票或收據照片"), new File(["scan"], "receipt.jpg", { type: "image/jpeg" }));
    await user.click(screen.getByRole("button", { name: "照著記一筆" }));

    expect(screen.getByText("記好之後，這張照片會自動刪掉。")).toBeInTheDocument();
    await user.type(screen.getByLabelText("品項名稱"), "拿鐵");
    expect(screen.getByLabelText("類別")).toHaveValue("飲料");
    await user.clear(screen.getByLabelText("品項名稱"));
    expect(screen.getByLabelText("類別")).toHaveValue("");
    await user.selectOptions(screen.getByLabelText("類別"), "日用");
    await user.type(screen.getByLabelText("商家"), "全聯");
    await user.type(screen.getByLabelText("品項名稱"), "香蕉");
    expect(screen.getByLabelText("類別")).toHaveValue("日用");
    await user.clear(screen.getByLabelText("金額"));
    await user.type(screen.getByLabelText("金額"), "80");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));

    expect(screen.getByText("已存入明細。")).toBeInTheDocument();
    expect(screen.queryByText("記好之後，這張照片會自動刪掉。")).not.toBeInTheDocument();
    expect(photoStore.size).toBe(0);
    expect(screen.getByRole("button", { name: "專區" }).querySelector(".nav-badge")).toBeNull();
  });

  test("brings photos back on the next visit, also when they share a file name", async () => {
    const user = userEvent.setup();
    const first = renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await user.click(screen.getByRole("button", { name: /掃描收據/ }));
    // Phones name every camera shot image.jpg.
    await user.upload(screen.getByLabelText("發票或收據照片"), new File(["one"], "image.jpg", { type: "image/jpeg" }));
    await user.upload(screen.getByLabelText("發票或收據照片"), new File(["another"], "image.jpg", { type: "image/jpeg" }));
    expect(screen.getAllByRole("img", { name: "image.jpg 的預覽" })).toHaveLength(2);
    first.unmount();

    renderWorkspace("/zone");
    await openWorkspace(user);
    await user.click(screen.getByRole("button", { name: /掃描收據/ }));
    expect(await screen.findAllByRole("img", { name: "image.jpg 的預覽" })).toHaveLength(2);
    expect(screen.queryByText("找不到這張照片了，請再選一次")).not.toBeInTheDocument();
  });

  test("lists saved meals and deletes one with its photos", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await user.click(screen.getByRole("button", { name: /記錄餐點/ }));
    await user.type(screen.getByLabelText("用餐備註"), "牛肉麵");
    await user.upload(screen.getByLabelText("餐點照片"), [
      new File(["one"], "meal-1.jpg", { type: "image/jpeg" }),
      new File(["blurry"], "meal-2.jpg", { type: "image/jpeg" }),
    ]);
    await user.click(screen.getByRole("button", { name: "拿掉 meal-2.jpg" }));
    await user.click(screen.getByRole("button", { name: "儲存餐點" }));

    const list = screen.getByRole("region", { name: "記過的餐點" });
    expect(within(list).getByText("牛肉麵")).toBeInTheDocument();
    expect(within(list).getByText(/^今天 \d\d:\d\d$/u)).toBeInTheDocument();
    expect(within(list).getAllByRole("img")).toHaveLength(1);

    await user.click(within(list).getByRole("button", { name: "刪除" }));
    await user.click(within(list).getByRole("button", { name: "確認" }));
    expect(screen.queryByRole("region", { name: "記過的餐點" })).not.toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("mealledger.capture.meals") ?? "[]")).toEqual([]);
    expect(photoStore.size).toBe(0);
  });

  test("saves an expense without a shop or an item", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    await goToCapture(user);
    await user.selectOptions(screen.getByLabelText("帳戶"), "Daily wallet");
    await user.selectOptions(screen.getByLabelText("類別"), "日用");
    await user.clear(screen.getByLabelText("金額"));
    await user.type(screen.getByLabelText("金額"), "80");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));

    expect(screen.getByText("已存入明細。")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "開啟明細" }));

    // The labels are stored, but the ledger names the entry by its category.
    expect(document.querySelector(".record-item")).toHaveTextContent("日用");
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          counterparty: "商家不詳",
          counterpartyMissing: true,
          itemName: "品項不詳",
          itemNameMissing: true,
        }),
      ]),
    );
  });

  test("lets income sources be selected or added inline", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    await goToCapture(user);
    await user.selectOptions(screen.getByLabelText("帳戶"), "Daily wallet");
    await user.selectOptions(screen.getByLabelText("類型"), "income");
    await user.selectOptions(screen.getByLabelText("類別"), "零用錢");
    await user.click(screen.getByRole("button", { name: "新增來源" }));
    await user.type(screen.getByLabelText("新來源"), "Parent");
    await user.click(screen.getByRole("button", { name: "新增並選用" }));
    await user.clear(screen.getByLabelText("金額", { exact: true }));
    await user.type(screen.getByLabelText("金額", { exact: true }), "500");
    expect(screen.getByLabelText("來源")).toHaveValue("Parent");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));
    await user.click(screen.getByRole("button", { name: "開啟明細" }));

    expect(screen.getByText("Parent")).toBeInTheDocument();
  });

  test("exposes clean CSV, JSON, and ZIP exports from Settings", async () => {
    const user = userEvent.setup();
    const createObjectURL = vi.fn(() => "blob:mealledger");
    const revokeObjectURL = vi.fn();
    const originalCreateObjectURL = window.URL.createObjectURL;
    const originalRevokeObjectURL = window.URL.revokeObjectURL;
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    Object.defineProperty(window.URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(window.URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    renderWorkspace();

    await openWorkspace(user);
    await createExpenseRecord(user);
    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("tab", { name: "資料" }));

    expect(screen.getByText("共 1 筆明細，包含固定重複的設定，不含照片。")).toBeInTheDocument();
    expect(screen.getByLabelText("匯出格式")).toHaveValue("csv");
    const downloaded = (format: string) => `已下載 mealledger-${testLocalDate()}.${format}。`;
    await user.click(screen.getByRole("button", { name: "匯出" }));
    expect(await screen.findByText(downloaded("csv"))).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("匯出格式"), "json");
    await user.click(screen.getByRole("button", { name: "匯出" }));
    expect(await screen.findByText(downloaded("json"))).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("匯出格式"), "zip");
    await user.click(screen.getByRole("button", { name: "匯出" }));
    expect(await screen.findByText(downloaded("zip"))).toBeInTheDocument();

    expect(createObjectURL).toHaveBeenCalledTimes(3);
    expect(revokeObjectURL).toHaveBeenCalledTimes(3);
    expect(anchorClick).toHaveBeenCalledTimes(3);
    anchorClick.mockRestore();
    Object.defineProperty(window.URL, "createObjectURL", { configurable: true, value: originalCreateObjectURL });
    Object.defineProperty(window.URL, "revokeObjectURL", { configurable: true, value: originalRevokeObjectURL });
  });

  const importCsv = async (user: ReturnType<typeof userEvent.setup>, lines: string[]) => {
    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("tab", { name: "資料" }));
    await user.upload(screen.getByLabelText("要匯入的 CSV 或 Excel 檔案"), new File([`${lines.join("\n")}\n`], "ledger.csv", { type: "text/csv" }));
  };
  const storedRecords = () => JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as Array<Record<string, unknown>>;

  test("says where data is kept at an address of its own, before anything is set up", async () => {
    window.localStorage.clear();
    renderWorkspace("/privacy");
    expect(screen.getByRole("heading", { level: 1, name: "你的資料放在哪裡" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(7);
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.getByRole("link", { name: "回到 MealLedger" })).toHaveAttribute("href", "/");
  });

  test("offers a category that came in with a file for new entries too", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await openWorkspace(user);
    await importCsv(user, ["日期,帳戶,名稱,種類,金額", `${testLocalDate()},皮夾,飼料,寵物,250`]);
    await user.click(await screen.findByRole("button", { name: "建立「皮夾」（TWD）" }));
    await user.click(screen.getByRole("button", { name: "匯入 1 筆" }));

    await user.click(screen.getByRole("button", { name: "開啟明細" }));
    await user.click(screen.getByRole("button", { name: "編輯" }));
    const category = within(screen.getByRole("dialog")).getByLabelText("類別");
    await user.selectOptions(category, "日用");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: /儲存/u }));
    await user.click(screen.getByRole("button", { name: "編輯" }));
    expect(within(screen.getByRole("dialog")).getByRole("option", { name: "寵物" })).toBeInTheDocument();
  });

  test("shows what a CSV holds before anything is written, and creates the account it names", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await importCsv(user, ["日期,帳戶,店家,名稱,種類,金額", `${testLocalDate()},皮夾,全聯,香蕉,日用,417`, `${testLocalDate()},皮夾,,咖啡,飲料,60`]);

    expect(await screen.findByText("讀到 2 筆：ledger.csv")).toBeInTheDocument();
    expect(screen.getByText("有 2 筆用到「皮夾」，但你還沒有這個帳戶。")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "匯入 2 筆" })).not.toBeInTheDocument();
    expect(storedRecords()).toEqual([]);

    await user.click(screen.getByRole("button", { name: "建立「皮夾」（TWD）" }));
    await user.click(screen.getByRole("button", { name: "匯入 2 筆" }));
    expect(screen.getByText("已匯入 2 筆到明細。")).toBeInTheDocument();
    expect(storedRecords()).toEqual([
      expect.objectContaining({ kind: "expense", counterparty: "全聯", counterpartyMissing: false }),
      expect.objectContaining({ kind: "expense", itemName: "咖啡", counterpartyMissing: true }),
    ]);

    await user.click(screen.getByRole("button", { name: "開啟明細" }));
    expect(screen.getByText("香蕉")).toBeInTheDocument();
    expect(screen.getByText("咖啡")).toBeInTheDocument();
  });

  test("takes back an import and can bring the same rows in again", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    const before = storedRecords().length;
    await importCsv(user, ["date,kind,account,amount,merchant,item_name,category", `${testLocalDate()},支出,Daily wallet,417,全聯,香蕉,日用`]);

    await user.click(await screen.findByRole("button", { name: "匯入 1 筆" }));
    expect(storedRecords()).toHaveLength(before + 1);
    await user.click(screen.getByRole("button", { name: "復原" }));
    expect(storedRecords()).toHaveLength(before);
    await user.click(screen.getByRole("button", { name: "匯入 1 筆" }));
    expect(storedRecords()).toHaveLength(before + 1);
  });

  test("brings the monthly repeat of an exported entry to another device", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    const next = `${shiftMonth(localToday().slice(0, 7), 1)}-05`;
    await importCsv(user, [
      "id,date,kind,account,amount,merchant,item_name,category,recurrence_choice,recurrence_amount_mode,recurrence_status,recurrence_day,recurrence_next",
      `rent-from-another-phone,${testLocalDate()},expense,Daily wallet,12000,房東,房租,居住,auto-record-next-cycle,fixed,active,5,${next}`,
    ]);
    await user.click(await screen.findByRole("button", { name: "匯入 1 筆" }));
    expect(storedRecords().slice(-1)[0]).toMatchObject({ recurrenceStatus: "active", repeatDay: 5, repeatNext: next });
    expect(storedRecords().filter((record) => record.itemName === "房租")).toHaveLength(1);
  });

  test("connects an imported refund to its expense and shows both sides", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    const day = testLocalDate();
    await importCsv(user, [
      "id,date,kind,account,amount,merchant,item_name,category,refund_reason,refund_subtype,refund_linked_record_ids",
      `record-from-another-phone,${day},expense,Daily wallet,417,全聯,香蕉,日用,,,`,
      `refund-from-another-phone,${day},refund,Daily wallet,200,小明,,日用,代墊,payback,record-from-another-phone`,
    ]);
    await user.click(await screen.findByRole("button", { name: "匯入 2 筆" }));
    const [expense, refund] = storedRecords().slice(-2);
    expect(refund.refundLinkedRecordIds).toEqual([expense.id]);

    await user.click(screen.getByRole("button", { name: "開啟明細" }));
    await user.click(screen.getByRole("button", { name: "編輯", description: "小明" }));
    expect(screen.getByText("退的是香蕉，今天，$417。")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "取消" }));
    await user.click(screen.getByRole("button", { name: "編輯", description: "香蕉" }));
    expect(screen.getByText("今天退回 $200。")).toBeInTheDocument();
  });

  test("keeps possible duplicates out until each one is settled", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await createExpenseRecord(user);
    const row = `${testLocalDate()},expense,Daily wallet,417,TWD,全聯,香蕉,日用`;
    await importCsv(user, ["date,kind,account,amount,currency,merchant,item_name,category", row, row, row]);

    expect(await screen.findByText("可能重複的 3 筆")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^匯入 \d+ 筆$/u })).not.toBeInTheDocument();
    expect(screen.getAllByText("明細裡已經有「香蕉」。")).toHaveLength(3);

    await user.click(screen.getAllByRole("button", { name: "不是同一筆，匯入" })[0]);
    await user.click(screen.getAllByRole("button", { name: "放到草稿" })[0]);
    await user.click(screen.getByRole("button", { name: "是同一筆，不匯入" }));
    expect(storedRecords()).toHaveLength(2);
    expect(screen.queryByText(/可能重複的/u)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "開啟明細" }));
    expect(screen.getByText("1 筆草稿")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^明細/u }).querySelector(".nav-badge")).toHaveTextContent("1");
    await user.click(screen.getByRole("button", { name: "存入明細" }));
    expect(storedRecords()).toHaveLength(3);
  });

  test("asks once about an unclear category and applies it to every row", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    const before = storedRecords().length;
    await importCsv(user, ["日期,帳戶,店家,種類,金額", `${testLocalDate()},Daily wallet,甲,特殊,10`, `${testLocalDate()},Daily wallet,乙,特殊,20`]);

    expect(await screen.findByText("需要處理的 2 筆")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("「特殊」改成哪一類"), "手續費");
    await user.click(screen.getByRole("button", { name: "匯入 2 筆" }));
    expect(storedRecords().slice(before).map((record) => record.category)).toEqual(["手續費", "手續費"]);
  });

  test("takes back an entry saved by hand and puts it back in the form", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await createExpenseRecord(user);
    const saved = storedRecords().length;

    await user.click(screen.getByRole("button", { name: "專區" }));
    await user.selectOptions(screen.getByLabelText("類別"), "日用");
    await user.type(screen.getByLabelText("商家"), "書店");
    await user.type(screen.getByLabelText("品項名稱"), "筆");
    await user.type(screen.getByLabelText("金額"), "45");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));
    expect(storedRecords().filter((record) => record.recordState === "active")).toHaveLength(saved + 1);

    await user.click(screen.getByRole("button", { name: "復原" }));
    expect(storedRecords().filter((record) => record.recordState === "active")).toHaveLength(saved);
    expect(screen.getByLabelText("商家")).toHaveValue("書店");
    expect(screen.getByLabelText("金額")).toHaveValue(45);
    expect(screen.queryByRole("button", { name: "復原" })).not.toBeInTheDocument();
  });

  test("offers cancel choices and persists an incomplete manual entry as a local draft", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    await goToCapture(user);
    await user.selectOptions(screen.getByLabelText("帳戶"), "Daily wallet");
    await user.type(screen.getByLabelText("商家"), "全聯");
    await user.click(screen.getByRole("button", { name: "取消輸入" }));

    expect(screen.getByRole("dialog", { name: "取消輸入" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "繼續編輯" }));
    expect(screen.queryByRole("dialog", { name: "取消輸入" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("商家")).toHaveValue("全聯");

    await user.click(screen.getByRole("button", { name: "取消輸入" }));
    await user.click(screen.getByRole("button", { name: "保留為草稿" }));
    expect(screen.getByText("已存成草稿，可以到明細繼續。")).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("mealledger.app-shell.drafts") ?? "[]")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: /^明細/u }));
    expect(screen.getByText("1 筆草稿")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "繼續填" }));
    expect(screen.getByRole("heading", { name: "專區" })).toBeInTheDocument();
    expect(screen.getByLabelText("商家")).toHaveValue("全聯");
    await user.selectOptions(screen.getByLabelText("類別"), "日用");
    await user.type(screen.getByLabelText("品項名稱"), "香蕉");
    await user.clear(screen.getByLabelText("金額"));
    await user.type(screen.getByLabelText("金額"), "80");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));
    expect(screen.getByText("已存入明細。")).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("mealledger.app-shell.drafts") ?? "[]")).toHaveLength(0);
  });

  test("a draft opened and left alone stays a draft, and kept changes replace it", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    const drafts = () => JSON.parse(window.localStorage.getItem("mealledger.app-shell.drafts") ?? "[]") as Array<{ counterparty: string }>;
    const cancelWith = async (choice: string) => {
      await user.click(screen.getByRole("button", { name: "取消輸入" }));
      await user.click(screen.getByRole("button", { name: choice }));
    };
    const continueDraft = async () => {
      await user.click(screen.getByRole("button", { name: /^明細/u }));
      await user.click(screen.getByRole("button", { name: "繼續填" }));
    };

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    await goToCapture(user);
    await user.type(screen.getByLabelText("商家"), "全聯");
    await cancelWith("保留為草稿");

    // Whoever opens a draft has chosen what to record already.
    await continueDraft();
    expect(screen.queryByRole("toolbar", { name: "記錄類型" })).not.toBeInTheDocument();

    // Going elsewhere lets go of it: the form is empty the next time.
    await user.click(screen.getByRole("button", { name: /^明細/u }));
    await goToCapture(user);
    expect(screen.getByRole("toolbar", { name: "記錄類型" })).toBeInTheDocument();
    expect(screen.getByLabelText("商家")).toHaveValue("");
    expect(drafts()).toHaveLength(1);

    await continueDraft();
    await user.type(screen.getByLabelText("商家"), "福利中心");
    await cancelWith("保留為草稿");
    expect(drafts().map((draft) => draft.counterparty)).toEqual(["全聯福利中心"]);
    expect(screen.getByRole("toolbar", { name: "記錄類型" })).toBeInTheDocument();
  });

  test("discarding a manual entry clears the changed form without creating a record", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    await goToCapture(user);
    await user.selectOptions(screen.getByLabelText("帳戶"), "Daily wallet");
    await user.type(screen.getByLabelText("商家"), "全聯");
    await user.click(screen.getByRole("button", { name: "取消輸入" }));
    await user.click(screen.getByRole("button", { name: "丟棄變更" }));

    expect(screen.getByText("已取消輸入。")).toBeInTheDocument();
    // The form starts over on the usual account, ready for the next entry.
    expect(screen.getByLabelText("商家")).toHaveValue("");
    expect(screen.getByLabelText("帳戶")).toHaveValue("Daily wallet");
    expect(window.localStorage.getItem("mealledger.manual-ledger.records")).toBe("[]");
  });

  test("offers recurrence intent and keeps variable amounts out of auto-record", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("confirm", vi.fn(() => true));
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    await goToCapture(user);
    await user.selectOptions(screen.getByLabelText("帳戶"), "Daily wallet");
    await user.selectOptions(screen.getByLabelText("類別"), "日用");
    await user.type(screen.getByLabelText("商家", { exact: true }), "全聯");
    await user.type(screen.getByLabelText("品項名稱", { exact: true }), "香蕉");
    await user.clear(screen.getByLabelText("金額", { exact: true }));
    await user.type(screen.getByLabelText("金額", { exact: true }), "417");

    const recurrence = screen.getByLabelText("下次要怎麼記");
    expect(within(recurrence).getByRole("option", { name: "到時候自動記" })).toBeEnabled();
    // 不重複 has no next cycle: a hint replaces the dead next-cycle controls.
    expect(screen.getByText("只記這一次，之後不會再問。")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "每次金額不一樣" })).not.toBeInTheDocument();

    // Picking a recurring behavior reveals the amount control and the schedule.
    await user.selectOptions(recurrence, "prompt-next-cycle");
    await user.click(screen.getByRole("checkbox", { name: "每次金額不一樣" }));
    expect(within(recurrence).getByRole("option", { name: "到時候自動記" })).toBeDisabled();

    await user.click(screen.getByRole("checkbox", { name: "每次金額不一樣" }));
    await user.selectOptions(recurrence, "auto-record-next-cycle");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));
    await user.click(screen.getByRole("button", { name: "開啟明細" }));

    // Cycle controls live in the floating record dialog footer.
    await user.click(screen.getByRole("button", { name: "編輯" }));
    expect(screen.getByRole("button", { name: "先暫停" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "不再重複" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "先暫停" }));
    expect(screen.getByRole("button", { name: "繼續" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "繼續" }));
    expect(screen.getByRole("button", { name: "先暫停" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "不再重複" }));
    await user.click(screen.getByRole("button", { name: "確認" }));
    expect(screen.queryByRole("button", { name: "先暫停" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "不再重複" })).not.toBeInTheDocument();
  });

  test("converts an unresolved expense in place after completing its details", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    await goToCapture(user);
    await user.selectOptions(screen.getByLabelText("帳戶"), "Daily wallet");
    await user.selectOptions(screen.getByLabelText("類型"), "unresolved-expense");
    await user.click(screen.getByRole("radio", { name: "日" }));
    await user.clear(screen.getByLabelText("日期"));
    await user.type(screen.getByLabelText("日期"), "2026-07-12");
    await user.clear(screen.getByLabelText("金額", { exact: true }));
    await user.type(screen.getByLabelText("金額", { exact: true }), "80");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));
    await user.click(screen.getByRole("button", { name: "開啟明細" }));

    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.click(screen.getByRole("button", { name: "補齊細節" }));
    // The dialog is named after the record's translated kind, not the raw enum:
    // "unresolved-expense" was leaking into a user-facing name.
    const editor = screen.getByRole("form", { name: "補齊 忘了記的支出" });
    await user.clear(within(editor).getByLabelText("日期"));
    await user.type(within(editor).getByLabelText("日期"), "2026-07-12");
    await user.type(within(editor).getByLabelText("類別"), "日用");
    await user.type(within(editor).getByLabelText("商家"), "Store");
    await user.type(within(editor).getByLabelText("品項名稱"), "Tea");
    await user.click(within(editor).getByRole("button", { name: "轉為支出" }));

    expect(screen.getByText("Store")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "補齊細節" })).not.toBeInTheDocument();
  });

  test("opens the workspace and navigates between core routes", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    expect(screen.queryByRole("button", { name: /open workspace/i })).not.toBeInTheDocument();
    await openWorkspace(user);

    expect(screen.getByRole("heading", { name: "概覽" })).toBeInTheDocument();

    for (const [navigationLabel, heading] of [["概覽", "概覽"], ["明細", "明細"], ["新增", "新增"], ["專區", "專區"], ["設定", "設定"]]) {
      await user.click(screen.getByRole("button", { name: navigationLabel }));
      expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: navigationLabel })).toHaveAttribute("aria-current", "page");
    }
  });

  test("uses the root URL as the canonical Overview path", async () => {
    const user = userEvent.setup();
    renderWorkspace("/overview");

    await openWorkspace(user);
    expect(screen.getByRole("heading", { name: "概覽" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");

    await user.click(screen.getByRole("button", { name: "概覽" }));
    expect(window.location.pathname).toBe("/");
  });

  test("uses the FAB and ledger record entry actions", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await user.click(screen.getByRole("button", { name: "新增" }));
    expect(screen.getByRole("heading", { name: "新增" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^明細/u }));
    await user.click(screen.getByRole("button", { name: "開始一筆記錄" }));
    expect(screen.getByRole("heading", { name: "新增" })).toBeInTheDocument();
  });

  test("recovers safely from an unknown route", async () => {
    const user = userEvent.setup();
    renderWorkspace("/missing");

    await openWorkspace(user);

    expect(screen.getByRole("heading", { name: "未知頁面" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "找不到頁面" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /前往概覽/i }));

    expect(screen.getByRole("heading", { name: "概覽" })).toBeInTheDocument();
  });

  test("resolves supported nested routes without losing the shell route", async () => {
    const user = userEvent.setup();
    renderWorkspace("/ledger/draft/draft-42");

    await openWorkspace(user);
    expect(screen.getByRole("heading", { name: "明細" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "未知頁面" })).not.toBeInTheDocument();

    window.history.pushState(null, "", "/settings/localization");
    act(() => window.dispatchEvent(new PopStateEvent("popstate")));
    expect(screen.getByRole("heading", { name: "設定" })).toBeInTheDocument();
  });

  test("updates the status strip for offline and online events", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);

    act(() => window.dispatchEvent(new Event("offline")));
    expect(screen.getByText("離線")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "設定" }));
    expect(screen.getByRole("heading", { name: "設定" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "目前的狀況" })).not.toBeInTheDocument();

    act(() => window.dispatchEvent(new Event("online")));
    await user.click(screen.getByRole("button", { name: "概覽" }));
    expect(screen.queryByRole("region", { name: "目前的狀況" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "設定" }));
    expect(screen.getByRole("heading", { name: "雲端備份" })).toBeInTheDocument();
  });

  test("keeps an offline manual record visibly local-only", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    act(() => window.dispatchEvent(new Event("offline")));
    await createExpenseRecord(user);

    expect(screen.getByText("離線")).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]")).toEqual(
      expect.arrayContaining([expect.objectContaining({ status: "local-only", kind: "expense" })]),
    );

    await user.click(screen.getByRole("button", { name: "開啟明細" }));
    expect(screen.getByLabelText("已確認的明細記錄")).toHaveTextContent("這些記錄只存在這台裝置");
  });

  test("rejects malformed CSV without touching the local ledger", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("tab", { name: "資料" }));
    await user.upload(screen.getByLabelText("要匯入的 CSV 或 Excel 檔案"), new File(["unknown,other\nvalue\n"], "invalid.csv", { type: "text/csv" }));

    const rejectionMessage = await screen.findByText(/^這個檔案沒辦法匯入：/u);
    expect(rejectionMessage).toHaveTextContent("找不到認得的欄位。第一列要有日期、帳戶、金額這類名稱。");
    expect(window.localStorage.getItem("mealledger.manual-ledger.records")).toBe("[]");
  });

  test("shows local record counts as records are created", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    expect(screen.queryByText("沒有草稿")).not.toBeInTheDocument();

    await goToCapture(user);
    await createExpenseRecord(user);

    await user.click(screen.getByRole("button", { name: /^明細/u }));
    expect(screen.getByLabelText("已確認的明細記錄")).toHaveTextContent("全聯");
  });

  test("requires a transfer account before saving a transfer", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    await addAccount(user, "Savings");
    await goToCapture(user);
    await user.selectOptions(screen.getByLabelText("帳戶"), "Daily wallet");
    await user.selectOptions(screen.getByLabelText("類型"), "transfer");
    await user.clear(screen.getByLabelText("金額"));
    await user.type(screen.getByLabelText("金額"), "1000");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));

    expect(screen.queryByText("已存入明細。")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("商家")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("來源")).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("目的地帳戶"), "Savings");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));

    expect(screen.getByText("已存入明細。")).toBeInTheDocument();
  });

  test("shows cross-currency and fee fields only for transfers", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    await addAccount(user, "Japan cash");
    await goToCapture(user);
    await user.selectOptions(screen.getByLabelText("帳戶"), "Daily wallet");
    await user.selectOptions(screen.getByLabelText("類型"), "transfer");
    await user.click(screen.getByRole("radio", { name: "跨幣別" }));

    expect(screen.getByLabelText("來源帳戶")).toBeInTheDocument();
    expect(screen.getByLabelText("目的地帳戶")).toBeInTheDocument();
    expect(screen.getByLabelText("來源金額")).toBeInTheDocument();
    expect(screen.getByLabelText("目的地金額")).toBeInTheDocument();
    expect(screen.queryByLabelText("手續費帳戶")).not.toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "加入轉帳手續費" }));

    expect(screen.getByLabelText("手續費帳戶")).toBeInTheDocument();
    expect(screen.getByLabelText("手續費金額")).toBeInTheDocument();
    expect(screen.getByLabelText("手續費類別")).toBeInTheDocument();
    expect(screen.queryByLabelText("商家")).not.toBeInTheDocument();
  });

  test("derives record currencies from the selected accounts", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    await addAccount(user, "Japan cash", "JPY");
    await goToCapture(user);
    await user.selectOptions(screen.getByLabelText("帳戶"), "Japan cash");

    expect(screen.getByText("JPY", { exact: true })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("帳戶"), "Daily wallet");
    await user.selectOptions(screen.getByLabelText("類型"), "transfer");
    expect(within(screen.getByLabelText("目的地帳戶")).queryByRole("option", { name: "Japan cash (JPY)" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "跨幣別" }));
    await user.selectOptions(screen.getByLabelText("目的地帳戶"), "Japan cash");
    expect(screen.getByText("JPY", { exact: true })).toBeInTheDocument();
  });

  test("uses native radios for keyboard transfer switching", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    await goToCapture(user);
    await user.selectOptions(screen.getByLabelText("帳戶"), "Daily wallet");
    await user.selectOptions(screen.getByLabelText("類型"), "transfer");

    const sameCurrency = screen.getByRole("radio", { name: "同幣別" });
    sameCurrency.focus();
    await user.keyboard("{ArrowRight}");

    expect(screen.getByRole("radio", { name: "跨幣別" })).toBeChecked();
  });

  test("requires local account setup before a capture account can be selected", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);

    expect(screen.getByText("還差一步")).toBeInTheDocument();
    expect(screen.queryByText("Create an account before saving a ledger record.")).not.toBeInTheDocument();
    await addCaptureAccount(user, "Travel cash");

    expect(screen.getByLabelText("帳戶")).not.toBeDisabled();
    expect(screen.getByRole("option", { name: "Travel cash" })).toBeInTheDocument();
    expect(screen.getByLabelText("帳戶")).toHaveValue("Travel cash");
  });

  test("records a quick-added account balance as initial funds", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await user.click(screen.getByRole("button", { name: "建立別的帳戶" }));
    await user.type(screen.getByLabelText("帳戶名稱"), "Travel cash");
    expect(screen.getByRole("button", { name: "增加原本就有多少（選填） 10" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "減少原本就有多少（選填） 10" })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("原本就有多少（選填）"), "2500");
    fireEvent.change(screen.getByLabelText("餘額截至"), { target: { value: "2026-07-14" } });
    await user.click(screen.getByRole("button", { name: "新增並選用" }));

    expect(screen.getByLabelText("帳戶")).toHaveValue("Travel cash");
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]")).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "fund-addition", accountName: "Travel cash", amount: "2500" })]),
    );
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]")).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "income", accountName: "Travel cash", amount: "2500" })]),
    );
  });

  test("allows a quick-added account to start from zero", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await user.click(screen.getByRole("button", { name: "建立別的帳戶" }));
    await user.type(screen.getByLabelText("帳戶名稱"), "Empty wallet");
    await user.clear(screen.getByLabelText("原本就有多少（選填）"));
    await user.type(screen.getByLabelText("原本就有多少（選填）"), "0");

    expect(screen.queryByLabelText("餘額截至")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "新增並選用" }));

    expect(screen.getByLabelText("帳戶")).toHaveValue("Empty wallet");
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]")).toEqual([]);
  });

  test("saves attachment photos without creating a meal or ledger record", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await user.click(screen.getByRole("button", { name: /附加照片/ }));
    await user.upload(screen.getByLabelText("附件照片"), [
      new File(["evidence"], "evidence-1.jpg", { type: "image/jpeg" }),
      new File(["evidence-2"], "evidence-2.jpg", { type: "image/jpeg" }),
    ]);
    expect(screen.getByText("evidence-1.jpg")).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("mealledger.capture.upload-queue") ?? "[]")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "attachment", name: "evidence-1.jpg" }),
        expect.objectContaining({ kind: "attachment", name: "evidence-2.jpg" }),
      ]),
    );
    expect(JSON.parse(window.localStorage.getItem("mealledger.capture.meals") ?? "[]")).toEqual([]);
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]")).toEqual([]);

    // One photo goes at a time, and only after it is confirmed.
    await user.click(screen.getAllByRole("button", { name: "刪除" })[0]);
    expect(screen.getByText("evidence-1.jpg")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "確認" }));
    expect(screen.queryByText("evidence-1.jpg")).not.toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("mealledger.capture.upload-queue") ?? "[]")).toEqual([
      expect.objectContaining({ name: "evidence-2.jpg" }),
    ]);
  });

  test("offers practical quick amount adjustments", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await addCaptureAccount(user, "Daily wallet");

    const amount = screen.getByLabelText("金額");
    await user.click(screen.getByRole("button", { name: "增加金額 1000" }));
    await user.click(screen.getByRole("button", { name: "增加金額 100" }));
    await user.click(screen.getByRole("button", { name: "減少金額 10" }));

    expect(amount).toHaveValue(1090);
  });

  test("shows an inline error when quick account setup is incomplete or duplicated", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await user.click(screen.getByRole("button", { name: "建立別的帳戶" }));
    await user.click(screen.getByRole("button", { name: "新增並選用" }));

    expect(screen.getByRole("alert")).toHaveTextContent("請輸入帳戶名稱");

    await user.type(screen.getByLabelText("帳戶名稱"), "Daily wallet");
    await user.click(screen.getByRole("button", { name: "新增並選用" }));
    await user.click(screen.getByRole("button", { name: "新增帳戶" }));
    await user.type(screen.getByLabelText("帳戶名稱"), "daily wallet");
    await user.click(screen.getByRole("button", { name: "新增並選用" }));

    expect(screen.getByRole("alert")).toHaveTextContent("同名");
  });

  test("selects a seeded category or adds a local category", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await addCaptureAccount(user, "Daily wallet");

    const category = screen.getByLabelText("類別");
    await user.selectOptions(category, "AI");
    expect(category).toHaveValue("AI");

    await user.click(screen.getByRole("button", { name: "新增類別" }));
    await user.type(screen.getByLabelText("新類別名稱"), "Household");
    await user.click(screen.getByRole("button", { name: "新增並選用" }));

    expect(category).toHaveValue("Household");
  });

  test("reports invalid categories and stores explicit unresolved time ranges", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await addCaptureAccount(user, "Daily wallet");

    await user.click(screen.getByRole("button", { name: "新增類別" }));
    await user.click(screen.getByRole("button", { name: "新增並選用" }));
    expect(screen.getByRole("alert")).toHaveTextContent("請輸入類別名稱");
    await user.type(screen.getByLabelText("新類別名稱"), "日用");
    await user.click(screen.getByRole("button", { name: "新增並選用" }));
    expect(screen.getByRole("alert")).toHaveTextContent("此類別已存在");
    await user.click(screen.getByRole("button", { name: "取消" }));

    await user.selectOptions(screen.getByLabelText("類型"), "unresolved-expense");
    await user.click(screen.getByRole("radio", { name: "月" }));
    fireEvent.change(screen.getByLabelText("記錄月份"), { target: { value: "2026-07" } });
    await user.click(screen.getByRole("radio", { name: "期間" }));
    fireEvent.change(screen.getByLabelText("期間開始"), { target: { value: "2026-07-01" } });
    fireEvent.change(screen.getByLabelText("期間結束"), { target: { value: "2026-07-31" } });
    await user.type(screen.getByLabelText("金額"), "20");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));

    expect(screen.getByText("已存入明細。")).toBeInTheDocument();
  });

  test("supports inline transfer accounts and balance adjustments", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await addCaptureAccount(user, "Daily wallet");
    await user.selectOptions(screen.getByLabelText("類型"), "transfer");
    await user.click(screen.getByRole("button", { name: "新增目的地帳戶" }));
    await user.type(screen.getByLabelText("帳戶名稱"), "Japan cash");
    await user.selectOptions(screen.getByLabelText("幣別"), "JPY");
    await user.click(screen.getByRole("button", { name: "新增並選用" }));
    await user.click(screen.getByRole("radio", { name: "跨幣別" }));
    await user.type(screen.getByLabelText("來源金額"), "1000");
    await user.type(screen.getByLabelText("目的地金額"), "46000");
    await user.click(screen.getByRole("checkbox", { name: "加入轉帳手續費" }));
    await user.click(screen.getByRole("button", { name: "新增手續費帳戶" }));
    await user.type(screen.getByLabelText("帳戶名稱"), "Fee wallet");
    await user.click(screen.getByRole("button", { name: "新增並選用" }));
    await user.type(screen.getByLabelText("手續費金額"), "15");
    await user.type(screen.getByLabelText("手續費類別"), "手續費");

    await user.selectOptions(screen.getByLabelText("類型"), "adjustment");
    await user.clear(screen.getByLabelText("金額"));
    await user.type(screen.getByLabelText("金額"), "-10");
    await user.type(screen.getByLabelText("調整原因"), "Cash count");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));

    expect(screen.getByText("已存入明細。")).toBeInTheDocument();
  });

  test("keeps duplicate Settings accounts out of the local account list", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    expect(screen.queryByRole("region", { name: "帳戶管理" })).not.toBeInTheDocument();
    await addAccount(user, "daily wallet");

    expect(screen.getByLabelText("可用帳戶").querySelectorAll("li")).toHaveLength(1);
  });

  test("records a Settings account current balance as initial funds", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("tab", { name: "帳戶" }));
    await user.type(screen.getByLabelText("帳戶名稱"), "Savings");
    await user.selectOptions(screen.getByLabelText("帳戶類型"), "bank");
    await user.click(screen.getByRole("radio", { name: "輸入目前餘額" }));
    await user.type(screen.getByLabelText("目前餘額"), "2500");
    await user.click(screen.getByRole("button", { name: "新增帳戶" }));

    expect(screen.getByLabelText("可用帳戶")).toHaveTextContent("Savings");
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]")).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "fund-addition", accountName: "Savings", amount: "2500" })]),
    );
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]")).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "income", accountName: "Savings", amount: "2500" })]),
    );
  });

  test("uses native form validation to block incomplete manual records", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);

    await addCaptureAccount(user, "Daily wallet");

    const merchant = screen.getByLabelText("商家");
    const itemName = screen.getByLabelText("品項名稱");
    const amount = screen.getByLabelText("金額");
    expect(merchant).toBeValid();
    expect(itemName).toBeValid();
    expect(amount).toBeInvalid();
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));

    expect(screen.queryByText("已存入明細。")).not.toBeInTheDocument();
  });

  test("shows a fallback error when draft validation rejects submission", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await addCaptureAccount(user, "Daily wallet");

    const form = document.querySelector("form");
    if (!form) {
      throw new Error("Manual draft form was not rendered");
    }

    fireEvent.submit(form);

    expect(screen.getByRole("alert")).toHaveTextContent("還有必填的沒填");
    expect(screen.queryByText("已存入明細。")).not.toBeInTheDocument();
  });

  test("keeps official local records after a reload", async () => {
    const user = userEvent.setup();
    const view = renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await createExpenseRecord(user);

    view.unmount();
    renderWorkspace();
    await openWorkspace(user);
    await user.click(screen.getByRole("button", { name: /^明細/u }));
    expect(screen.getByLabelText("已確認的明細記錄")).toHaveTextContent("全聯");
  });

  test("keeps accounts available after a reload", async () => {
    const user = userEvent.setup();
    const view = renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Daily wallet");

    view.unmount();
    renderWorkspace("/zone");
    await openWorkspace(user);

    expect(screen.getByRole("option", { name: "Daily wallet" })).toBeInTheDocument();
  });

  test("edits and voids a local official record while retaining audit history", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await createExpenseRecord(user);
    await user.click(screen.getByRole("button", { name: "開啟明細" }));

    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.clear(screen.getByLabelText("金額"));
    await user.type(screen.getByLabelText("金額"), "500");
    await user.click(screen.getByRole("button", { name: "儲存變更" }));
    expect(screen.getByText("$500")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.click(screen.getByRole("button", { name: "作廢" }));
    expect(screen.getByText("「香蕉」已作廢。")).toBeInTheDocument();
    expect(screen.getByText("已作廢的 1 筆")).toBeInTheDocument();

    const storedRecords = JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as Array<{ recordState: string; version: number }>;
    const storedAuditEvents = JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.audit-events") ?? "[]") as Array<{ eventType: string }>;
    expect(storedRecords[0]).toMatchObject({ recordState: "voided", version: 3 });
    expect(storedAuditEvents.map((event) => event.eventType)).toEqual(["record-created", "record-updated", "record-voided"]);

    await user.click(within(screen.getByText("「香蕉」已作廢。").closest("output") as HTMLElement).getByRole("button", { name: "復原" }));
    expect(screen.queryByText(/已作廢/u)).not.toBeInTheDocument();
    expect(screen.getByText("支出 $500", { selector: ".ledger-section-heading span" })).toBeInTheDocument();
  });

  test("hard-delete mode removes the record and its audit history entirely", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await createExpenseRecord(user);

    // Switch the delete behavior to 真正刪除 in 相關設定.
    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("tab", { name: "相關設定" }));
    await user.click(screen.getByRole("radio", { name: "真正刪除" }));
    expect(window.localStorage.getItem("mealledger.settings.delete-action")).toBe("hard-delete");

    await user.click(screen.getByRole("button", { name: "明細" }));
    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.click(screen.getByRole("button", { name: "刪除" }));
    await user.click(screen.getByRole("button", { name: "確認" }));
    expect(screen.queryByText(/\$\d+/)).not.toBeInTheDocument();

    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]")).toEqual([]);
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.audit-events") ?? "[]")).toEqual([]);

    // Hard-deleted records must not leave pending/failed cloud-sync entries behind.
    const queue = JSON.parse(window.localStorage.getItem("mealledger.cloud-sync.queue") ?? "[]") as Array<{ target: string }>;
    expect(queue.some((item) => item.target === "record")).toBe(false);
  });

  test("theme control persists the choice and applies it to the document", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("tab", { name: "相關設定" }));
    await user.click(screen.getByRole("radio", { name: "淺色" }));

    expect(window.localStorage.getItem("mealledger.settings.theme")).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");

    await user.click(screen.getByRole("radio", { name: "深色" }));
    expect(window.localStorage.getItem("mealledger.settings.theme")).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  test("manages custom categories from the 類別 section", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("tab", { name: "類別" }));

    // Categories without records must not render a bare count glyph.
    expect(screen.queryByText(/筆/u)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "新增類別" }));
    await user.type(screen.getByLabelText("新類別"), "寵物");
    await user.click(screen.getByRole("button", { name: "新增此類別" }));
    expect(screen.getByText("寵物")).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.custom-categories") ?? "[]")).toContain("寵物");

    await user.click(screen.getByRole("button", { name: "刪除" }));
    expect(screen.queryByText("寵物")).not.toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.custom-categories") ?? "[]")).not.toContain("寵物");
  });

  test("renaming a category takes its records along", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("mealledger.manual-ledger.custom-categories", JSON.stringify(["寵物"]));
    renderWorkspace("/ledger");
    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    await goToCapture(user);
    await user.selectOptions(screen.getByLabelText("類別"), "寵物");
    await user.type(screen.getByLabelText("商家"), "獸醫");
    await user.type(screen.getByLabelText("品項名稱"), "疫苗");
    await user.type(screen.getByLabelText("金額"), "800");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));

    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("tab", { name: "類別" }));
    await user.click(screen.getByRole("button", { name: "改名" }));
    await user.clear(screen.getByLabelText("改名 寵物"));
    await user.type(screen.getByLabelText("改名 寵物"), "毛孩");
    await user.click(screen.getByRole("button", { name: "儲存" }));

    // The old name is gone instead of lingering as a second category.
    expect(screen.getByText("毛孩")).toBeInTheDocument();
    expect(screen.queryByText("寵物")).not.toBeInTheDocument();
    const [record] = JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as LocalLedgerRecord[];
    expect(record.category).toBe("毛孩");
  });

  test("negative-balance policy rejects a write that pushes an account below zero", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    // Account with a 2500 starting balance.
    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("tab", { name: "帳戶" }));
    await user.type(screen.getByLabelText("帳戶名稱"), "Daily wallet");
    await user.click(screen.getByRole("radio", { name: "輸入目前餘額" }));
    await user.type(screen.getByLabelText("目前餘額"), "2500");
    await user.click(screen.getByRole("button", { name: "新增帳戶" }));

    // Enable the policy in 相關設定.
    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("tab", { name: "相關設定" }));
    await user.click(screen.getByRole("radio", { name: "不要存入" }));
    expect(window.localStorage.getItem("mealledger.settings.negative-balance-policy")).toBe("reject");

    // An expense over the balance is rejected with a readable reason.
    await goToCapture(user);
    await user.selectOptions(screen.getByLabelText("帳戶"), "Daily wallet");
    await user.selectOptions(screen.getByLabelText("類別"), "日用");
    await user.clear(screen.getByLabelText("商家"));
    await user.type(screen.getByLabelText("商家"), "全聯");
    await user.clear(screen.getByLabelText("品項名稱"));
    await user.type(screen.getByLabelText("品項名稱"), "香蕉");
    await user.clear(screen.getByLabelText("金額"));
    await user.type(screen.getByLabelText("金額"), "3000");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));

    expect(screen.getByText(/「Daily wallet」的錢不夠/u)).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]")).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ kind: "expense" })]),
    );

    // Disabling the policy allows the same expense.
    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("tab", { name: "相關設定" }));
    await user.click(screen.getByRole("radio", { name: "照樣存入" }));
    await goToCapture(user);
    await user.selectOptions(screen.getByLabelText("帳戶"), "Daily wallet");
    await user.selectOptions(screen.getByLabelText("類別"), "日用");
    await user.clear(screen.getByLabelText("商家"));
    await user.type(screen.getByLabelText("商家"), "全聯");
    await user.clear(screen.getByLabelText("品項名稱"));
    await user.type(screen.getByLabelText("品項名稱"), "香蕉");
    await user.clear(screen.getByLabelText("金額"));
    await user.type(screen.getByLabelText("金額"), "3000");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));

    expect(screen.getByText("已存入明細。")).toBeInTheDocument();
  });

  test("links a friend payback to an existing expense", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await createExpenseRecord(user);
    await user.selectOptions(screen.getByLabelText("類型"), "refund");
    await user.selectOptions(screen.getByLabelText("類別"), "日用");
    await user.selectOptions(screen.getByLabelText("退款類型"), "payback");
    await user.click(screen.getByRole("checkbox", { name: /香蕉/u }));
    await user.clear(screen.getByLabelText("商家或來源"));
    await user.type(screen.getByLabelText("商家或來源"), "朋友");
    await user.clear(screen.getByLabelText("金額"));
    await user.type(screen.getByLabelText("金額"), "100");
    await user.type(screen.getByLabelText("退款原因"), "朋友還款");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));

    expect(screen.getByText("已存入明細。")).toBeInTheDocument();
    const storedRecords = JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as Array<{ kind: string; refundSubtype: string; refundLinkedRecordId: string }>;
    expect(storedRecords).toHaveLength(2);
    expect(storedRecords[1]).toMatchObject({ kind: "refund", refundSubtype: "payback", refundLinkedRecordId: "record-local-2" });
  });

  test("starts a refund from the expense, filled in with what is left of it", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await createExpenseRecord(user);
    const refundFromLedger = async () => {
      await user.click(screen.getByRole("button", { name: "明細" }));
      await user.click(screen.getByRole("button", { name: "編輯", description: "香蕉" }));
      await user.click(screen.getByRole("button", { name: "記退款或還錢" }));
    };

    await refundFromLedger();
    expect(screen.getByLabelText("金額")).toHaveValue(417);
    expect(screen.getByLabelText("商家或來源")).toHaveValue("全聯");
    expect(screen.getByRole("checkbox", { name: /香蕉/u })).toBeChecked();
    await user.clear(screen.getByLabelText("金額"));
    await user.type(screen.getByLabelText("金額"), "100");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));
    expect(screen.getByText("已存入明細。")).toBeInTheDocument();
    expect(storedRecords()[1]).toMatchObject({ kind: "refund", amount: "100", category: "日用", refundReason: "店家退款", refundLinkedRecordId: "record-local-2" });

    await refundFromLedger();
    expect(screen.getByLabelText("金額")).toHaveValue(317);
    await user.selectOptions(screen.getByLabelText("退款類型"), "payback");
    expect(screen.getByLabelText("商家或來源")).toHaveValue("");
  });

  test("blocks an excess payback until the excess is classified", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await createExpenseRecord(user);
    await user.selectOptions(screen.getByLabelText("類型"), "refund");
    await user.selectOptions(screen.getByLabelText("類別"), "日用");
    await user.selectOptions(screen.getByLabelText("退款類型"), "payback");
    await user.click(screen.getByRole("checkbox", { name: /香蕉/u }));
    await user.clear(screen.getByLabelText("商家或來源"));
    await user.type(screen.getByLabelText("商家或來源"), "朋友");
    await user.clear(screen.getByLabelText("金額"));
    await user.type(screen.getByLabelText("金額"), "500");
    await user.type(screen.getByLabelText("退款原因"), "朋友還款");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));

    expect(screen.getByRole("alert")).toHaveTextContent("請先選多出來的部分怎麼算");
    await user.selectOptions(screen.getByRole("combobox", { name: "多出來的怎麼算" }), "income");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));
    expect(screen.getByText("已存入明細。")).toBeInTheDocument();
  });

  test("requires an exchange-difference classification for a cross-currency payback", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await addAccount(user, "Japan cash", "JPY");
    await addAccount(user, "Taiwan wallet", "TWD");
    await goToCapture(user);

    await user.selectOptions(screen.getByLabelText("帳戶"), "Japan cash");
    await user.selectOptions(screen.getByLabelText("類別"), "日用");
    await user.clear(screen.getByLabelText("商家"));
    await user.type(screen.getByLabelText("商家"), "Tokyo store");
    await user.clear(screen.getByLabelText("品項名稱"));
    await user.type(screen.getByLabelText("品項名稱"), "Travel item");
    await user.clear(screen.getByLabelText("金額"));
    await user.type(screen.getByLabelText("金額"), "1000");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));

    await user.selectOptions(screen.getByLabelText("帳戶"), "Taiwan wallet");
    await user.selectOptions(screen.getByLabelText("類型"), "refund");
    await user.selectOptions(screen.getByLabelText("類別"), "日用");
    await user.selectOptions(screen.getByLabelText("退款類型"), "payback");
    await user.click(screen.getByRole("checkbox", { name: /Travel item/u }));
    await user.clear(screen.getByLabelText("商家或來源"));
    await user.type(screen.getByLabelText("商家或來源"), "朋友");
    await user.clear(screen.getByLabelText("金額"));
    await user.type(screen.getByLabelText("金額"), "30");
    await user.type(screen.getByLabelText("退款原因"), "跨幣別還款");

    const differenceHandling = screen.getByRole("combobox", { name: "匯差怎麼算" });
    expect(differenceHandling).toBeInTheDocument();
    await user.selectOptions(differenceHandling, "exchange_difference");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));

    expect(screen.getByText("已存入明細。")).toBeInTheDocument();
    const storedRecords = JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as Array<{ refundExcessHandling?: string }>;
    expect(storedRecords[1]).toMatchObject({ refundExcessHandling: "exchange_difference" });
  });

  test("one tap on an earlier entry fills what is still empty", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await createExpenseRecord(user);

    await user.type(screen.getByLabelText("金額"), "60");
    await user.type(screen.getByLabelText("商家"), "全");
    await user.click(within(screen.getByRole("region", { name: "以前記過的" })).getByRole("button", { name: "香蕉 · 全聯 · 日用" }));
    expect(screen.getByLabelText("商家")).toHaveValue("全聯");
    expect(screen.getByLabelText("品項名稱")).toHaveValue("香蕉");
    expect(screen.getByLabelText("類別")).toHaveValue("日用");
    expect(screen.getByLabelText("金額")).toHaveValue(60);
    expect(screen.queryByRole("region", { name: "以前記過的" })).not.toBeInTheDocument();
  });

  test("does not place official records in the draft review queue", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await createExpenseRecord(user);
    await user.click(screen.getByRole("button", { name: "開啟明細" }));

    expect(screen.queryByLabelText("草稿")).not.toBeInTheDocument();
    expect(screen.getByLabelText("已確認的明細記錄")).toHaveTextContent("全聯");
    expect(screen.queryByText("沒有草稿")).not.toBeInTheDocument();
  });

  test("offers separate capture intents and keeps manual entry selected by default", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);

    expect(screen.getByRole("button", { name: /自己填/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /掃描發票/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /掃描收據/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /記錄餐點/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /附加照片/ })).toBeEnabled();
  });

  test("offers every spec-one draft kind", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await addCaptureAccount(user, "Daily wallet");

    const type = screen.getByLabelText("類型") as HTMLSelectElement;
    expect([...type.options].map((option) => option.value)).toEqual([
      "expense",
      "income",
      "transfer",
      "refund",
      "fund-addition",
      "adjustment",
      "unresolved-expense",
    ]);

    for (const kind of ["expense", "income", "transfer", "refund", "fund-addition", "adjustment", "unresolved-expense"]) {
      await user.selectOptions(type, kind);
      expect(type.value).toBe(kind);
    }
  });

  test("switches to the required field language for each manual record kind", async () => {
    const user = userEvent.setup();
    renderWorkspace();

    await openWorkspace(user);
    await goToCapture(user);
    await addCaptureAccount(user, "Daily wallet");
    const type = screen.getByLabelText("類型");

    await user.selectOptions(type, "income");
    expect(screen.getByLabelText("來源")).toBeInTheDocument();
    expect(screen.queryByLabelText("商家")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("品項名稱")).not.toBeInTheDocument();

    await user.selectOptions(type, "refund");
    expect(screen.getByLabelText("商家或來源")).toBeInTheDocument();
    expect(screen.getByLabelText("退款原因")).toBeInTheDocument();

    await user.selectOptions(type, "fund-addition");
    expect(screen.getByLabelText("來源")).toBeInTheDocument();
    expect(screen.queryByLabelText("類別")).not.toBeInTheDocument();

    await user.selectOptions(type, "adjustment");
    expect(screen.getByLabelText("調整原因")).toBeInTheDocument();
    expect(screen.queryByLabelText("商家")).not.toBeInTheDocument();

    await user.selectOptions(type, "unresolved-expense");
    expect(screen.getByRole("group", { name: "時間精確度" })).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "月" }));
    expect(screen.getByLabelText("記錄月份")).toBeInTheDocument();
  });

  test("applies an AI suggestion to the manual ledger form for completion", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({
      ok: true,
      data: { items: [{ kind: "expense", date: "7/25", itemName: "牛肉麵", amount: 480 }] },
    });
    const user = userEvent.setup();

    renderWorkspace();
    await openWorkspace(user);
    await addAccount(user, "Daily wallet");
    await goToCapture(user);
    await user.click(screen.getByRole("button", { name: "AI 補帳" }));

    await user.type(screen.getByLabelText("記帳內容"), "7/25 牛肉麵 480");
    await user.click(screen.getByRole("button", { name: "整理成記錄" }));

    await user.click(await screen.findByRole("button", { name: "編輯 牛肉麵" }));
    await user.click(screen.getByRole("button", { name: "用完整表單填" }));

    // Nobody named an account, so the form opens on the one the user has.
    expect(screen.getByLabelText("帳戶")).toHaveValue("Daily wallet");
    expect(screen.getByLabelText("金額")).toHaveValue(480);
    expect(screen.getByLabelText("品項名稱")).toHaveValue("牛肉麵");

    await user.selectOptions(screen.getByLabelText("類別"), "日用");
    await user.type(screen.getByLabelText("商家"), "全聯");
    await user.click(screen.getByRole("button", { name: "儲存記錄" }));

    const stored = JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as Array<{ amount: string; accountName: string; itemName: string }>;
    expect(stored).toHaveLength(1);
    expect(stored[0].amount).toBe("480");
    expect(stored[0].accountName).toBe("Daily wallet");
    expect(stored[0].itemName).toBe("牛肉麵");
  });
});

describe("ledger days and filters", () => {
  beforeEach(() => {
    photoStore.clear();
    let nextId = 0;
    vi.stubGlobal("scrollTo", vi.fn());
    vi.stubGlobal("crypto", {
      randomUUID: vi.fn(() => `local-${++nextId}`),
    });
    window.localStorage.clear();
    window.history.pushState(null, "", "/");
  });

  function seedRecord(overrides: Partial<LocalLedgerRecord> = {}): LocalLedgerRecord {
    return {
      id: `rec-${Math.random().toString(36).slice(2)}`,
      idempotencyKey: `key-${Math.random().toString(36).slice(2)}`,
      userId: "local-user",
      kind: "expense",
      status: "local-only",
      recordState: "active",
      version: 1,
      localDate: "2026-08-17",
      accountId: "acc-wallet",
      accountName: "錢包",
      amount: "100",
      currency: "TWD",
      category: "日用",
      counterparty: "全聯",
      counterpartyMissing: false,
      itemName: "香蕉",
      itemNameMissing: false,
      transferAccountId: "",
      transferAccountName: "",
      transferMode: "same-currency",
      destinationAmount: "",
      destinationCurrency: "JPY",
      feeAccountId: "",
      feeAccountName: "",
      feeAmount: "",
      feeCurrency: "TWD",
      feeCategory: "",
      refundReason: "",
      refundSubtype: "refund",
      refundLinkedRecordId: "",
      refundExcessHandling: "unclassified",
      recurrenceChoice: "current-cycle-only",
      recurrenceAmountMode: "fixed",
      recurrenceStatus: "inactive",
      reason: "",
      timePrecision: "day",
      periodStart: "",
      periodEnd: "",
      note: "",
      createdAt: "2026-08-17T04:00:00.000Z",
      updatedAt: "2026-08-17T04:00:00.000Z",
      ...overrides,
    };
  }

  const mixedLedger = (): LocalLedgerRecord[] => [
    seedRecord({ id: "r1", kind: "expense", localDate: "2026-08-17", amount: "80", counterparty: "7-11", itemName: "咖啡" }),
    seedRecord({ id: "r2", kind: "expense", localDate: "2026-08-10", amount: "417", counterparty: "全聯", itemName: "香蕉" }),
    seedRecord({ id: "r3", kind: "income", accountName: "銀行", amount: "5000", category: "薪資", counterparty: "公司", itemName: "" }),
    seedRecord({ id: "r4", kind: "transfer", accountName: "錢包", transferAccountName: "銀行", amount: "1000", category: "", counterparty: "", itemName: "" }),
  ];

  async function seedLedger(user: ReturnType<typeof userEvent.setup>, records: LocalLedgerRecord[]) {
    window.localStorage.setItem("mealledger.manual-ledger.records", JSON.stringify(records));
    renderWorkspace("/ledger");
    await openWorkspace(user);
  }

  // The days on the page, top to bottom, as "heading: titles of its rows".
  function days(): string[] {
    return [...document.querySelectorAll(".ledger-day-section")].map((section) => {
      const titles = [...section.querySelectorAll(".record-item")].map((item) => item.textContent);
      return `${section.querySelector("h3")?.textContent ?? "-"}: ${titles.join(", ")}`;
    });
  }

  function amounts(): string[] {
    return [...document.querySelectorAll(".record-amount")].map((element) => element.textContent ?? "");
  }

  // Totals glue the currency code to its number with a non-breaking space;
  // these tests are about the number, not about wrap control.
  function summaryOf(heading: string): string {
    const element = screen.getByRole("heading", { name: heading }).parentElement?.querySelector("span");
    return (element?.textContent ?? "").replace(/\u00A0/g, " ");
  }

  test("lists records day by day, newest first, with what each day came to", async () => {
    const user = userEvent.setup();
    await seedLedger(user, mixedLedger().map((record) => ({ ...record, localDate: record.localDate.replace("2026", "2025") })));

    expect(days()).toEqual(["2025/8/17（日）: 咖啡, 公司, 轉帳", "2025/8/10（日）: 香蕉"]);
    expect(screen.getByText("7-11")).toBeInTheDocument();
    // Income shows a plus sign; a transfer is neither spending nor income.
    expect(amounts()).toContain("+$5,000");
    expect(summaryOf("2025/8/17（日）")).toBe("支出 $80　收入 $5,000");
  });

  test("totals each month once the ledger spans more than one", async () => {
    const user = userEvent.setup();
    await seedLedger(user, [
      seedRecord({ id: "aug", localDate: "2025-08-17", amount: "80" }),
      seedRecord({ id: "aug-refund", kind: "refund", localDate: "2025-08-18", amount: "30" }),
      seedRecord({ id: "aug-void", localDate: "2025-08-18", amount: "999", recordState: "voided" }),
      seedRecord({ id: "jul", localDate: "2025-07-02", amount: "20" }),
    ]);

    expect(summaryOf("2025 年 8 月")).toBe("支出 $50");
    expect(summaryOf("2025 年 7 月")).toBe("支出 $20");
  });

  test("corrects a balance from the money that is really there, and takes it back", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("mealledger.manual-ledger.accounts", JSON.stringify([{ id: "acc-wallet", name: "錢包", currency: "TWD" }, { id: "acc-bank", name: "銀行", currency: "TWD" }]));
    await seedLedger(user, [seedRecord({ id: "fund", kind: "fund-addition", amount: "1000", counterparty: "Initial funds", category: "" }), seedRecord({ id: "r1", amount: "100" })]);
    const stored = () => JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as Array<Record<string, unknown>>;
    const check = async (actual: string) => {
      await user.click(screen.getByRole("button", { name: "概覽" }));
      await user.click(screen.getByRole("button", { name: "核對「錢包」的餘額" }));
      await user.type(screen.getByLabelText("實際上有多少？"), actual);
    };

    await check("900");
    expect(screen.getByText("一樣，不用改。")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "關閉" }));

    await check("780");
    expect(screen.getByText("實際少了 $120。")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "記成忘了記的支出" }));
    expect(stored()[2]).toMatchObject({ kind: "unresolved-expense", amount: "120", accountName: "錢包" });
    await user.click(screen.getByRole("button", { name: "復原" }));
    expect(stored()[2]).toMatchObject({ recordState: "voided" });

    await check("950");
    await user.click(screen.getByRole("button", { name: "只把餘額改對" }));
    expect(stored()[3]).toMatchObject({ kind: "adjustment", amount: "50", reason: "核對餘額" });
  });

  test("keeps today's balance when an older statement comes in, and puts it back on undo", async () => {
    const line = (top: number, ...cells: Array<[string, number]>) => ({ page: 1, top, height: 10, cells: cells.map(([text, left]) => ({ text, left, right: left + text.length * 8 })) });
    vi.mocked(openStatement).mockResolvedValue({ kind: "lines", lines: [
      line(20, ["郵局 對帳單 115年6月", 40]),
      line(50, ["日期", 40], ["摘要", 120], ["支出", 260], ["餘額", 420], ["備註", 500]),
      line(70, ["115/06/03", 40], ["金融卡消費", 120], ["350", 252], ["650", 412], ["全聯", 500]),
    ] });
    const user = userEvent.setup();
    window.localStorage.setItem("mealledger.settings.negative-balance-policy", "reject");
    window.localStorage.setItem("mealledger.manual-ledger.accounts", JSON.stringify([{ id: "acc-post", name: "郵局", currency: "TWD" }]));
    await seedLedger(user, [seedRecord({ id: "fund", kind: "fund-addition", amount: "400", counterparty: "Initial funds", category: "", accountId: "acc-post", accountName: "郵局", localDate: "2026-07-01" })]);
    const stored = () => (JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as Array<Record<string, string>>).map(({ kind, amount, localDate }) => [kind, amount, localDate]);

    await user.click(screen.getByRole("button", { name: "新增" }));
    await user.click(screen.getByRole("button", { name: "匯入銀行帳單" }));
    fireEvent.change(screen.getByLabelText("選擇銀行帳單 PDF"), { target: { files: [new File(["%PDF-"], "june.pdf")] } });
    await user.click(await screen.findByRole("button", { name: "存入 1 筆 · 支出 $350" }));
    await user.click(screen.getByRole("button", { name: "改開始的日子，餘額不多扣" }));
    expect(stored()).toEqual([["fund-addition", "750", "2026-06-03"], ["expense", "350", "2026-06-03"]]);
    expect(screen.queryByRole("button", { name: "改開始的日子，餘額不多扣" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "復原" }));
    expect(stored()).toEqual([["fund-addition", "400", "2026-07-01"]]);
  });

  test("keeps today's balance when a file brings older entries, and puts the start back on undo", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("mealledger.manual-ledger.accounts", JSON.stringify([{ id: "acc-wallet", name: "錢包", currency: "TWD" }]));
    await seedLedger(user, [seedRecord({ id: "fund", kind: "fund-addition", amount: "1000", counterparty: "Initial funds", category: "", localDate: "2026-07-01" })]);
    const storedRecords = () => JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as Array<Record<string, unknown>>;
    const start = () => storedRecords().filter(({ id }) => id === "fund").map(({ amount, localDate }) => [amount, localDate]);

    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("tab", { name: "資料" }));
    const lines = ["日期,帳戶,名稱,種類,金額", "2026-06-10,錢包,香蕉,日用,40", "2026-07-02,錢包,咖啡,飲料,60"];
    await user.upload(screen.getByLabelText("要匯入的 CSV 或 Excel 檔案"), new File([`${lines.join("\n")}\n`], "ledger.csv", { type: "text/csv" }));
    await user.click(await screen.findByRole("button", { name: "匯入 2 筆" }));
    expect(start()).toEqual([["1000", "2026-07-01"]]);
    await user.click(screen.getByRole("button", { name: "改開始的日子，餘額不多扣" }));
    expect(start()).toEqual([["1040", "2026-06-10"]]);
    await user.click(screen.getByRole("button", { name: "復原" }));
    expect(start()).toEqual([["1000", "2026-07-01"]]);
    expect(storedRecords()).toHaveLength(1);
  });

  test("money a friend pays back lowers what that lunch cost, and can be kept as income instead", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({ ok: false, message: "offline" });
    const user = userEvent.setup();
    const today = testLocalDate();
    window.localStorage.setItem("mealledger.manual-ledger.accounts", JSON.stringify([{ id: "acc-wallet", name: "錢包", currency: "TWD" }]));
    await seedLedger(user, [seedRecord({ id: "lunch", amount: "360", counterparty: "阿明", itemName: "牛肉麵", note: "他之後要還我 180", localDate: today }), seedRecord({ id: "other", amount: "500", counterparty: "阿明", itemName: "火鍋", localDate: today })]);
    const say = async () => {
      await user.click(screen.getByRole("button", { name: "新增" }));
      await user.type(screen.getByLabelText("記帳內容"), "阿明還我180");
      await user.click(screen.getByRole("button", { name: "整理成記錄" }));
      return screen.findByRole("checkbox", { name: /當成「牛肉麵」/u });
    };
    const last = () => (JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as Array<Record<string, unknown>>).slice(2);

    expect(await say()).toBeChecked();
    expect(screen.getByText("退款")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "存入" }));
    expect(last()).toEqual([expect.objectContaining({ kind: "refund", amount: "180", refundLinkedRecordIds: ["lunch"], refundSubtype: "payback" })]);
    await user.click(screen.getByRole("button", { name: "復原" }));
    await user.click(screen.getByRole("checkbox", { name: /當成「牛肉麵」/u }));
    await user.click(screen.getByRole("button", { name: "存入" }));
    expect(last()[last().length - 1]).toMatchObject({ kind: "income", amount: "180" });
  });

  test("offers the starting money for an account that never had any", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("mealledger.manual-ledger.accounts", JSON.stringify([{ id: "acc-wallet", name: "錢包", currency: "TWD" }]));
    await seedLedger(user, [seedRecord({ id: "r1", amount: "100" })]);
    await user.click(screen.getByRole("button", { name: "概覽" }));
    expect(document.querySelector(".account-overview-metrics")).toHaveTextContent("餘額還沒填");
    await user.click(screen.getByRole("button", { name: "填「錢包」現在有多少" }));
    await user.type(screen.getByLabelText("現在有多少？"), "500");
    expect(screen.queryByRole("button", { name: "只把餘額改對" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "存好" }));
    expect(screen.getByText("「錢包」的餘額已經改對了。")).toBeInTheDocument();
    expect(document.querySelector(".account-overview-metrics")?.textContent?.replace(/\u00A0/g, " ")).toContain("餘額$500原本就有$600");
  });

  test("shows a card below zero as what is left to pay, and checks it that way", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("mealledger.manual-ledger.accounts", JSON.stringify([{ id: "acc-wallet", name: "玉山信用卡", currency: "TWD" }]));
    await seedLedger(user, [seedRecord({ id: "r1", amount: "100", accountName: "玉山信用卡" })]);
    await user.click(screen.getByRole("button", { name: "概覽" }));
    expect(document.querySelector(".account-overview-metrics")?.textContent?.replace(/\u00A0/g, " ")).toContain("餘額未繳 $100");
    await user.click(screen.getByRole("button", { name: "核對「玉山信用卡」的餘額" }));
    await user.type(screen.getByLabelText("實際上還有多少沒繳？"), "130");
    expect(screen.getByText("實際多了 $30 要繳。")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "記成忘了記的支出" }));
    expect(document.querySelector(".account-overview-metrics")?.textContent?.replace(/\u00A0/g, " ")).toContain("餘額未繳 $130");
  });

  test("turns a card bill written down as spending into a transfer, and back", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("mealledger.manual-ledger.accounts", JSON.stringify([{ id: "acc-wallet", name: "臺灣銀行", currency: "TWD" }, { id: "acc-card", name: "台新信用卡", currency: "TWD" }]));
    await seedLedger(user, [seedRecord({ id: "r1", itemName: "卡費", amount: "8800", accountName: "臺灣銀行" })]);
    const read = () => (JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as Array<Record<string, string>>).filter((record) => record.recordState === "active");
    await user.click(screen.getByRole("button", { name: /^編輯/u }));
    await user.click(screen.getByRole("button", { name: "其實是轉到自己的帳戶" }));
    expect(screen.getByLabelText("轉到哪個帳戶")).toHaveDisplayValue("台新信用卡");
    await user.click(screen.getByRole("button", { name: "改成轉帳" }));

    expect(screen.getByText("「卡費」改成從臺灣銀行轉到台新信用卡，不算花費或收入。")).toBeInTheDocument();
    expect(read()).toEqual([expect.objectContaining({ kind: "transfer", amount: "8800", accountName: "臺灣銀行", transferAccountName: "台新信用卡" })]);
    await user.click(within(screen.getByText(/不算花費或收入/u).closest("output") as HTMLElement).getByRole("button", { name: "復原" }));
    expect(read()).toEqual([expect.objectContaining({ id: "r1", kind: "expense", amount: "8800" })]);
  });

  test("taking a transfer back leaves one repeat, not one on the month before as well", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("mealledger.manual-ledger.accounts", JSON.stringify([{ id: "acc-wallet", name: "臺灣銀行", currency: "TWD" }, { id: "acc-card", name: "台新信用卡", currency: "TWD" }]));
    const repeat = { itemName: "卡費", counterparty: "", counterpartyMissing: true, accountName: "臺灣銀行", recurrenceChoice: "auto-record-next-cycle", repeatDay: 5 } as const;
    await seedLedger(user, [
      seedRecord({ ...repeat, id: "r1", localDate: "2099-07-05", recurrenceStatus: "inactive" }),
      seedRecord({ ...repeat, id: "r2", localDate: "2099-08-05", recurrenceStatus: "active", repeatOf: "r1", repeatNext: "2099-09-05" }),
    ]);
    await user.click(screen.getAllByRole("button", { name: /^編輯/u })[0]);
    await user.click(screen.getByRole("button", { name: "其實是轉到自己的帳戶" }));
    await user.click(screen.getByRole("button", { name: "改成轉帳" }));
    await user.click(within(screen.getByText(/不算花費或收入/u).closest("output") as HTMLElement).getByRole("button", { name: "復原" }));
    const stored = JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as LocalLedgerRecord[];
    expect(stored.filter((record) => record.recordState === "active" && record.recurrenceStatus === "active").map(({ id }) => id)).toEqual(["r2"]);
  });

  test("does not save an amount that no balance could count", async () => {
    const user = userEvent.setup();
    await seedLedger(user, [seedRecord({ id: "r1", amount: "120" })]);
    await user.click(screen.getByRole("button", { name: /^編輯/u }));
    const amount = screen.getByRole("spinbutton", { name: "金額" });
    await user.clear(amount);
    await user.type(amount, "120.5");
    await user.click(screen.getByRole("button", { name: "儲存變更" }));
    expect(screen.getByText("$ 的金額要大於 0，小數最多 0 位，這樣才算得進餘額。")).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]")).toMatchObject([{ amount: "120" }]);
  });

  test("takes over what another window saved, instead of writing its older list over it", async () => {
    const user = userEvent.setup();
    const key = "mealledger.manual-ledger.records";
    await seedLedger(user, [seedRecord({ id: "r1", itemName: "香蕉" })]);
    window.localStorage.setItem(key, JSON.stringify([seedRecord({ id: "r1", itemName: "香蕉" }), seedRecord({ id: "r2", itemName: "別的分頁記的" })]));
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key })); });
    expect(await screen.findByText("別的分頁記的")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: /^編輯/u })[0]);
    await user.type(screen.getByRole("textbox", { name: "備註" }), "好吃");
    await user.click(screen.getByRole("button", { name: "儲存變更" }));
    const stored = JSON.parse(window.localStorage.getItem(key) ?? "[]") as LocalLedgerRecord[];
    expect(stored.map(({ id }) => id)).toEqual(["r1", "r2"]);
    expect(stored.filter(({ note }) => note === "好吃")).toHaveLength(1);
  });

  test("answers what an account holds, when something was last paid, and sets a budget", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("mealledger.manual-ledger.accounts", JSON.stringify([{ id: "acc-wallet", name: "台新信用卡", currency: "TWD" }]));
    await seedLedger(user, [seedRecord({ id: "r1", itemName: "加油", amount: "1200", accountName: "台新信用卡" })]);
    await user.click(screen.getByRole("button", { name: "新增" }));
    const say = async (sentence: string) => user.type(screen.getByLabelText("記帳內容"), `${sentence}{Enter}`);
    await say("台新卡要繳多少");
    expect(await screen.findByText(/「台新信用卡」的餘額：未繳/u)).toHaveTextContent("$1,200");
    await say("上次加油什麼時候");
    expect(await screen.findByText(/最近一次記到「加油」是/u)).toHaveTextContent("$1,200");
    await say("每月預算設成兩萬");
    expect(window.localStorage.getItem("mealledger.settings.monthly-budget")).toBeNull();
    await user.click(await screen.findByRole("button", { name: /^設成/u }));
    expect(JSON.parse(window.localStorage.getItem("mealledger.settings.monthly-budget") ?? "null")).toMatchObject({ amount: "20000" });
  });

  test("fills the editor afresh when another entry is opened behind it", async () => {
    const user = userEvent.setup();
    await seedLedger(user, [seedRecord({ id: "r1", itemName: "香蕉", note: "很甜" }), seedRecord({ id: "r2", itemName: "蘋果", note: "" })]);
    const rows = screen.getAllByRole("button", { name: /^編輯/u });
    await user.click(rows[0]);
    const before = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "備註" }).value;
    // The keyboard still reaches the list.
    fireEvent.click(rows[1]);
    expect(screen.getByRole("textbox", { name: "備註" })).toHaveValue(before === "很甜" ? "" : "很甜");
  });

  test("starts the form with cash in one tap", async () => {
    const user = userEvent.setup();
    renderWorkspace("/zone");
    await user.click(screen.getByRole("button", { name: "用「現金」開始" }));
    expect(screen.getByLabelText("帳戶")).toHaveValue("現金");
  });

  test("records the same entry again today from the ledger, and takes it back", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({ ok: false, message: "offline" });
    const user = userEvent.setup();
    renderWorkspace("/capture");
    await user.type(screen.getByLabelText("記帳內容"), "昨天全聯買牛奶 89{Enter}");
    await user.click(await screen.findByRole("button", { name: "存入" }));
    await user.click(await screen.findByRole("button", { name: "看明細" }));
    await user.click(screen.getByRole("button", { name: /^編輯/u }));
    await user.click(screen.getByRole("button", { name: "今天再記一筆一樣的" }));

    const read = () => (JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as Array<Record<string, string>>).filter((record) => record.recordState === "active");
    expect(screen.getByText("今天又記了一筆「牛奶」。")).toBeInTheDocument();
    expect(read().map(({ itemName, counterparty, amount }) => [itemName, counterparty, amount])).toEqual([["牛奶", "全聯", "89"], ["牛奶", "全聯", "89"]]);
    expect(new Set(read().map(({ localDate }) => localDate)).size).toBe(2);
    await user.click(screen.getByRole("button", { name: "復原" }));
    expect(read()).toHaveLength(1);
  });

  test("says after saving what is left of the monthly budget", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("mealledger.settings.monthly-budget", JSON.stringify({ amount: "300", currency: "TWD" }));
    renderWorkspace("/capture");
    await user.type(screen.getByLabelText("記帳內容"), "午餐牛肉麵 180{Enter}");
    await user.click(await screen.findByRole("button", { name: "存入" }));
    expect(await screen.findByText("這個月預算還剩 $120")).toBeInTheDocument();
    await user.type(screen.getByLabelText("記帳內容"), "晚餐拉麵 200{Enter}");
    await user.click(await screen.findByRole("button", { name: "存入" }));
    expect(await screen.findByText("這個月已經超過預算 $80")).toBeInTheDocument();
  });

  test("goes from the empty overview straight to importing a statement", async () => {
    const user = userEvent.setup();
    renderWorkspace("/");
    await user.click(screen.getByRole("button", { name: "有銀行帳單？直接匯入" }));
    expect(screen.getByLabelText("選擇銀行帳單 PDF")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "回到用說的" }));
    expect(screen.getByLabelText("記帳內容")).toBeInTheDocument();
  });

  test("opens an account from the overview with the transfers that came into it", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("mealledger.manual-ledger.accounts", JSON.stringify([{ id: "acc-wallet", name: "錢包", currency: "TWD" }, { id: "acc-bank", name: "銀行", currency: "TWD" }]));
    await seedLedger(user, mixedLedger());
    await user.click(screen.getByRole("button", { name: "概覽" }));
    await user.click(screen.getByRole("button", { name: "銀行" }));
    expect([...document.querySelectorAll(".record-item")].map((item) => item.textContent)).toEqual(["公司", "轉帳"]);
  });

  test("goes from last month's figure on the overview to the entries behind it", async () => {
    const user = userEvent.setup();
    const now = new Date();
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 3);
    const date = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, "0")}-03`;
    window.localStorage.setItem("mealledger.manual-ledger.accounts", JSON.stringify([
      { id: "acc-wallet", name: "錢包", currency: "TWD", type: "editable", allowNegativeBalance: true, status: "active", createdAt: date, updatedAt: date },
    ]));
    window.localStorage.setItem("mealledger.manual-ledger.records", JSON.stringify([
      seedRecord({ id: "now", localDate: testLocalDate(), amount: "70" }),
      seedRecord({ id: "then", localDate: date, amount: "80", itemName: "牙膏" }),
      seedRecord({ id: "other", localDate: date, amount: "30", category: "交通", itemName: "車票" }),
    ]));
    renderWorkspace("/");
    await openWorkspace(user);

    expect(screen.getByRole("button", { name: "下個月" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "上個月" }));
    expect(screen.getByRole("button", { name: "上個月" })).toBeDisabled();
    expect(within(screen.getByRole("region", { name: "花費摘要" })).getByText("$110")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "日用" }));
    expect(screen.getByRole("heading", { name: "明細" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/找到 1 筆支出.\$80/u);
    expect(screen.getByText("牙膏")).toBeInTheDocument();
    expect(screen.queryByText("車票")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "清除篩選" }));
    expect(screen.getByText("車票")).toBeInTheDocument();
  });

  test("moves a record to another day and account from the editor", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("mealledger.manual-ledger.accounts", JSON.stringify([
      { id: "acc-wallet", name: "錢包", currency: "TWD" },
      { id: "acc-bank", name: "銀行", currency: "TWD" },
      { id: "acc-yen", name: "日圓", currency: "JPY" },
    ].map((account) => ({ ...account, type: "editable", allowNegativeBalance: true, status: "active", createdAt: "2026-08-01T00:00:00.000Z", updatedAt: "2026-08-01T00:00:00.000Z" }))));
    await seedLedger(user, [
      seedRecord({ id: "r1", localDate: "2025-08-17", itemName: "品項不詳", itemNameMissing: true }),
      seedRecord({ id: "fee", localDate: "2025-08-17", itemName: "手續費", linkedRecordId: "r1" }),
    ]);

    await user.click(within(screen.getByText("全聯", { selector: ".record-item" }).closest("article") as HTMLElement).getByRole("button", { name: "編輯" }));
    const dialog = within(screen.getByRole("dialog", { name: /編輯/ }));
    // The amount is in TWD, so an account in another currency is not offered.
    expect(within(dialog.getByLabelText("帳戶")).getAllByRole("option").map((option) => option.textContent)).toEqual(["錢包", "銀行"]);
    await user.selectOptions(dialog.getByLabelText("帳戶"), "銀行");
    fireEvent.change(dialog.getByLabelText("日期"), { target: { value: "2025-08-15" } });
    expect(dialog.getByLabelText("品項名稱")).toHaveValue("");
    await user.type(dialog.getByLabelText("品項名稱"), "牛奶");
    await user.click(dialog.getByRole("button", { name: "儲存變更" }));

    // Its fee record follows it to the new day, and the name typed in shows.
    expect(days()).toEqual(["2025/8/15（五）: 牛奶, 手續費"]);
    const stored = JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as LocalLedgerRecord[];
    expect(stored[0]).toMatchObject({ localDate: "2025-08-15", accountId: "acc-bank", accountName: "銀行", itemNameMissing: false, version: 2 });
  });

  test("names an entry by its category when nothing else is known", async () => {
    const user = userEvent.setup();
    await seedLedger(user, [seedRecord({ id: "r1", itemName: "品項不詳", itemNameMissing: true, counterparty: "商家不詳", counterpartyMissing: true })]);

    expect(document.querySelector(".record-item")).toHaveTextContent("日用");
    expect(screen.queryByText(/不詳/)).not.toBeInTheDocument();
  });

  test("the negative-balance setting also guards edits, and says why", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("mealledger.settings.negative-balance-policy", "reject");
    window.localStorage.setItem("mealledger.manual-ledger.accounts", JSON.stringify([{ id: "acc-wallet", name: "錢包", currency: "TWD" }]));
    await seedLedger(user, [
      seedRecord({ id: "pay", kind: "income", amount: "500", itemName: "薪水" }),
      seedRecord({ id: "r1", amount: "100" }),
    ]);

    await user.click(within(screen.getByText("香蕉").closest("article") as HTMLElement).getByRole("button", { name: "編輯" }));
    await user.clear(screen.getByLabelText("金額"));
    await user.type(screen.getByLabelText("金額"), "900");
    await user.click(screen.getByRole("button", { name: "儲存變更" }));

    expect(screen.getByRole("alert")).toHaveTextContent("「錢包」的錢不夠");
    expect(amounts()).toContain("$100");
  });

  test("voiding a transfer voids the fee written with it", async () => {
    const user = userEvent.setup();
    await seedLedger(user, [
      seedRecord({ id: "move", kind: "transfer", category: "", counterparty: "", itemName: "", transferAccountName: "銀行" }),
      seedRecord({ id: "fee", amount: "15", itemName: "手續費", linkedRecordId: "move" }),
    ]);

    await user.click(within(screen.getByText("轉帳").closest("article") as HTMLElement).getByRole("button", { name: "編輯" }));
    await user.click(screen.getByRole("button", { name: "作廢" }));
    const states = () => (JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as Array<{ recordState: string }>).map((record) => record.recordState);
    expect(states()).toEqual(["voided", "voided"]);

    // They come back together too, and only the transfer is listed for it.
    await user.click(screen.getByText("已作廢的 1 筆"));
    await user.click(screen.getByRole("button", { name: "復原", description: "轉帳" }));
    expect(states()).toEqual(["active", "active"]);
  });

  test("marks unsynced rows only when others are synced", async () => {
    const user = userEvent.setup();
    await seedLedger(user, [seedRecord({ id: "r1" }), seedRecord({ id: "r2", status: "synced", itemName: "蘋果" })]);

    expect(screen.getAllByText("只在這台裝置")).toHaveLength(1);
    expect(screen.queryByText(/這些記錄只存在這台裝置/)).not.toBeInTheDocument();
  });

  test("writes a row amount and its day total the same way", async () => {
    const user = userEvent.setup();
    await seedLedger(user, [
      seedRecord({ id: "big", kind: "expense", localDate: "2025-08-17", amount: "1234567", counterparty: "旅行社", itemName: "機票" }),
    ]);

    // A one-record day's total *is* that record's amount, so the row text has
    // to appear verbatim inside it. Grouping, decimals or spacing that drift
    // apart between the two surfaces break this without being read by hand.
    expect(amounts()).toEqual(["$1,234,567"]);
    expect(summaryOf("2025/8/17（日）")).toContain(amounts()[0]);
  });

  test("filters by account, category, merchant, and free-text search", async () => {
    const user = userEvent.setup();
    await seedLedger(user, mixedLedger());

    await user.click(screen.getByRole("button", { name: "帳戶" }));
    await user.click(screen.getByRole("option", { name: /銀行/ }));
    expect(screen.getByText("公司")).toBeInTheDocument();
    expect(screen.queryByText("全聯")).not.toBeInTheDocument();

    // 全部 takes the account filter off again.
    await user.click(screen.getByRole("button", { name: "帳戶: 銀行" }));
    await user.click(screen.getByRole("option", { name: "全部" }));
    expect(screen.getByText("全聯")).toBeInTheDocument();

    // Category dropdown narrows to 日用.
    await user.click(screen.getByRole("button", { name: "類別" }));
    await user.click(screen.getByRole("option", { name: /日用/ }));
    expect(screen.getByText("全聯")).toBeInTheDocument();
    expect(screen.queryByText("公司")).not.toBeInTheDocument();

    // Merchant/source dropdown narrows further to the 全聯 expense.
    await user.click(screen.getByRole("button", { name: /商家/ }));
    await user.click(screen.getByRole("option", { name: /全聯/ }));
    expect(screen.queryByText("7-11")).not.toBeInTheDocument();

    // Free-text search matches item names too.
    await user.click(screen.getByRole("button", { name: "清除篩選" }));
    await user.type(screen.getByLabelText("搜尋明細"), "咖啡");
    expect(screen.getByText("7-11")).toBeInTheDocument();
    expect(screen.queryByText("全聯")).not.toBeInTheDocument();
  });

  test("lists every record by amount, with its own date, when sorted by amount", async () => {
    const user = userEvent.setup();
    await seedLedger(user, mixedLedger());

    await user.click(screen.getByRole("button", { name: /排序/ }));
    // A sort order cannot be taken off, only changed.
    expect(screen.queryByRole("option", { name: "全部" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: /金額（高 → 低）/ }));
    expect(amounts()).toEqual(["+$5,000", "$1,000", "$417", "$80"]);
    expect(document.querySelectorAll(".ledger-day-section")).toHaveLength(1);
    expect(document.querySelectorAll(".record-date")).toHaveLength(4);
  });

  test("shows a filter empty state with a one-tap reset", async () => {
    const user = userEvent.setup();
    await seedLedger(user, mixedLedger());

    await user.type(screen.getByLabelText("搜尋明細"), "不存在的商家");
    expect(screen.getByText("沒有符合篩選條件的記錄")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "清除篩選" }));
    expect(screen.queryByText("沒有符合篩選條件的記錄")).not.toBeInTheDocument();
    expect(screen.getByText("全聯")).toBeInTheDocument();
  });

  test("turns an existing record into a recurring expense from the ledger editor", async () => {
    const user = userEvent.setup();
    await seedLedger(user, [seedRecord({ id: "r1", localDate: "2099-08-17", kind: "expense", amount: "80", counterparty: "7-11", itemName: "咖啡" })]);

    await user.click(screen.getByRole("button", { name: "編輯" }));
    // Non-recurring records keep the cycle controls collapsed behind a
    // one-line entry point; expanding it defaults to a real recurring choice
    // (ask me next cycle) and shows a live schedule preview.
    await user.click(screen.getByRole("button", { name: "固定會有這筆" }));
    expect(screen.getByLabelText("下次要怎麼記")).toHaveValue("prompt-next-cycle");
    expect(screen.getByText(/下次 2099\/9\/17/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("多久一次"), "每年");
    await user.selectOptions(screen.getByLabelText("下次要怎麼記"), "auto-record-next-cycle");
    await user.click(screen.getByRole("button", { name: "儲存變更" }));

    // The record is now recurring: the edit dialog offers pause/cancel, and the
    // cycle summary shows the concrete schedule (monthly cadence + next date +
    // next amount) instead of abstract settings labels.
    await user.click(screen.getByRole("button", { name: "編輯" }));
    expect(screen.getByRole("button", { name: "先暫停" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "不再重複" })).toBeInTheDocument();
    expect(screen.getByText(/下次 2100\/8\/17/)).toBeInTheDocument();
    expect(screen.getByText(/每年 · 到時候自動記/)).toBeInTheDocument();
    expect(screen.getByText(/到時候自動記 · \$80/)).toBeInTheDocument();

    const stored = JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as Array<{
      recurrenceChoice: string;
      recurrenceAmountMode: string;
      recurrenceStatus: string;
    }>;
    expect(stored[0]).toMatchObject({
      recurrenceChoice: "auto-record-next-cycle",
      recurrenceAmountMode: "fixed",
      recurrenceStatus: "active",
    });
  });

  test("an amount-only edit keeps a paused recurrence paused", async () => {
    const user = userEvent.setup();
    await seedLedger(user, [seedRecord({
      id: "r1",
      kind: "expense",
      amount: "80",
      counterparty: "7-11",
      itemName: "咖啡",
      recurrenceChoice: "auto-record-next-cycle",
      recurrenceAmountMode: "fixed",
      recurrenceStatus: "paused",
    })]);

    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.clear(screen.getByLabelText("金額"));
    await user.type(screen.getByLabelText("金額"), "85");
    await user.click(screen.getByRole("button", { name: "儲存變更" }));

    // Editing the amount alone must not silently resume a paused cycle.
    await user.click(screen.getByRole("button", { name: "編輯" }));
    expect(screen.getByRole("button", { name: "繼續" })).toBeInTheDocument();
    expect(screen.getByText("已暫停")).toBeInTheDocument();

    const stored = JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as Array<{
      amount: string;
      recurrenceStatus: string;
    }>;
    expect(stored[0].amount).toBe("85");
    expect(stored[0].recurrenceStatus).toBe("paused");
  });

  test("collapses an expanded cycle-settings preview back to the one-line entry", async () => {
    const user = userEvent.setup();
    await seedLedger(user, [seedRecord({ id: "r1", localDate: "2099-08-17", kind: "expense", amount: "80", counterparty: "7-11", itemName: "咖啡" })]);

    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.click(screen.getByRole("button", { name: "固定會有這筆" }));
    expect(screen.getByLabelText("下次要怎麼記")).toBeInTheDocument();

    // Collapsing the preview hides the controls and restores the entry point.
    await user.click(screen.getByRole("button", { name: "收起來" }));
    expect(screen.queryByLabelText("下次要怎麼記")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "固定會有這筆" })).toBeInTheDocument();

    // Saving without touching the cycle keeps the record non-recurring.
    await user.click(screen.getByRole("button", { name: "儲存變更" }));
    const stored = JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as Array<{ recurrenceStatus: string }>;
    expect(stored[0].recurrenceStatus).toBe("inactive");
  });

  test("shows a hint instead of dead next-cycle controls while 不重複 is selected", async () => {
    const user = userEvent.setup();
    await seedLedger(user, [seedRecord({ id: "r1", localDate: "2099-08-17", kind: "expense", amount: "80", counterparty: "7-11", itemName: "咖啡" })]);

    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.click(screen.getByRole("button", { name: "固定會有這筆" }));
    await user.selectOptions(screen.getByLabelText("下次要怎麼記"), "current-cycle-only");

    // 不重複 means there is no next cycle: the amount-variance checkbox (and
    // the schedule preview) are meaningless, so a hint replaces them.
    expect(screen.getByText("只記這一次，之後不會再問。")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "每次金額不一樣" })).not.toBeInTheDocument();
    expect(screen.queryByText(/下次 2099\/9\/17/)).not.toBeInTheDocument();

    // Choosing a recurring behavior brings the controls and schedule back.
    await user.selectOptions(screen.getByLabelText("下次要怎麼記"), "auto-record-next-cycle");
    expect(screen.getByRole("checkbox", { name: "每次金額不一樣" })).toBeInTheDocument();
    expect(screen.getByText(/下次 2099\/9\/17/)).toBeInTheDocument();
  });

  describe("monthly entries that came due", () => {
    const lastMonth = shiftMonth(localToday().slice(0, 7), -1);
    const firstOfMonth = `${Number(localToday().slice(5, 7))}/1`;
    const rent = (overrides: Partial<LocalLedgerRecord> = {}) => seedRecord({
      id: "rent", localDate: `${lastMonth}-01`, amount: "12000", counterparty: "房東", itemName: "房租",
      recurrenceChoice: "auto-record-next-cycle", recurrenceAmountMode: "fixed", recurrenceStatus: "active",
      repeatDay: 1, repeatNext: `${localToday().slice(0, 7)}-01`, ...overrides,
    });
    const stored = () => JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as LocalLedgerRecord[];

    async function openOverview(user: ReturnType<typeof userEvent.setup>, records: LocalLedgerRecord[]) {
      window.localStorage.setItem("mealledger.manual-ledger.accounts", JSON.stringify([{ id: "acc-wallet", name: "錢包", currency: "TWD" }]));
      window.localStorage.setItem("mealledger.manual-ledger.records", JSON.stringify(records));
      renderWorkspace("/");
      await openWorkspace(user);
    }

    test("records one by itself, says so, and undo leaves this month out", async () => {
      const user = userEvent.setup();
      await openOverview(user, [rent()]);
      expect(await screen.findByText(`固定的帳記好了：房租 $12,000（${firstOfMonth}）`)).toBeInTheDocument();
      expect(stored()).toHaveLength(2);
      expect(stored()[1]).toMatchObject({ localDate: `${localToday().slice(0, 7)}-01`, amount: "12000", recurrenceStatus: "active" });

      await user.click(screen.getByRole("button", { name: "復原" }));
      expect(screen.queryByText(/固定的帳記好了/)).not.toBeInTheDocument();
      expect(stored().map((record) => [record.recordState, record.recurrenceStatus])).toEqual([["active", "active"], ["voided", "inactive"]]);
    });

    test("says which months it filled in after a long time away, and takes them all back at once", async () => {
      const user = userEvent.setup();
      const month = (back: number) => `${shiftMonth(localToday().slice(0, 7), -back)}-01`;
      await openOverview(user, [
        rent({ localDate: month(3), repeatNext: month(2) }),
        rent({ id: "music", itemName: "音樂", amount: "149", localDate: month(1) }),
      ]);
      expect(await screen.findByText("固定的帳記好了 4 筆")).toBeInTheDocument();
      const said = within(screen.getByRole("status")).getAllByRole("listitem").map((line) => line.textContent);
      expect(said).toEqual([
        `房租 $12,000（${[2, 1, 0].map((back) => shortDate(month(back), localToday())).join("、")}）`,
        `音樂 $149（${firstOfMonth}）`,
      ]);

      await user.click(screen.getByRole("button", { name: "全部復原" }));
      expect(stored().filter((record) => record.recordState === "active").map((record) => [record.id, record.recurrenceStatus, record.repeatNext])).toEqual([
        ["rent", "active", `${shiftMonth(localToday().slice(0, 7), 1)}-01`],
        ["music", "active", `${shiftMonth(localToday().slice(0, 7), 1)}-01`],
      ]);
      expect(screen.queryByRole("button", { name: "全部復原" })).not.toBeInTheDocument();
    });

    test("asks for a bill whose amount changes, and records what was typed", async () => {
      const user = userEvent.setup();
      await openOverview(user, [rent({ itemName: "電費", amount: "900", recurrenceChoice: "prompt-next-cycle", recurrenceAmountMode: "variable" })]);
      expect(stored()).toHaveLength(1);
      await user.click(screen.getByRole("button", { name: "記下「電費」" }));
      expect(screen.getByRole("alert")).toHaveTextContent("先填這次的金額。");
      await user.type(screen.getByRole("textbox", { name: "「電費」這次的金額" }), "1230");
      await user.click(screen.getByRole("button", { name: "記下「電費」" }));
      expect(await screen.findByText(`固定的帳記好了：電費 $1,230（${firstOfMonth}）`)).toBeInTheDocument();
      expect(screen.queryByText("這些要記下嗎？")).not.toBeInTheDocument();
      expect(stored()[1]).toMatchObject({ amount: "1230", recurrenceStatus: "active" });
    });

    test("not this time records nothing, and the list opens the entry to stop it", async () => {
      const user = userEvent.setup();
      await openOverview(user, [rent({ recurrenceChoice: "prompt-next-cycle" })]);
      await user.click(screen.getByRole("button", { name: "「房租」這次沒有" }));
      expect(screen.queryByText("這些要記下嗎？")).not.toBeInTheDocument();
      expect(stored()).toHaveLength(1);

      await user.click(within(screen.getByRole("region", { name: "固定會有的" })).getByRole("button", { name: "房租" }));
      expect(screen.getByRole("button", { name: "不再重複" })).toBeInTheDocument();
    });
  });

  test("clamps the next cycle to the last valid day of short months", async () => {
    const user = userEvent.setup();
    await seedLedger(user, [seedRecord({
      id: "r1",
      kind: "expense",
      localDate: "2099-01-31",
      amount: "80",
      counterparty: "7-11",
      itemName: "咖啡",
      recurrenceChoice: "auto-record-next-cycle",
      recurrenceAmountMode: "fixed",
      recurrenceStatus: "active",
    })]);

    // Monthly recurrence on the 31st falls back to the last valid day (Feb 28).
    await user.click(screen.getByRole("button", { name: "編輯" }));
    expect(screen.getByText(/下次 2099\/2\/28/)).toBeInTheDocument();
  });

  test("labels the editor counterparty field by record kind", async () => {
    const user = userEvent.setup();
    await seedLedger(user, [
      seedRecord({ id: "r1", kind: "expense", counterparty: "全聯" }),
      seedRecord({ id: "r2", kind: "income", accountName: "銀行", counterparty: "公司", category: "薪資" }),
    ]);

    // An expense record labels the counterparty field 商家, never 商家／來源.
    await user.click(screen.getAllByRole("button", { name: "編輯" })[0]);
    let dialog = screen.getByRole("dialog", { name: /編輯/ });
    expect(within(dialog).getByLabelText("商家", { exact: true })).toHaveValue("全聯");
    expect(within(dialog).queryByLabelText("商家／來源")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "關閉" }));

    // An income record labels it 來源 instead.
    await user.click(screen.getAllByRole("button", { name: "編輯" })[1]);
    dialog = screen.getByRole("dialog", { name: /編輯/ });
    expect(within(dialog).getByLabelText("來源", { exact: true })).toHaveValue("公司");
    expect(within(dialog).queryByLabelText("商家", { exact: true })).not.toBeInTheDocument();
  });

  test("hides the editor reason field except for adjustments or existing data", async () => {
    const user = userEvent.setup();
    await seedLedger(user, [
      seedRecord({ id: "r1", kind: "expense", amount: "80", counterparty: "7-11", itemName: "咖啡" }),
      seedRecord({ id: "r2", kind: "adjustment", amount: "-10", counterparty: "", itemName: "", reason: "盤點差額" }),
      seedRecord({ id: "r3", kind: "income", amount: "500", counterparty: "公司", reason: "年中獎金" }),
    ]);

    const editButtonFor = (title: string) => within(screen.getByText(title).closest("article") as HTMLElement).getByRole("button", { name: "編輯" });

    // A plain expense has no redundant 原因 field (the capture form never
    // collects one for expenses either).
    await user.click(editButtonFor("咖啡"));
    let dialog = screen.getByRole("dialog", { name: /編輯/ });
    expect(within(dialog).queryByLabelText("原因", { exact: true })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "關閉" }));

    // Adjustments always show it, labeled 調整原因.
    await user.click(editButtonFor("盤點差額"));
    dialog = screen.getByRole("dialog", { name: /編輯/ });
    expect(within(dialog).getByLabelText("調整原因", { exact: true })).toHaveValue("盤點差額");
    await user.click(screen.getByRole("button", { name: "關閉" }));

    // Non-adjustment records that already carry a reason (import/voice) keep
    // it visible and editable.
    await user.click(editButtonFor("公司"));
    dialog = screen.getByRole("dialog", { name: /編輯/ });
    expect(within(dialog).getByLabelText("原因", { exact: true })).toHaveValue("年中獎金");
  });

  test("a first-time user saves a spoken sentence without setting anything up", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({ ok: false, message: "offline" });
    const user = userEvent.setup();

    renderWorkspace();
    await openWorkspace(user);
    await user.click(screen.getByRole("button", { name: "新增" }));
    await user.type(screen.getByLabelText("記帳內容"), "午餐牛肉麵 180 咖啡 80{Enter}");
    await user.click(await screen.findByRole("button", { name: "全部存入（2 筆）" }));
    await user.click(await screen.findByRole("button", { name: "看明細" }));

    expect(screen.getByRole("heading", { name: "明細" })).toBeInTheDocument();
    const read = (key: string) => JSON.parse(window.localStorage.getItem(key) ?? "[]") as Array<Record<string, string>>;
    expect(read("mealledger.manual-ledger.accounts").map((account) => account.name)).toEqual(["現金"]);
    expect(read("mealledger.manual-ledger.records").map((record) => [record.itemName, record.category, record.accountName]))
      .toEqual([["牛肉麵", "午餐", "現金"], ["咖啡", "飲料", "現金"]]);
  });

  test("undoing a save takes the records back and returns the entries for fixing", async () => {
    vi.mocked(requestAiJson).mockResolvedValue({ ok: false, message: "offline" });
    const user = userEvent.setup();

    renderWorkspace();
    await openWorkspace(user);
    await user.click(screen.getByRole("button", { name: "新增" }));
    await user.type(screen.getByLabelText("記帳內容"), "午餐牛肉麵 180 咖啡 80{Enter}");
    await user.click(await screen.findByRole("button", { name: "全部存入（2 筆）" }));
    await user.click(await screen.findByRole("button", { name: "復原" }));

    const states = () => (JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as LocalLedgerRecord[])
      .map((record) => `${record.itemName} ${record.recordState}`);
    expect(states()).toEqual(["牛肉麵 voided", "咖啡 voided"]);
    expect(screen.queryByRole("button", { name: "復原" })).not.toBeInTheDocument();

    // Saving the returned entries writes them again instead of being taken for
    // the ones that were undone.
    await user.click(screen.getByRole("button", { name: "不要 咖啡" }));
    await user.click(screen.getByRole("button", { name: /^存入/ }));
    expect(states()).toEqual(["牛肉麵 voided", "咖啡 voided", "牛肉麵 active"]);
  });
});
