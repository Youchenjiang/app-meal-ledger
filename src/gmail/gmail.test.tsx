import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { LanguageProvider } from "../i18n/react";
import { appClientId, markMail, readGmailSettings, writeGmailSettings, type GmailSettings } from "./connections";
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

test("the settings hold no more than the mailboxes and what was dealt with", () => {
  const settings = markMail({ mailboxes: [{ email: "one@example.com", done: [] }] }, "one@example.com", "a", true);
  writeGmailSettings(settings);
  expect(readGmailSettings()).toEqual({ mailboxes: [{ email: "one@example.com", done: ["a"] }] });
  expect(markMail(settings, "one@example.com", "a", false).mailboxes[0].done).toEqual([]);
  window.localStorage.setItem("mealledger.gmail", "{\"mailboxes\":1}");
  expect(readGmailSettings()).toEqual({ mailboxes: [] });
});

function Host({ onOpen = vi.fn(), start, signInEmail }: { signInEmail?: string; onOpen?: (file: { name: string }) => void; start: GmailSettings }) {
  const [settings, setSettings] = useState(start);
  return <LanguageProvider><MailStatements clientId={CLIENT} signInEmail={signInEmail} settings={settings} onChange={setSettings} onOpen={onOpen} onDone={({ email, key }) => setSettings((current) => markMail(current, email, key, true))} /></LanguageProvider>;
}
const none: GmailSettings = { mailboxes: [] };

describe("MailStatements", () => {
  test("connects two mailboxes, and opens or skips what they hold", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<Host start={none} onOpen={onOpen} />);
    await user.click(screen.getByRole("button", { name: "連結 Gmail 信箱" }));
    expect(await screen.findByText("臺灣銀行")).toBeInTheDocument();
    chosen = "two@example.com";
    await user.click(screen.getByRole("button", { name: "連結別的信箱" }));
    await user.click(await screen.findByRole("button", { name: "略過「terms.pdf」" }));
    expect(screen.queryByText(/terms\.pdf/u)).toBeNull();
    await user.click(screen.getByRole("button", { name: "打開「b.pdf」" }));
    expect(onOpen).toHaveBeenCalledWith({ name: "b.pdf", bytes: expect.any(Uint8Array), mail: { email: "two@example.com", key: "b" } });
    // The pass still holds, so Google's window came up twice and no more.
    expect(hints).toEqual([undefined, undefined]);
  });

  test("offers the mailbox someone signed in with, and another one beside it", async () => {
    const user = userEvent.setup();
    render(<Host start={none} signInEmail="one@example.com" />);
    expect(hints).toEqual([]);
    await user.click(screen.getByRole("button", { name: "找 one@example.com 裡的帳單" }));
    expect(await screen.findByText("臺灣銀行")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "找 one@example.com 裡的帳單" })).toBeNull();
    chosen = "two@example.com";
    await user.click(screen.getByRole("button", { name: "連結別的信箱" }));
    expect(await screen.findByText("two@example.com")).toBeInTheDocument();
    expect(hints).toEqual(["one@example.com", undefined]);
  });

  test("tells apart the kinds of statement one sender mails, by their subject", async () => {
    const user = userEvent.setup();
    // How 臺灣銀行 and 中華郵政 name themselves and their mails, with made-up numbers.
    boxes["three@example.com"] = [
      mail("t1", "臺灣銀行 <a@example.com>", "臺灣銀行存款電子對帳單2026年11月", "06", "x.pdf"),
      mail("t2", "中華郵政股份有限公司 <b@example.com>", "郵政VISA金融卡對帳單(No.100000001)", "02", "x.pdf"),
      mail("t3", "中華郵政股份有限公司 <b@example.com>", "網路/語音對帳單(No.100000002)", "01", "x.pdf"),
    ];
    chosen = "three@example.com";
    render(<Host start={none} />);
    await user.click(screen.getByRole("button", { name: "連結 Gmail 信箱" }));
    expect(await screen.findByRole("button", { name: "打開「臺灣銀行存款電子對帳單2026年11月」" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "打開「郵政VISA金融卡對帳單」" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "打開「網路/語音對帳單」" })).toBeInTheDocument();
    expect(screen.getAllByText("郵局")).toHaveLength(2);
    delete boxes["three@example.com"];
  });

  test("asks for the same mailbox again next time, and hides what was dealt with", async () => {
    const user = userEvent.setup();
    render(<Host start={{ mailboxes: [{ email: "one@example.com", done: ["a"] }] }} />);
    await user.click(screen.getByRole("button", { name: "找新的帳單" }));
    expect(await screen.findByText(/沒有還沒處理的銀行帳單/u)).toBeInTheDocument();
    expect(hints).toEqual(["one@example.com"]);
  });

  test("gives the leave back when a mailbox is disconnected", async () => {
    const user = userEvent.setup();
    render(<Host start={{ mailboxes: [{ email: "one@example.com", done: [] }] }} />);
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
    expect(await screen.findByText(/還沒開放使用/u)).toBeInTheDocument();
  });
});

test("the app's own client ID comes from the build, and a secret set by mistake is ignored", () => {
  vi.stubEnv("VITE_GOOGLE_CLIENT_ID", ` ${CLIENT} `);
  expect(appClientId()).toBe(CLIENT);
  vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "GOCSPX-abcdef");
  expect(appClientId()).toBe("");
  vi.unstubAllEnvs();
});
