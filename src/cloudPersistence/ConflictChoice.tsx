import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/react";
import { formatAmountString } from "../manualLedger/money";
import { recordTitle } from "../manualLedger/recordDisplay";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { recordDifferences, type CloudVersion, type RecordDifference } from "./conflicts";

const fieldKeys = {
  state: "conflict.state",
  date: "field.date",
  amount: "field.amount",
  account: "field.account",
  category: "field.category",
  merchantOrSource: "field.merchantOrSource",
  itemName: "field.itemName",
  reason: "field.reason",
  note: "field.note",
  event: "conflict.event",
  tags: "conflict.tags",
} as const satisfies Record<RecordDifference["field"], string>;

/** One entry changed on two devices: what differs, and which side to keep. */
export function ConflictChoice({ record, readCloud, onKeep }: Readonly<{
  record: LocalLedgerRecord;
  readCloud: (record: LocalLedgerRecord) => Promise<CloudVersion | null>;
  onKeep: (side: "device" | "cloud", cloud: CloudVersion) => void;
}>) {
  const { t } = useI18n();
  const [cloud, setCloud] = useState<CloudVersion | "reading" | "failed">("reading");
  const [attempt, setAttempt] = useState(0);

  // Read once when it opens and once per retry, not whenever the page behind it changes.
  const read = useRef(() => readCloud(record));
  useEffect(() => {
    let open = true;
    read.current()
      .then((found) => { if (open) setCloud(found ?? "failed"); })
      .catch(() => { if (open) setCloud("failed"); });
    return () => { open = false; };
  }, [attempt]);

  if (cloud === "reading") return <output className="field-help">{t("conflict.reading")}</output>;
  if (cloud === "failed") {
    return (
      <div className="conflict-choice">
        <p className="field-help" role="alert">{t("conflict.failed")}</p>
        <button className="secondary-action" type="button" onClick={() => { setCloud("reading"); setAttempt((count) => count + 1); }}>{t("status.retrySync")}</button>
      </div>
    );
  }

  const differences = recordDifferences(
    record,
    cloud.record,
    (item) => formatAmountString(item.amount, item.currency),
    (item) => t(item.recordState === "voided" ? "conflict.removed" : "conflict.kept"),
  );
  return (
    <div className="conflict-choice">
      <p className="field-help">{t(differences.length > 0 ? "conflict.help" : "conflict.same", { name: recordTitle(record) })}</p>
      {differences.length > 0 ? (
        <table>
          <thead><tr><td /><th scope="col">{t("conflict.device")}</th><th scope="col">{t("conflict.cloud")}</th></tr></thead>
          <tbody>
            {differences.map(({ field, device, cloud: other }) => (
              <tr key={field}>
                <th scope="row">{t(fieldKeys[field])}</th>
                <td>{device || t("conflict.blank")}</td>
                <td>{other || t("conflict.blank")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <div className="record-dialog-actions">
        {differences.length > 0 ? <button className="secondary-action" type="button" onClick={() => onKeep("device", cloud)}>{t("conflict.keepDevice")}</button> : null}
        <button className={differences.length > 0 ? "secondary-action" : "primary-action"} type="button" onClick={() => onKeep("cloud", cloud)}>{t(differences.length > 0 ? "conflict.keepCloud" : "common.confirm")}</button>
      </div>
    </div>
  );
}
