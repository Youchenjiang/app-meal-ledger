# Import Export Design

## Import Flow

Recommended flow:

1. User chooses import file.
2. App validates file type, size, and encoding.
3. App previews headers.
4. App maps fields using built-in mappings.
5. App validates rows and detects duplicates.
6. App sorts rows into ready, possible duplicate, and needs attention.
7. User creates missing accounts, settles unclear categories, and decides on duplicates; the groups are derived again after each answer.
8. Ready rows create official records through ledger rules in one step, which can be undone.

## Supported Formats

V1 required:

- CSV, UTF-8, UTF-8 with BOM, or Big5

V1 optional:

- `.xlsx` only when a reliable parser is already available

Post-V1:

- provider statement formats
- government invoice sync
- media backup import

## Normalized Columns

The normalized import template supports:

- `date`
- `kind`
- `account`
- `amount`
- `currency`
- `merchant`
- `item_name`
- `category`
- `source`
- `target_account`
- `target_amount`
- `target_currency`
- `fee_account`
- `fee_amount`
- `fee_currency`
- `fee_category`
- `refund_reason`
- `refund_subtype`
- `refund_linked_record_id`
- `refund_linked_record_ids` (`|` separated)
- `tags`
- `event`
- `source_label`
- `notes`

## Review Groups

Import should create review groups rather than immediately writing official records when:

- required fields are missing
- category mapping is ambiguous
- duplicate candidates exist
- currency precision needs review
- row kind cannot be inferred safely

## Export Modes

V1 export modes:

1. Single normalized ledger CSV/JSON.
2. Multi-table spreadsheet-compatible ZIP.

ZIP structure:

```text
manifest.json
ledger/transactions.csv
ledger/transfers.csv
ledger/fund_additions.csv
ledger/refunds.csv
ledger/unresolved_expenses.csv
ledger/adjustments.csv
reports/account_summary.csv
```

`manifest.json` includes schema version, export time, date range, file list, and record counts.

`account_summary.csv` includes account balances and totals by income, expense, refund, transfers, adjustments, and closing balance.

Large ZIP exports expose staged progress in the local UI. The current browser-local implementation yields between preparation and ZIP-building stages; worker-backed generation remains a future optimization.

## Statements From Gmail

The browser asks Google Identity Services for an access token (`gmail.readonly`, the least that can open an attachment). The token lasts about an hour and is not stored, so the user taps again to look later. A lasting connection would need a server that keeps a client secret and refresh tokens, which this app does not have.

The client ID belongs to the app, not to its users. It is public and comes from the build setting `VITE_GOOGLE_CLIENT_ID`, set once by whoever runs the app; see [google-client.md](../../engineering/google-client.md). Without it the app does not offer Gmail. `mealledger.gmail` in local storage holds the connected addresses and the ids of mails already handled. It is not synced or exported.

While the Google project is in testing, only mailboxes added as test users can connect, and Google ends their consent after seven days and then asks again. Anyone can connect once Google has verified the app.

## Boundaries

Clean ledger export is not a full media backup.

Import does not call AI/OCR unless a later feature explicitly adds it.

Import does not overwrite official records destructively.

## References

- [V1 import and export spec](../../v1/import-export-spec.md)
- [Accounting rules](../../v1/accounting-rules.md)
- [Default taxonomy](../default-taxonomy/requirements.md)
- [Schema core design](../schema-core/design.md)
