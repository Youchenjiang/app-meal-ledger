import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, test, vi } from "vitest";
import { LanguageProvider } from "../i18n/react";
import { RecordRepeat, repeatChoicesOf, repeatPatch } from "./RecordRepeat";
import type { EditableRecordFields, LocalLedgerRecord } from "./records";

const recordOf = (fields: Partial<LocalLedgerRecord>) => ({
  id: "r1", kind: "expense", currency: "TWD", amount: "300", localDate: "2026-12-01",
  recurrenceChoice: "current-cycle-only", recurrenceAmountMode: "fixed", recurrenceStatus: "inactive", ...fields,
}) as LocalLedgerRecord;

describe("what a changed repeat writes to the entry", () => {
  const rent = recordOf({ recurrenceChoice: "prompt-next-cycle", recurrenceStatus: "active" });

  test("is nothing while it stays as it was", () => {
    expect(repeatPatch(rent, repeatChoicesOf(rent), true)).toEqual({});
    expect(repeatPatch(recordOf({}), repeatChoicesOf(recordOf({})), true)).toEqual({});
  });

  test("starts, changes, and stops the repeat", () => {
    expect(repeatPatch(recordOf({}), { choice: "prompt-next-cycle", amountMode: "fixed", every: "month" }, true)).toMatchObject({ recurrenceStatus: "active", repeatEvery: "month" });
    expect(repeatPatch(rent, { ...repeatChoicesOf(rent), every: "year" }, true)).toMatchObject({ recurrenceStatus: "active", repeatEvery: "year" });
    expect(repeatPatch(rent, { ...repeatChoicesOf(rent), choice: "current-cycle-only" }, true)).toMatchObject({ recurrenceStatus: "inactive" });
  });

  test("starts a stopped one again only when its settings were opened", () => {
    const stopped = recordOf({ recurrenceChoice: "prompt-next-cycle", recurrenceStatus: "cancelled" });
    expect(repeatPatch(stopped, repeatChoicesOf(stopped), false)).toEqual({});
    expect(repeatPatch(stopped, repeatChoicesOf(stopped), true)).toMatchObject({ recurrenceStatus: "active" });
  });

  test("never touches a kind that cannot come back", () => {
    expect(repeatPatch(recordOf({ kind: "refund" }), { choice: "prompt-next-cycle", amountMode: "fixed", every: "month" }, true)).toEqual({});
  });
});

describe("the repeat of an entry in its editor", () => {
  function Editor({ record, amount = record.amount, onUpdate }: { record: LocalLedgerRecord; amount?: string; onUpdate?: (patch: Partial<EditableRecordFields>) => void }) {
    const [value, setValue] = useState(() => repeatChoicesOf(record));
    const [open, setOpen] = useState(false);
    return (
      <LanguageProvider>
        <RecordRepeat record={record} amount={amount} localDate={record.localDate} value={value} onChange={(changes) => setValue((current) => ({ ...current, ...changes }))} open={open} onOpen={setOpen} onUpdate={onUpdate} />
        <output data-testid="value">{JSON.stringify(value)}</output>
      </LanguageProvider>
    );
  }
  const value = () => JSON.parse(screen.getByTestId("value").textContent ?? "") as Record<string, string>;

  test("starts with asking first, and closing it takes the choice back", () => {
    render(<Editor record={recordOf({})} />);
    fireEvent.click(screen.getByRole("button"));
    expect(value().choice).toBe("prompt-next-cycle");
    fireEvent.click(screen.getByRole("button"));
    expect(value().choice).toBe("current-cycle-only");
  });

  test("asks first once the amount changes from time to time", () => {
    render(<Editor record={recordOf({ recurrenceChoice: "auto-record-next-cycle", recurrenceStatus: "active" })} onUpdate={vi.fn()} />);
    fireEvent.click(screen.getAllByRole("button")[2]);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(value()).toMatchObject({ choice: "prompt-next-cycle", amountMode: "variable" });
  });

  test("pauses and goes on from the summary", () => {
    const onUpdate = vi.fn();
    const { rerender } = render(<Editor record={recordOf({ recurrenceChoice: "prompt-next-cycle", recurrenceStatus: "active" })} onUpdate={onUpdate} />);
    fireEvent.click(screen.getAllByRole("button")[0]);
    expect(onUpdate).toHaveBeenLastCalledWith({ recurrenceStatus: "paused" });
    rerender(<Editor record={recordOf({ recurrenceChoice: "prompt-next-cycle", recurrenceStatus: "paused" })} onUpdate={onUpdate} />);
    fireEvent.click(screen.getAllByRole("button")[0]);
    expect(onUpdate).toHaveBeenLastCalledWith({ recurrenceStatus: "active" });
  });

  test("shows nothing for a kind that cannot come back", () => {
    render(<Editor record={recordOf({ kind: "adjustment" })} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
