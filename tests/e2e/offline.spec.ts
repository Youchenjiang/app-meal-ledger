import { expect, test } from "@playwright/test";
import { addAccount, createExpenseRow, openWorkspace } from "./layout-support";

// The built app: the development server has no service worker.
test.use({ baseURL: "http://127.0.0.1:4175" });

test("opens and records without a network after the first visit", async ({ page, context }) => {
  await openWorkspace(page);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await addAccount(page, "錢包");
  await createExpenseRow(page, { account: "錢包", category: "日用", merchant: "全聯", item: "香蕉", amount: "80" });

  await context.setOffline(true);
  await page.goto("/ledger");
  await expect(page.getByText("香蕉")).toBeVisible();

  await createExpenseRow(page, { account: "錢包", category: "飲料", merchant: "便利商店", item: "紅茶", amount: "30" });
  await page.reload();
  await expect(page.getByText("紅茶")).toBeVisible();
});
