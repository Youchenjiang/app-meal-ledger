import { expect, test } from "@playwright/test";

// The built app, because the PDF reader, its worker, and its character maps are
// files of their own there.
test.use({ baseURL: "http://127.0.0.1:4175" });

test("opens a locked statement in the browser, and sends it nowhere", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" || !request.url().startsWith("http://127.0.0.1:4175/")) sent.push(`${request.method()} ${request.url()}`);
  });

  await page.goto("/capture");
  await page.getByRole("button", { name: "匯入銀行帳單" }).click();
  // A made-up file; see src/statements/readPdf.test.ts.
  await page.getByLabel("選擇銀行帳單 PDF").setInputFiles("src/statements/fixtures/card.pdf");
  await page.getByLabel("「card.pdf」有密碼").fill("TEST1234");
  await page.getByRole("button", { name: "打開", exact: true }).click();

  await expect(page.getByText("金額和帳單上的餘額或合計對得起來。")).toBeVisible();
  await expect(page.getByRole("list", { name: "帳單裡的消費" }).getByRole("listitem")).toHaveCount(5);
  await page.getByRole("button", { name: "新增「郵局」帳戶" }).click();
  await page.getByRole("button", { name: "存入 5 筆 · 支出 $2,592" }).click();
  await expect(page.getByText("已存入 5 筆")).toBeVisible();
  // The same rows now count as recorded, and are not offered again.
  await expect(page.getByText("像是已經記過的 5 筆")).toBeVisible();

  await page.getByRole("button", { name: "復原", exact: true }).click();
  await expect(page.getByRole("list", { name: "帳單裡的消費" }).getByRole("listitem")).toHaveCount(5);
  expect(sent.filter((request) => !request.startsWith("blob:"))).toEqual([]);
});

test("reads a table that names the account first, and starts the account so the balances agree", async ({ page }) => {
  await page.goto("/capture");
  await page.getByRole("button", { name: "匯入銀行帳單" }).click();
  // Laid out as a real 台新 statement is, with made-up contents.
  await page.getByLabel("選擇銀行帳單 PDF").setInputFiles("src/statements/fixtures/combined.pdf");
  await page.getByLabel("「combined.pdf」有密碼").fill("TEST1234");
  await page.getByRole("button", { name: "打開", exact: true }).click();

  // Four payments by a wallet, whose shops the bank does not name.
  await expect(page.getByRole("list", { name: "帳單裡的消費" }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "電子支付 4 筆" })).toBeVisible();
  const what = page.getByLabel(/11\/2.*\$120 買了什麼/u);
  await what.fill("咖啡");
  // The box follows the theme instead of the browser's white.
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  expect(await what.evaluate((box) => getComputedStyle(box).backgroundColor)).not.toBe("rgb(255, 255, 255)");
  await page.getByRole("button", { name: "新增「台新銀行」帳戶" }).click();
  await page.getByRole("button", { name: "存入 5 筆 · 支出 $1,300" }).click();
  await page.getByRole("button", { name: "補上，讓餘額一樣" }).click();
  await expect(page.getByText("「台新銀行」的餘額和帳單一樣了，$8,400。")).toBeVisible();
  await page.getByRole("button", { name: "概覽", exact: true }).click();
  await expect(page.locator(".account-overview-row", { hasText: "台新銀行" })).toContainText("$8,400");
});
