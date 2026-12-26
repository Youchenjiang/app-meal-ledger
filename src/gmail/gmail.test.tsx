import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { LanguageProvider } from "../i18n/react";
import { isClientId, markMail, readGmailSettings, writeGmailSettings, type GmailSettings } from "./connections";
import { READ_MAIL } from "./google";
import { MailStatements } from "./MailStatements";
import { fetchStatement, findStatements } from "./mailbox";

// Made-up mailboxes: no request leaves the test.
const CLIENT = "123-abc.apps.googleusercontent.com";
const mail = (id: string, from: string, subject: string, day: string, ...files: string[]) => ({
  id, internalDate: String(Date.parse(`2026-12-${day}T04:00:00Z`)),
  payload: {
    headers: [{ name: "From", value: from }, { name: "Subject", value: subject }],
    parts: [{ mimeType: "multipart/mixed", filename: "", parts: files.map((filename, index) => ({ filename, mimeType: "application/pdf", body: { attachmentId: `att-${id}-${index}`, size: 9 } })) }],
  },
});
const boxes: Record<string, ReturnType<typeof mail>[]> = {
  "one@example.com": [mail("a", "臺灣銀行 <x@example.com>", "存款對帳單", "05", "a.pdf"), mail("p", "某電信 <y@example.com>", "電信帳單", "09", "phone.pdf")],
  "two@example.com": [mail("b", "台新銀行 <z@example.com>", "綜合對帳單", "03", "b.pdf", "terms.pdf"), mail("n", "台新銀行", "對帳單通知", "04", "logo.png")],
};
const asked: string[] = [];
const hints: Array<string | undefined> = [];
let chosen = "one@example.com";
let answer: Record<string, unknown> = {};
const revoke = vi.fn((_token: string, done: (result: { successful: boolean }) => void) => done({ successful: true }));

beforeEach(() => {
  window.localStorage.clear();
  asked.length = 0;
  hints.length = 0;
  chosen = "one@example.com";
  answer = {};
  revoke.mockClear();
  vi.stubGlobal("google", { accounts: { oauth2: {
    revoke,
    initTokenClient: (config: { login_hint?: string; callback: (response: unknown) => void }) => ({ requestAccessToken: () => {
      hints.push(config.login_hint);
      config.callback({ access_token: config.login_hint ?? chosen, expires_in: 3599, scope: READ_MAIL, ...answer });
    } }),
  } } });
  vi.stubGlobal("fetch", vi.fn(async (input: string, init: { headers: { Authorization: string } }) => {
    const url = new URL(input);
    asked.push(decodeURIComponent(url.pathname + url.search));
    const email = init.headers.Authorization.replace("Bearer ", "");
    if (email === "old") return new Response("", { status: 401 });
    const path = url.pathname.replace("/gmail/v1/users/me/", "");
    if (path === "profile") return Response.json({ emailAddress: email });
    if (path === "messages") return Response.json({ messages: boxes[email].map(({ id }) => ({ id })) });
    if (path.includes("/attachments/")) return Response.json({ data: "_-8lUERGLQ" });
    return Response.json(boxes[email].find(({ id }) => path === `messages/${id}`));
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("a mailbox", () => {
  test("lists what banks sent as a PDF, newest first, and never asks for the text of a mail", async () => {
    expect((await findStatements("two@example.com")).map(({ key, bank, file, date }) => [key, bank, file, date])).toEqual([
      ["b", "台新", "b.pdf", "2026-12-03"], ["b#1", "台新", "terms.pdf", "2026-12-03"],
    ]);
    expect((await findStatements("one@example.com")).map(({ file }) => file)).toEqual(["a.pdf"]);
    const reads = asked.filter((request) => /messages\/\w/u.test(request));
    expect(reads.length).toBeGreaterThan(0);
    for (const request of reads) {
      expect(request).toContain("fields=");
      expect(request).not.toMatch(/snippet|raw|data/u);
    }
  });

  test("decodes an attachment, and says when the leave has ended", async () => {
    const [statement] = await findStatements("one@example.com");
    expect([...await fetchStatement("one@example.com", statement)]).toEqual([0xff, 0xef, 0x25, 0x50, 0x44, 0x46, 0x2d]);
    await expect(findStatements("old")).rejects.toMatchObject({ problem: "expired" });
  });
});

test("the settings hold no more than the app's name, the mailboxes, and what was dealt with", () => {
  const settings = markMail({ clientId: CLIENT, mailboxes: [{ email: "one@example.com", done: [] }] }, "one@example.com", "a", true);
  writeGmailSettings(settings);
  expect(readGmailSettings()).toEqual({ clientId: CLIENT, mailboxes: [{ email: "one@example.com", done: ["a"] }] });
  expect(markMail(settings, "one@example.com", "a", false).mailboxes[0].done).toEqual([]);
  expect(isClientId("GOCSPX-abcdef")).toBe(false);
  window.localStorage.setItem("mealledger.gmail", "{\"clientId\":\"x\"}");
  expect(readGmailSettings()).toEqual({ clientId: "", mailboxes: [] });
});

function Host({ onOpen = vi.fn(), start }: { onOpen?: (file: { name: string }) => void; start: GmailSettings }) {
  const [settings, setSettings] = useState(start);
  return <LanguageProvider><MailStatements settings={settings} onChange={setSettings} onOpen={onOpen} onDone={({ email, key }) => setSettings((current) => markMail(current, email, key, true))} /></LanguageProvider>;
}
const none = { clientId: CLIENT, mailboxes: [] };

describe("MailStatements", () => {
  test("connects two mailboxes, and opens or skips what they hold", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<Host start={none} onOpen={onOpen} />);
    await user.click(screen.getByRole("button", { name: "連結 Gmail 信箱" }));
    expect(await screen.findByText("臺灣銀行")).toBeInTheDocument();
    chosen = "two@example.com";
    await user.click(screen.getByRole("button", { name: "再連結一個信箱" }));
    await user.click(await screen.findByRole("button", { name: "略過「terms.pdf」" }));
    expect(screen.queryByText(/terms\.pdf/u)).toBeNull();
    await user.click(screen.getByRole("button", { name: "打開「b.pdf」" }));
    expect(onOpen).toHaveBeenCalledWith({ name: "b.pdf", bytes: expect.any(Uint8Array), mail: { email: "two@example.com", key: "b" } });
    // The pass still holds, so Google's window came up twice and no more.
    expect(hints).toEqual([undefined, undefined]);
  });

  test("asks for the same mailbox again next time, and hides what was dealt with", async () => {
    const user = userEvent.setup();
    render(<Host start={{ ...none, mailboxes: [{ email: "one@example.com", done: ["a"] }] }} />);
    await user.click(screen.getByRole("button", { name: "找新的帳單" }));
    expect(await screen.findByText(/沒有還沒處理的銀行帳單/u)).toBeInTheDocument();
    expect(hints).toEqual(["one@example.com"]);
  });

  test("gives the leave back when a mailbox is disconnected", async () => {
    const user = userEvent.setup();
    render(<Host start={{ ...none, mailboxes: [{ email: "one@example.com", done: [] }] }} />);
    await user.click(screen.getByRole("button", { name: "取消連結 one@example.com" }));
    expect(revoke).toHaveBeenCalledWith("one@example.com", expect.any(Function));
    expect(screen.queryByText("one@example.com")).toBeNull();
  });

  test("says so when reading was left unticked, or Google refused", async () => {
    const user = userEvent.setup();
    render(<Host start={none} />);
    answer = { scope: "openid" };
    await user.click(screen.getByRole("button", { name: "連結 Gmail 信箱" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("沒有勾選讀取郵件");
    answer = { error: "access_denied", access_token: undefined };
    await user.click(screen.getByRole("button", { name: "連結 Gmail 信箱" }));
    expect(await screen.findByText(/測試使用者/u)).toBeInTheDocument();
  });

  test("takes the public client ID only, and drops a secret that was pasted", async () => {
    const user = userEvent.setup();
    render(<Host start={{ clientId: "", mailboxes: [] }} />);
    const box = screen.getByLabelText("Google 用戶端 ID");
    await act(async () => { await user.type(box, "GOCSPX-secret"); });
    await user.click(screen.getByRole("button", { name: "設定" }));
    expect(box).toHaveValue("");
    expect(screen.getByRole("alert")).toHaveTextContent("不是用戶端 ID");
    await user.type(box, CLIENT);
    await user.click(screen.getByRole("button", { name: "設定" }));
    expect(within(screen.getByRole("region", { name: "從 Gmail 找帳單" })).getByRole("button", { name: "連結 Gmail 信箱" })).toBeInTheDocument();
  });
});
