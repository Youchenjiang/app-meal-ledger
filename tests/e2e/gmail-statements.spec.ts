import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test.use({ baseURL: "http://127.0.0.1:4175" });

const CLIENT = "123-abc.apps.googleusercontent.com";
// Stands in for Google's window: it hands over a pass at once.
const GOOGLE = `window.google = { accounts: { oauth2: {
  initTokenClient: ({ callback, scope }) => ({ requestAccessToken: () => callback({ access_token: "made-up", expires_in: 3599, scope }) }),
  revoke: (token, done) => done({ successful: true }),
} } };`;

test("opens a statement from a made-up mailbox, and asks Google for nothing before the tap", async ({ page }) => {
  const outside: string[] = [];
  page.on("request", (request) => {
    if (!/^(?:http:\/\/127\.0\.0\.1:4175\/|blob:|data:)/u.test(request.url())) outside.push(`${request.method()} ${decodeURIComponent(request.url())}`);
  });
  await page.route("https://accounts.google.com/gsi/client", (route) => route.fulfill({ contentType: "text/javascript", body: GOOGLE }));
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const path = new URL(route.request().url()).pathname.replace("/gmail/v1/users/me/", "");
    const file = readFileSync("src/statements/fixtures/combined.pdf").toString("base64url");
    const json = path === "profile" ? { emailAddress: "made-up@example.com" }
      : path === "messages" ? { messages: [{ id: "m1" }] }
        : path.includes("/attachments/") ? { data: file }
          : { id: "m1", internalDate: String(Date.now()), payload: { headers: [{ name: "From", value: "台新銀行" }, { name: "Subject", value: "綜合對帳單" }], parts: [{ filename: "bill.pdf", mimeType: "application/pdf", body: { attachmentId: "x" } }] } };
    return route.fulfill({ json, headers });
  });

  await page.goto("/capture");
  await page.getByRole("button", { name: "匯入銀行帳單" }).click();
  await page.getByText("從 Gmail 找帳單（要先設定一次）").click();
  await page.getByLabel("Google 用戶端 ID").fill(CLIENT);
  await page.getByRole("button", { name: "設定", exact: true }).last().click();
  await expect(page.getByRole("button", { name: "連結 Gmail 信箱" })).toBeVisible();
  expect(outside).toEqual([]);

  await page.getByRole("button", { name: "連結 Gmail 信箱" }).click();
  await page.getByRole("button", { name: "打開「bill.pdf」" }).click();
  await page.getByLabel("「bill.pdf」有密碼").fill("TEST1234");
  await page.getByRole("button", { name: "打開", exact: true }).click();
  await page.getByRole("button", { name: "新增「台新銀行」帳戶" }).click();
  await page.getByRole("button", { name: /^存入 5 筆/u }).click();
  await expect(page.getByText("已存入 5 筆")).toBeVisible();

  // Everything that left the app went to Google, to read.
  for (const request of outside) expect(request).toMatch(/^(?:GET|OPTIONS) https:\/\/(?:accounts\.google\.com\/gsi\/client|gmail\.googleapis\.com\/)/u);
  const kept = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
  expect(kept).toContain("made-up@example.com");
  expect(kept).not.toMatch(/"made-up"|bill\.pdf|TEST1234|綜合對帳單/u);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("mealledger.gmail") ?? "{}").mailboxes?.[0]?.done)).toEqual(["m1"]);
});
