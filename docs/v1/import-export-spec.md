# MealLedger V1 Import And Export Spec

This document defines the first implementable import and export behavior. It keeps V1 focused on ledger migration and clean export, while leaving official cloud invoice and bank API sync for later phases.

This file is the canonical V1 import/export policy. Feature-level specs under `docs/specs/import-export/` translate these rules into requirements, design, tasks, and tests for implementation; they should not redefine conflicting behavior.

## V1 Import Scope

V1 must support CSV import. CSV files should be UTF-8, UTF-8 with BOM, or Big5 (what Excel saves on a Traditional Chinese Windows), comma-delimited, and use one header row. Bytes are read as UTF-8 first and as Big5 only when they are not valid UTF-8.

V1 may support `.xlsx` only if the implementation already includes a reliable parser. If not, `.xlsx` remains post-V1 and the UI should ask users to export CSV from their spreadsheet tool.

Accepted date formats are `YYYY-MM-DD` and `YYYY/MM/DD`. Imported records should be normalized to ISO `YYYY-MM-DD`.

Amounts are interpreted according to the target account currency precision. Currency is optional when an account is selected and defaults to that account's currency.

## Import Templates

The normalized ledger CSV template should support these columns:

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
- `tags`
- `event`
- `source_label`
- `notes`

The spreadsheet-style import path may also accept separated tables for expenses, income, transfers, fund additions, refunds, unresolved expenses, and adjustments.

V1 should provide a default mapping for the user's existing spreadsheet headers, including `日期`, `帳戶`, `金額`, `來源`, `店家`, `名稱`, `種類`, `原帳戶`, and `後帳戶`.

For the existing expense layout, `種類` maps to the expense `category`, while transaction kind maps from `kind` or `類型`. Transfer `原帳戶` and `後帳戶` map to the source and target account fields.

`kind` accepts the exported names and the Chinese names `支出`, `收入`, `轉帳`, `退款`, `初始資金`, `餘額調整`, and `缺漏支出`. A row without a kind is a `transfer` when it names a target account, and an `expense` when it names a merchant or item and no source. The review asks once whether the remaining rows without a kind are all spending or all income.

A missing merchant or item name on an expense is recorded as 不詳, the same as in manual entry.

A clean export writes whether an entry carries a running or paused repeat (`recurrence_status`), its day (`recurrence_day`), when it comes back (`recurrence_next`), and `recurrence_every` (`week`, `two-months`, `quarter`, `half-year`, or `year`; empty means every month). An import brings that repeat along, so a user can move to another device. A file without `recurrence_status` brings none, and neither does an entry whose repeat the ledger already has. A due day that passed since the export is asked about once instead of filled in.

The same button takes an `.xlsx` file, which is opened in the browser and never sent anywhere. Sheets with the same columns are read as one; an old `.xls` or a file with a password has to be saved again first. A sheet from another app is read as well. Its columns go by more names (`交易日期`, `付款方式`, `項目`, `類別`, `子分類`, and others listed in `src/importExport/mapping.ts`), money out and money in may stand in two columns, and a minus sign may mark spending. Lines above the column names are passed over, dates may carry a time or a 民國 year, and an account that only money came into is that income's account. Rows that name no account are asked about once. A row without a category gets one from its words, or `其他`.

Accounts the file names but the user does not have are listed once each, with a button that creates the account. Creating it re-validates every row that was waiting for it.

Saving custom import mappings is post-V1 unless it is simple to keep as local browser preference.

Multi-value import fields such as `tags` should use `|` as the default separator. Import should trim whitespace, drop empty values, and remove duplicates while preserving the first seen order.

For same-currency transfers, `target_amount` may be empty and should default to `amount`. For cross-currency transfers, `amount`, `currency`, `target_amount`, and `target_currency` are required.

Transfer fee columns are optional. When provided, the importer should create a separate fee `expense` linked to the imported transfer. This preserves normalized ledger records while still allowing a one-row spreadsheet import.

## Legacy Classification Mapping

Old labels should map through taxonomy aliases first. Clear labels can be mapped automatically; ambiguous labels should enter review.

`特殊`, `0`, and `?` must not silently map to final categories. The review asks once per label and applies the answer to every row that uses it. A label that is already one of the user's own categories is not asked about.

Legacy source labels should be preserved in `source_label` for audit and later cleanup.

## Import Deduplication

Idempotency keys prevent retry duplicates for the same import action.

V1 should also warn about business duplicates inside the import batch and against existing records. The first heuristic is:

- same date
- same account
- same amount
- same merchant, item name, or source label when available

Transfers should use a transfer-specific duplicate heuristic:

- same date
- same source account
- same target account
- same source amount
- same target amount when present
- same source label when present

Fund additions should compare date, account, amount, source, and source label.

Adjustments should compare date or period, account, amount, reason, and source label.

Refunds should compare date, account, amount, linked expense ids when present, merchant or source label, and refund subtype.

A clean export lists a transfer fee both on the transfer and as its own expense. The expense row counts as a duplicate of the transfer row, because importing the transfer writes the fee.

A row whose exported `id` belongs to an entry already in the ledger is also a duplicate, even when the entry was edited after the export. The ledger keeps the id each imported entry had in its file (`importedFromId`, local only), so later files can refer to it. Ids shorter than 16 characters are treated as row numbers and only connect rows inside one file.

An import writes new record ids. The linked expense ids of a refund are rewritten to the expense in the same file, to the entry its row duplicates, or to one an earlier file brought in. A link to an expense that is in none of these is dropped and the review says how many refunds are affected; a payback waits in the rows that need attention, because it cannot be saved without its expense.

Duplicate handling options are leaving the row out, importing it as a separate entry, or keeping it as a draft. Rows that are ready are imported together with one action, which can be undone. V1 must not destructively overwrite official records during import.

## Import Limits

V1 CSV import should allow up to 5,000 rows per batch.

V1 CSV files should be limited to 10 MB. File encoding, header shape, row width, and limits must be validated before any draft or official ledger record is created.

V1 scan or media batch import should allow up to 20 files, 10 MB per file, and 100 MB per batch.

When a batch exceeds the limit, the UI should ask the user to split the file or import in smaller batches. The system should fail before partial processing when the batch is clearly over limit.

## V1 Export Scope

V1 must support a clean ledger export that does not include image bytes.

CSV export should use UTF-8 with BOM to reduce Traditional Chinese garbling in Excel. JSON export should use UTF-8 without BOM.

Dates should export as ISO `YYYY-MM-DD`. Timestamps should export as ISO 8601 with timezone or offset.

Amounts should export as display decimals and, when available, integer minor units.

## Export Modes

V1 should support two export modes:

1. Single normalized ledger table.
2. Multi-table ZIP that mirrors spreadsheet-style review.

The multi-table ZIP should use this structure:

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

`manifest.json` should include:

- `app`
- `schema_version`
- `exported_at`
- `user_id_hash`
- `export_mode`
- `date_range`
- `currency_modes`
- `files`
- `record_counts`

`reports/account_summary.csv` should include:

- `account_id`
- `account_name`
- `currency`
- `opening_balance`
- `income_total`
- `expense_total`
- `refund_total`
- `transfer_in_total`
- `transfer_out_total`
- `adjustment_total`
- `closing_balance`
- `record_count`

Exported rows may include tags, event id, event name, source label, and linked media ids. They must not include media bytes.

Multi-value fields such as tags should use `|` as the default separator.

## Export Limits

V1 can generate small exports synchronously.

Exports above 10,000 records should be treated as long-running work. The first implementation may show progress in the UI; later versions can move large exports to an async job.

Only one active export job per user should run at a time. Generated export files should expire after 24 hours unless the user downloads them locally.
