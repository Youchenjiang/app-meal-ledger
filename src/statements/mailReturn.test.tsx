import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { LanguageProvider } from "../i18n/react";
import { openStatement } from "./readPdf";
import { StatementImport } from "./StatementImport";

vi.mock("./readPdf", () => ({ openStatement: vi.fn() }));
// A list that remembers it was looked up, as the real one does.
vi.mock("../gmail/MailStatements", () => ({
  MailStatements: ({ onOpen }: { onOpen: (file: object) => void }) => {
    const [looked, setLooked] = useState(false);
    return looked
      ? <button type="button" onClick={() => onOpen({ name: "bill.pdf", bytes: new Uint8Array(), mail: { email: "made-up@example.com", key: "m1" } })}>打開那一份</button>
      : <button type="button" onClick={() => setLooked(true)}>找帳單</button>;
  },
}));

const lines = [["日期", "摘要", "支出"], ["115/11/03", "全聯", "350"]].map((cells, row) => ({
  page: 1, top: 50 + row * 20, height: 10, cells: cells.map((text, index) => ({ text, left: 40 + index * 100, right: 40 + index * 100 + text.length * 8 })),
}));

test("comes back from a statement to the list it was found in, and tries the password again", async () => {
  vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "1-a.apps.googleusercontent.com");
  vi.mocked(openStatement).mockImplementation(async (_, password) => password === "SECRET99" ? { kind: "lines", lines } : { kind: "password", wrong: Boolean(password) });
  const user = userEvent.setup();
  render(<LanguageProvider><StatementImport accounts={[]} records={[]} categories={[]} onAddAccount={vi.fn()} onImport={vi.fn()} onUndoImport={vi.fn()} onMoveStart={vi.fn()} onOpenLedger={vi.fn()} /></LanguageProvider>);

  await user.click(screen.getByRole("button", { name: "找帳單" }));
  await user.click(screen.getByRole("button", { name: "打開那一份" }));
  await user.type(await screen.findByLabelText("「bill.pdf」有密碼"), "secret99");
  await user.click(screen.getByRole("button", { name: "打開" }));
  await user.click(await screen.findByRole("button", { name: "回到信箱的帳單" }));

  await user.click(screen.getByRole("button", { name: "打開那一份" }));
  expect(await screen.findByRole("button", { name: "回到信箱的帳單" })).toBeInTheDocument();
  expect(screen.queryByLabelText("「bill.pdf」有密碼")).toBeNull();
});
