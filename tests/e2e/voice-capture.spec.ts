import { expect, test, type Page } from "@playwright/test";

function collectBrowserErrors(page: Page) {
  const errors: string[] = [];

  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));

  return errors;
}

async function openWorkspace(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "概覽", exact: true })).toBeVisible();
}

async function openVoiceCapture(page: Page) {
  await page.getByRole("button", { name: "新增", exact: true }).click();
  await expect(page.getByRole("heading", { name: "新增", exact: true })).toBeVisible();
}

test("switches the voice capture mode from the page header", async ({ page }) => {
  const errors = collectBrowserErrors(page);

  await openWorkspace(page);
  await openVoiceCapture(page);

  // The header hosts the shared 整段口說 / 逐欄口說 switch.
  await expect(page.getByRole("tab", { name: "整段口說" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "逐欄口說" })).toBeVisible();

  // 新增 defaults to 整段口說 (mode A): the free-text parse panel renders, so a
  // user can speak one sentence and let the parser fill every field.
  await expect(page.getByRole("tab", { name: "整段口說" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "逐欄口說" })).toHaveAttribute("aria-selected", "false");
  await expect(page.getByPlaceholder("或直接打字、貼上刷卡簡訊")).toBeVisible();

  // 逐欄口說 (mode B) swaps in the field-by-field step panel.
  await page.getByRole("tab", { name: "逐欄口說" }).click();
  await expect(page.getByText("第 1 步 · 共 7 步")).toBeVisible();

  // Back to 整段口說 restores the free-text panel.
  await page.getByRole("tab", { name: "整段口說" }).click();
  await expect(page.getByPlaceholder("或直接打字、貼上刷卡簡訊")).toBeVisible();

  expect(errors).toEqual([]);
});

test("completes a mode B capture from typed fields and saves an official record", async ({ page }) => {
  const errors = collectBrowserErrors(page);

  await openWorkspace(page);
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await page.getByRole("tab", { name: "帳戶", exact: true }).click();
  await page.getByLabel("帳戶名稱").fill("Daily wallet");
  await page.getByRole("button", { name: "新增帳戶" }).click();
  await expect(page.getByLabel("可用帳戶")).toContainText("Daily wallet");

  await openVoiceCapture(page);
  // 新增 defaults to 整段口說 (mode A); this flow exercises the 逐欄口說 (mode B)
  // field-by-field capture, so switch to it from the header first.
  await page.getByRole("tab", { name: "逐欄口說" }).click();
  await expect(page.getByRole("tab", { name: "逐欄口說" })).toHaveAttribute("aria-selected", "true");

  // Without an AI key the panel falls back to the raw typed/recognized value;
  // drive every step through the field input (the same control the speech
  // correction fills).
  const steps: Array<[label: string, value: string]> = [
    ["日期", "2026-08-01"],
    ["類型", "支出"],
    ["帳戶", "Daily wallet"],
    ["類別", "日用"],
    ["對象", "全聯"],
    ["品項", "香蕉"],
    ["金額", "417"],
  ];
  for (const [label, value] of steps) {
    await expect(page.getByText("第 1 步 · 共 7 步").or(page.getByText(/^第 [2-7] 步/u))).toBeVisible();
    await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByRole("button", { name: "✓ 填入此欄", exact: true }).click();
  }

  // All fields confirmed: the summary lists every value before the write.
  await expect(page.getByRole("heading", { name: "確認這筆記錄", exact: true })).toBeVisible();
  await expect(page.locator(".mode-b-summary")).toContainText("全聯");
  await expect(page.locator(".mode-b-summary")).toContainText("417");
  await page.getByRole("button", { name: "✓ 存入明細", exact: true }).click();

  await expect(page.getByText("已存入明細。")).toBeVisible();

  // The confirmed record lands in the local ledger.
  await page.getByRole("button", { name: "明細", exact: true }).click();
  await expect(page.getByRole("heading", { name: "明細", exact: true })).toBeVisible();
  await expect(page.getByLabel("已確認的明細記錄")).toContainText("全聯");
  await expect(page.getByText("還沒有明細。")).not.toBeVisible();

  expect(errors).toEqual([]);
});

test("keeps the save button on the screen when many entries wait", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 720 });
  await openWorkspace(page);
  await openVoiceCapture(page);
  await page.getByLabel("記帳內容").fill("這八天早餐每天55");
  await page.getByLabel("記帳內容").press("Enter");
  const save = page.getByRole("button", { name: "全部存入（8 筆）" });
  await expect(save).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(save).toBeInViewport({ ratio: 1 });
  await save.click();
  await expect(save).toBeHidden();
});
