import { act, render, screen, within } from "@testing-library/react";
import { alreadyRegisteredMessage } from "./auth/authActions";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

function createAuthMock() {
  return {
    getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    setSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: "remote-user" } } }, error: null }),
    signInWithPassword: vi.fn().mockResolvedValue({ data: { session: { user: { id: "remote-user" } } }, error: null }),
    signUp: vi.fn(),
    resetPasswordForEmail: vi.fn(),
    updateUser: vi.fn(),
    signInWithOAuth: vi.fn(),
    linkIdentity: vi.fn().mockResolvedValue({ error: null }),
    unlinkIdentity: vi.fn().mockResolvedValue({ error: null }),
    signOut: vi.fn().mockResolvedValue({ error: null }),
    verifyOtp: vi.fn(),
  };
}

async function renderRemoteApp(authMock = createAuthMock(), cloud: object = {}) {
  vi.resetModules();
  vi.doMock("./lib/supabase", () => ({
    isLocalDevelopmentMode: false,
    isSupabaseConfigured: true,
    supabase: { auth: authMock, ...cloud },
    authRedirectBaseUrl: "",
  }));
  // Imported from the same (reset) module registry as App so the i18n
  // context is shared; a static import would reference a different module
  // instance after vi.resetModules and break useI18n.
  const { App } = await import("./App");
  const { LanguageProvider } = await import("./i18n/react");
  return { authMock, view: render(<LanguageProvider><App /></LanguageProvider>) };
}

// A cloud that hands out the given rows and takes every write.
function cloudWith(tables: Record<string, unknown[]>) {
  const from = (table: string) => {
    const query = {
      order: () => query,
      range: () => Promise.resolve({ data: tables[table] ?? [], error: null }),
      eq: () => query,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
    };
    const saved = Promise.resolve({ data: [], error: null });
    return { select: () => query, upsert: () => Object.assign(saved, { select: () => saved }) };
  };
  return { from };
}

async function openAccountPage(user: ReturnType<typeof userEvent.setup>) {
  // /account merged into Settings: the 登入 section is the default tab, so
  // opening 設定 lands directly on the account content (settings spec).
  await user.click(screen.getByRole("button", { name: "設定" }));
}

// renderRemoteApp() resets the module registry and re-imports the whole App
// graph, so the first test in this file spends its budget on module evaluation
// before it can assert anything. That cost tracks the size of the app and had
// grown past the default 5s budget, which reported a slow cold start as a
// failing assertion. The budget is raised for this file rather than globally,
// so a genuinely hung render elsewhere still fails on the default.
describe("app auth boundary", { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.stubGlobal("scrollTo", vi.fn());
    vi.stubGlobal("crypto", { randomUUID: vi.fn(() => "local-id") });
    window.localStorage.clear();
    window.history.pushState(null, "", "/");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  test("opens the local workspace without a sign-in gate", async () => {
    await renderRemoteApp();

    expect(await screen.findByRole("heading", { name: "概覽" })).toBeInTheDocument();
    expect(screen.queryByLabelText("帳戶名稱")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /open workspace/i })).not.toBeInTheDocument();
  });

  test("opens the 登入 section from Settings with password and provider sign-in", async () => {
    const user = userEvent.setup();
    const { authMock } = await renderRemoteApp();

    await openAccountPage(user);
    expect(screen.getByRole("heading", { name: "雲端備份" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/settings");
    expect(screen.getByLabelText("電子郵件")).toBeInTheDocument();
    expect(screen.getByLabelText("密碼")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "繼續" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "使用 Google 繼續" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "使用 Facebook 繼續" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "忘記密碼？" })).toBeInTheDocument();
    // One tap comes before the form.
    expect(screen.getByRole("button", { name: "使用 Google 繼續" }).compareDocumentPosition(screen.getByLabelText("電子郵件")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.type(screen.getByLabelText("電子郵件"), "user@example.com");
    await user.type(screen.getByLabelText("密碼"), "secret");
    await user.click(screen.getByRole("button", { name: "繼續" }));

    expect(authMock.signInWithPassword).toHaveBeenCalledWith({ email: "user@example.com", password: "secret" });
    expect(await screen.findByText("已同步")).toBeInTheDocument();
  });

  test("confirms local data handoff from the dedicated account route", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("mealledger.manual-ledger.accounts", JSON.stringify([{ id: "cash", name: "現金", currency: "TWD" }]));
    await renderRemoteApp();

    await openAccountPage(user);
    await user.type(screen.getByLabelText("電子郵件"), "user@example.com");
    await user.type(screen.getByLabelText("密碼"), "secret");
    await user.click(screen.getByRole("button", { name: "繼續" }));
    expect(await screen.findByRole("button", { name: "放進這個帳號" })).toBeInTheDocument();
    expect(screen.getByLabelText("這台裝置上的資料")).toHaveTextContent("帳戶1記錄0草稿0餐點0照片0");

    await user.click(screen.getByRole("button", { name: "放進這個帳號" }));
    expect(await screen.findByRole("button", { name: /拿回/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "放進這個帳號" })).not.toBeInTheDocument();
  });

  test("a new phone brings the entries back after signing in", async () => {
    const tables: Record<string, unknown[]> = {
      accounts: [{ id: "a1", name: "現金", currency: "TWD", account_type: "cash", allow_negative_balance: true }],
      ledger_records: [{
        id: "10000000-0000-4000-8000-000000000001", kind: "expense", record_state: "active", local_date: "2026-12-26", time_precision: "day", account_id: "a1",
        amount_minor: 120, currency: "TWD", merchant_text: "麵店", item_name: "牛肉麵", version: 1, created_at: "2026-12-26T01:00:00Z", updated_at: "2026-12-26T01:00:00Z",
      }],
    };
    const user = userEvent.setup();
    await renderRemoteApp(createAuthMock(), cloudWith(tables));

    await user.click(await screen.findByRole("button", { name: "以前備份過？登入把記錄拿回來" }));
    await user.type(screen.getByLabelText("電子郵件"), "user@example.com");
    await user.type(screen.getByLabelText("密碼"), "secret");
    await user.click(screen.getByRole("button", { name: "繼續" }));

    expect(await screen.findByText(/拿回 1 筆記錄了。/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "拿回記錄" }));
    expect(await screen.findByText("雲端的記錄，這台都有了。")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "明細" }));
    expect(await screen.findByText("牛肉麵")).toBeInTheDocument();
  });

  test("a device with entries of its own says what the cloud holds, and adds it only when asked", async () => {
    const row = (id: number, item: string) => ({
      id: `10000000-0000-4000-8000-00000000000${id}`, kind: "expense", record_state: "active", local_date: "2026-12-26", time_precision: "day", account_id: "a1",
      amount_minor: 120, currency: "TWD", merchant_text: "", item_name: item, version: 1, created_at: "2026-12-26T01:00:00Z", updated_at: "2026-12-26T01:00:00Z",
    });
    const tables = { accounts: [{ id: "a1", name: "現金", currency: "TWD", account_type: "cash", allow_negative_balance: true }], ledger_records: [row(1, "牛肉麵")] };
    const records = () => JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]") as { itemName: string }[];
    const user = userEvent.setup();
    const signIn = async () => {
      await openAccountPage(user);
      await user.type(screen.getByLabelText("電子郵件"), "user@example.com");
      await user.type(screen.getByLabelText("密碼"), "secret");
      await user.click(screen.getByRole("button", { name: "繼續" }));
    };
    // The first phone's entry, as another device would have it before signing in.
    const { view } = await renderRemoteApp(createAuthMock(), cloudWith(tables));
    await signIn();
    await screen.findByText(/拿回 1 筆記錄了。/);
    view.unmount();
    window.localStorage.setItem("mealledger.local-data-owner", "local-user");

    await renderRemoteApp(createAuthMock(), cloudWith({ ...tables, ledger_records: [row(1, "牛肉麵"), row(2, "咖啡")] }));
    await signIn();
    await user.click(await screen.findByRole("button", { name: "放進這個帳號" }));
    expect(await screen.findByText(/雲端有 1 筆這台沒有的記錄/)).toBeInTheDocument();
    expect(records()).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "拿回記錄" }));
    expect(await screen.findByText(/拿回 1 筆記錄了。/)).toBeInTheDocument();
    expect(records().map(({ itemName }) => itemName).sort()).toEqual(["咖啡", "牛肉麵"].sort());
  });

  test("an entry changed on two devices is settled by choosing a side", async () => {
    const id = "10000000-0000-4000-8000-000000000001";
    const row = {
      id, kind: "expense", record_state: "active", local_date: "2026-12-26", time_precision: "day", account_id: "a1",
      amount_minor: 150, currency: "TWD", merchant_text: "麵店", item_name: "牛肉麵", version: 2, created_at: "2026-12-26T01:00:00Z", updated_at: "2026-12-26T01:00:00Z",
    };
    const user = userEvent.setup();
    const tables = { accounts: [{ id: "a1", name: "現金", currency: "TWD" }], ledger_records: [row] };
    const first = await renderRemoteApp(createAuthMock(), cloudWith(tables));
    await user.click(await screen.findByRole("button", { name: "以前備份過？登入把記錄拿回來" }));
    await user.type(screen.getByLabelText("電子郵件"), "user@example.com");
    await user.type(screen.getByLabelText("密碼"), "secret");
    await user.click(screen.getByRole("button", { name: "繼續" }));
    await screen.findByText(/拿回 1 筆記錄了。/);
    first.view.unmount();

    // The same entry, as another device left it, with this one refused.
    const records = JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]");
    const queue = [{ id: "q", target: "record", targetId: id, actionType: "record-bundle", idempotencyKey: records[0].idempotencyKey, requestHash: `${id}:3:t`, state: "conflict", attempts: 1, nextAttemptAt: null, lastError: "", createdAt: "t", updatedAt: "t" }];
    window.localStorage.setItem("mealledger.manual-ledger.records", JSON.stringify(records.map((record: object) => ({ ...record, amount: "120", version: 3, updatedAt: "t", status: "local-only" }))));
    window.localStorage.setItem("mealledger.cloud-sync.queue", JSON.stringify(queue));
    window.history.pushState(null, "", "/");
    const auth = createAuthMock();
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: "remote-user" } } }, error: null });
    await renderRemoteApp(auth, cloudWith(tables));

    // Nothing can be sent until the user chooses, so the app rests meanwhile.
    const dialogButton = await screen.findByRole("button", { name: "看哪裡不一樣" });
    const writes = vi.spyOn(window.localStorage, "setItem");
    await act(() => new Promise((resolve) => { window.setTimeout(resolve, 200); }));
    expect(writes.mock.calls.length).toBeLessThan(5);

    await user.click(dialogButton);
    const dialog = screen.getByRole("dialog", { name: "兩邊不一樣" });
    const amounts = await within(dialog).findByRole("row", { name: /金額/ });
    expect(amounts).toHaveTextContent("金額$120$150");
    await user.click(within(dialog).getByRole("button", { name: "留雲端的" }));

    expect(screen.queryByRole("button", { name: "看哪裡不一樣" })).not.toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("mealledger.manual-ledger.records") ?? "[]")).toMatchObject([{ id, amount: "150", status: "synced" }]);
  });

  test("links and unlinks provider identities from the signed-in account", async () => {
    const user = userEvent.setup();
    const authMock = createAuthMock();
    authMock.signInWithPassword = vi.fn().mockResolvedValue({
      data: {
        session: {
          user: {
            id: "remote-user",
            identities: [
              { id: "email-1", user_id: "remote-user", identity_id: "email-1", provider: "email" },
              { id: "google-1", user_id: "remote-user", identity_id: "google-1", provider: "google" },
            ],
          },
        },
      },
      error: null,
    });
    await renderRemoteApp(authMock);

    await openAccountPage(user);
    await user.type(screen.getByLabelText("電子郵件"), "user@example.com");
    await user.type(screen.getByLabelText("密碼"), "secret");
    await user.click(screen.getByRole("button", { name: "繼續" }));
    await screen.findByText("已同步");

    const methods = screen.getByRole("group", { name: "登入方式" });
    expect(within(methods).getByText("電子郵件與密碼")).toBeInTheDocument();
    expect(within(methods).getByText("主要")).toBeInTheDocument();
    expect(within(methods).getByRole("button", { name: "解除連結" })).toBeInTheDocument();
    expect(within(methods).getByRole("button", { name: "連結 Facebook" })).toBeInTheDocument();

    await user.click(within(methods).getByRole("button", { name: "解除連結" }));
    expect(authMock.unlinkIdentity).toHaveBeenCalledWith({ id: "google-1", user_id: "remote-user", identity_id: "google-1", provider: "google" });

    await user.click(within(methods).getByRole("button", { name: "連結 Facebook" }));
    expect(authMock.linkIdentity).toHaveBeenCalledWith({ provider: "facebook", options: { redirectTo: `${window.location.origin}/account` } });
  });

  test("offers someone signed in with Google, once, to find statements in that mailbox", async () => {
    const user = userEvent.setup();
    const authMock = createAuthMock();
    const session = { user: { id: "remote-user", identities: [{ id: "g", user_id: "remote-user", identity_id: "g", provider: "google", identity_data: { email: "me@example.com" } }] } };
    authMock.getSession = vi.fn().mockResolvedValue({ data: { session }, error: null });
    const { view } = await renderRemoteApp(authMock);

    await openAccountPage(user);
    expect(await screen.findByText(/me@example\.com/u)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "去找帳單" }));
    expect(screen.getByRole("button", { name: "找 me@example.com 裡的帳單" })).toBeInTheDocument();
    expect(authMock.signInWithOAuth).not.toHaveBeenCalled();

    view.unmount();
    window.history.pushState(null, "", "/");
    await renderRemoteApp(authMock);
    await openAccountPage(user);
    await screen.findByRole("group", { name: "登入方式" });
    expect(screen.queryByRole("button", { name: "去找帳單" })).toBeNull();
  });

  test("sets a new password from a recovery session", async () => {
    const user = userEvent.setup();
    let authListener: (_event: string, session: unknown) => void = () => undefined;
    const authMock = createAuthMock();
    authMock.updateUser = vi.fn().mockResolvedValue({ error: null });
    authMock.onAuthStateChange.mockImplementation((listener) => {
      authListener = listener;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    await renderRemoteApp(authMock);

    await openAccountPage(user);
    act(() => authListener("PASSWORD_RECOVERY", { user: { id: "remote-user" } }));

    expect(screen.getByLabelText("新密碼")).toBeInTheDocument();
    await user.type(screen.getByLabelText("新密碼"), "new-secret");
    await user.click(screen.getByRole("button", { name: "設定新密碼" }));

    expect(authMock.updateUser).toHaveBeenCalledWith({ password: "new-secret" });
    expect(await screen.findByText("已同步")).toBeInTheDocument();
  });

  test("lands a password-recovery link on the new-password form instead of signing in", async () => {
    const user = userEvent.setup();
    const authMock = createAuthMock();
    authMock.updateUser = vi.fn().mockResolvedValue({ error: null });

    window.history.pushState(null, "", "/account#access_token=access&refresh_token=refresh&type=recovery");
    await renderRemoteApp(authMock);

    expect(authMock.setSession).toHaveBeenCalledWith({ access_token: "access", refresh_token: "refresh" });
    expect(await screen.findByLabelText("新密碼")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "設定新密碼" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "放進這個帳號" })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("新密碼"), "new-secret");
    await user.click(screen.getByRole("button", { name: "設定新密碼" }));

    expect(authMock.updateUser).toHaveBeenCalledWith({ password: "new-secret" });
    expect(await screen.findByText("已同步")).toBeInTheDocument();
  });

  test("reveals and masks the sign-in password with the visibility toggle", async () => {
    const user = userEvent.setup();
    await renderRemoteApp();

    await openAccountPage(user);

    const passwordInput = screen.getByLabelText("密碼");
    expect(passwordInput).toHaveAttribute("type", "password");
    await user.type(passwordInput, "secret");

    await user.click(screen.getByRole("button", { name: "顯示密碼" }));
    expect(screen.getByLabelText("密碼")).toHaveAttribute("type", "text");
    expect(screen.getByLabelText("密碼")).toHaveValue("secret");
    expect(screen.getByRole("button", { name: "隱藏密碼" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "隱藏密碼" }));
    expect(screen.getByLabelText("密碼")).toHaveAttribute("type", "password");
    expect(screen.getByLabelText("密碼")).toHaveValue("secret");
  });

  test("reveals and masks the new password field during recovery", async () => {
    const user = userEvent.setup();
    let authListener: (_event: string, session: unknown) => void = () => undefined;
    const authMock = createAuthMock();
    authMock.onAuthStateChange.mockImplementation((listener) => {
      authListener = listener;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    await renderRemoteApp(authMock);

    await openAccountPage(user);
    act(() => authListener("PASSWORD_RECOVERY", { user: { id: "remote-user" } }));

    const newPasswordInput = screen.getByLabelText("新密碼");
    expect(newPasswordInput).toHaveAttribute("type", "password");
    await user.type(newPasswordInput, "new-secret");

    await user.click(screen.getByRole("button", { name: "顯示密碼" }));
    expect(screen.getByLabelText("新密碼")).toHaveAttribute("type", "text");
    expect(screen.getByLabelText("新密碼")).toHaveValue("new-secret");
    expect(screen.getByRole("button", { name: "隱藏密碼" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "隱藏密碼" }));
    expect(screen.getByLabelText("新密碼")).toHaveAttribute("type", "password");
    expect(screen.getByLabelText("新密碼")).toHaveValue("new-secret");
  });

  test("switches to a dedicated sign-up view and creates an account", async () => {
    const user = userEvent.setup();
    const { authMock } = await renderRemoteApp();
    authMock.signUp = vi.fn().mockResolvedValue({ data: { session: { user: { id: "new-user" } } }, error: null });

    await openAccountPage(user);
    await user.click(screen.getByRole("radio", { name: "註冊" }));

    expect(screen.getByLabelText("確認密碼")).toBeInTheDocument();
    await user.type(screen.getByLabelText("電子郵件"), "new@example.com");
    await user.type(screen.getByLabelText("密碼"), "secret");
    await user.type(screen.getByLabelText("確認密碼"), "secret");
    await user.click(screen.getByRole("button", { name: "註冊" }));

    expect(authMock.signUp).toHaveBeenCalledWith({ email: "new@example.com", password: "secret" });
  });

  test("lands a duplicate sign-up on the sign-in view with the email kept", async () => {
    const user = userEvent.setup();
    const { authMock } = await renderRemoteApp();
    authMock.signUp = vi.fn().mockResolvedValue({ data: null, error: new Error("User already registered") });

    await openAccountPage(user);
    await user.click(screen.getByRole("radio", { name: "註冊" }));
    await user.type(screen.getByLabelText("電子郵件"), "dup@example.com");
    await user.type(screen.getByLabelText("密碼"), "secret");
    await user.type(screen.getByLabelText("確認密碼"), "secret");
    await user.click(screen.getByRole("button", { name: "註冊" }));

    expect(authMock.signUp).toHaveBeenCalledWith({ email: "dup@example.com", password: "secret" });
    expect(await screen.findByText(alreadyRegisteredMessage())).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "登入" })).toBeChecked();
    expect(screen.getByLabelText("電子郵件")).toHaveValue("dup@example.com");
  });

  test("rejects mismatched passwords before calling Supabase", async () => {
    const user = userEvent.setup();
    const { authMock } = await renderRemoteApp();

    await openAccountPage(user);
    await user.click(screen.getByRole("radio", { name: "註冊" }));
    await user.type(screen.getByLabelText("電子郵件"), "new@example.com");
    await user.type(screen.getByLabelText("密碼"), "secret");
    await user.type(screen.getByLabelText("確認密碼"), "different");
    await user.click(screen.getByRole("button", { name: "註冊" }));

    expect(screen.getByRole("alert")).toHaveTextContent("兩次輸入的密碼不一致。");
    expect(authMock.signUp).not.toHaveBeenCalled();
  });

  test("opens a dedicated forgot-password view and sends the reset link", async () => {
    const user = userEvent.setup();
    const { authMock } = await renderRemoteApp();
    authMock.resetPasswordForEmail = vi.fn().mockResolvedValue({ error: null });

    await openAccountPage(user);
    await user.click(screen.getByRole("button", { name: "忘記密碼？" }));

    expect(screen.getByRole("button", { name: "寄送重設連結" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("電子郵件"), "user@example.com");
    await user.click(screen.getByRole("button", { name: "寄送重設連結" }));

    expect(authMock.resetPasswordForEmail).toHaveBeenCalledWith("user@example.com", expect.anything());
    expect(await screen.findByText("重設密碼的連結已寄出，請檢查電子郵件。")).toBeInTheDocument();
  });

  test("finishes password recovery from a reset link pasted into the forgot-password view", async () => {
    const user = userEvent.setup();
    const authMock = createAuthMock();
    authMock.updateUser = vi.fn().mockResolvedValue({ error: null });

    await renderRemoteApp(authMock);
    await openAccountPage(user);
    await user.click(screen.getByRole("button", { name: "忘記密碼？" }));

    // The paste-a-link rescue stays collapsed by default (progressive
    // disclosure) so it does not compete with the primary reset action.
    expect(screen.queryByLabelText("重設連結")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /在此貼上/ }));
    expect(screen.getByLabelText("重設連結")).toBeInTheDocument();
    await user.type(screen.getByLabelText("重設連結"), "https://app.test/account#access_token=access&refresh_token=refresh&type=recovery");
    await user.click(screen.getByRole("button", { name: "使用重設連結" }));

    expect(authMock.setSession).toHaveBeenCalledWith({ access_token: "access", refresh_token: "refresh" });
    expect(await screen.findByLabelText("新密碼")).toBeInTheDocument();

    await user.type(screen.getByLabelText("新密碼"), "new-secret");
    await user.click(screen.getByRole("button", { name: "設定新密碼" }));

    expect(authMock.updateUser).toHaveBeenCalledWith({ password: "new-secret" });
    expect(await screen.findByText("已同步")).toBeInTheDocument();
  });

  test("finishes password recovery from a pasted PKCE token_hash reset link", async () => {
    const user = userEvent.setup();
    const authMock = createAuthMock();
    authMock.verifyOtp = vi.fn().mockResolvedValue({ data: { session: { user: { id: "remote-user" } } }, error: null });
    authMock.updateUser = vi.fn().mockResolvedValue({ error: null });

    await renderRemoteApp(authMock);
    await openAccountPage(user);
    await user.click(screen.getByRole("button", { name: "忘記密碼？" }));

    await user.click(screen.getByRole("button", { name: /在此貼上/ }));
    await user.type(screen.getByLabelText("重設連結"), "https://app.test/account?token_hash=pkce-hash&type=recovery");
    await user.click(screen.getByRole("button", { name: "使用重設連結" }));

    expect(authMock.verifyOtp).toHaveBeenCalledWith({ type: "recovery", token_hash: "pkce-hash" });
    expect(await screen.findByLabelText("新密碼")).toBeInTheDocument();
  });
});
