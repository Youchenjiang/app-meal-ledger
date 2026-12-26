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
