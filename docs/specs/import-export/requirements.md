# Import Export Requirements

Import/export lets users migrate from spreadsheets and leave with clean ledger data. V1 keeps this separate from media backup and external provider sync.

The canonical V1 import/export policy is [V1 import and export spec](../../v1/import-export-spec.md). This feature spec breaks that policy into implementable requirements and should stay aligned with it.

## Scope

This spec covers:

- CSV import
- optional `.xlsx` decision point
- field mapping
- legacy label mapping
- duplicate detection
- import review
- clean CSV/JSON export
- multi-table ZIP export

This spec does not cover government cloud invoice sync, bank API sync, full media backup export, or OCR image import.

## Import Requirements

WHEN the user imports data in V1
THE SYSTEM SHALL support CSV files encoded as UTF-8, UTF-8 with BOM, or Big5.

WHEN the user imports `.xlsx`
THE SYSTEM SHALL support it only if a reliable parser is included; otherwise the UI shall ask the user to export CSV first.

WHEN importing dates
THE SYSTEM SHALL accept `YYYY-MM-DD` and `YYYY/MM/DD` and normalize to `YYYY-MM-DD`.

WHEN importing amounts
THE SYSTEM SHALL validate currency precision at import boundary.

WHEN importing old spreadsheet headers
THE SYSTEM SHALL map known headers such as `日期`, `帳戶`, `金額`, `來源`, `店家`, `名稱`, `種類`, `原帳戶`, and `後帳戶`.

WHEN importing multi-value fields such as tags
THE SYSTEM SHALL parse `|` separated values, trim whitespace, remove empty values, and deduplicate repeated values.

WHEN importing ambiguous labels such as `特殊`, `0`, or `?`
THE SYSTEM SHALL create review items instead of silently finalizing categories.

WHEN importing rows
THE SYSTEM SHALL preserve original row text as `source_label` when useful.

WHEN importing same-currency transfers
THE SYSTEM SHALL allow empty `target_amount` and default it to `amount`.

WHEN importing cross-currency transfers
THE SYSTEM SHALL require source and destination amounts and currencies.

WHEN transfer fee columns are present
THE SYSTEM SHALL create a linked fee expense rather than hiding the fee in the transfer.

WHEN an import row is incomplete or ambiguous
THE SYSTEM SHALL create a draft/review item, not an official ledger record.

WHEN import rows are valid and need no decision
THE SYSTEM SHALL import them together with one confirmation, and let the user undo that import.

WHEN the reject policy for negative balances is on and an import would leave an account below zero
THE SYSTEM SHALL import none of its rows and say why.

WHEN rows name accounts that do not exist
THE SYSTEM SHALL list each account once and offer to create it, then re-validate the waiting rows.

WHEN an expense row lacks the merchant or the item name
THE SYSTEM SHALL record the missing one as 不詳.

WHEN rows could be spending or income
THE SYSTEM SHALL ask once for the whole file.

## Bank Statement Requirements

WHEN the user chooses a bank statement
THE SYSTEM SHALL open the PDF in the browser, and never upload, store, or log the file, its text, or its password, or hand any of them to an AI provider.

WHEN the statement is locked
THE SYSTEM SHALL ask for its password on the device and forget it once the file is open.

WHEN a statement is read
THE SYSTEM SHALL list its purchases for review, choose them beforehand, and save the chosen ones together with one undo.

WHEN a row looks like an entry the ledger already has (the same amount within a few days)
THE SYSTEM SHALL say which entry, and leave the row out until the user picks it. One entry answers for one row.

WHEN the user gives a row its category
THE SYSTEM SHALL give it to the other rows of the same shop that have none better than the fallback, and keep the ones chosen by hand.

WHEN rows were paid through a wallet and the statement names no shop
THE SYSTEM SHALL list them under the wallet, let the user write what each was for, set one category for all of them, and learn nothing about a shop from the wallet's name.

WHEN a row is a transfer, a withdrawal, or income
THE SYSTEM SHALL list it apart and leave it out until the user picks it. A withdrawal is a transfer to the cash account, never spending.

WHEN the statement prints balances or a total
THE SYSTEM SHALL check the amounts against them and say whether they fit.

WHEN the saved rows leave an account that never said what it started with below the statement's last balance
THE SYSTEM SHALL offer to add the difference as its opening balance, under the same undo.

WHEN a statement cannot be read
THE SYSTEM SHALL say so, and offer its layout with every number, name, and shop covered, shown to the user before they copy it.

## Statements From Gmail Requirements

WHEN the app was built without a Google client ID
THE SYSTEM SHALL not offer Gmail, and never ask a user to supply one.

WHEN the user connects a mailbox
THE SYSTEM SHALL ask Google for read-only access from the browser after a tap, keep the access token in memory only, and never use a client secret or a server.

WHEN someone is signed in to MealLedger with Google
THE SYSTEM SHALL offer once to find statements in that same mailbox, fill in its address for Google's own question, and let them connect other mailboxes too.

WHEN someone signs in with Google
THE SYSTEM SHALL not ask for access to mail; that is a question of its own, answered in the browser, and the answer never reaches a server.

WHEN a mailbox is searched
THE SYSTEM SHALL look only for recent mails with a PDF whose sender or subject names a known bank, and fetch their sender, subject, date, and attachment names, not their text.

WHEN a statement is opened from a mailbox
THE SYSTEM SHALL treat it like a chosen file: password on the device, review, and one undo.

WHEN a statement was saved or skipped
THE SYSTEM SHALL remember the id of its mail on the device and not list it again, and list it again after an undo.

WHEN the user disconnects a mailbox
THE SYSTEM SHALL revoke the access at Google and forget the mailbox, and say so when Google could not be told.

## Deduplication Requirements

WHEN a request is retried with the same idempotency key
THE SYSTEM SHALL not create duplicate records.

WHEN imported rows match existing records by business heuristics
THE SYSTEM SHALL warn the user before confirmation.

WHEN duplicate candidates exist
THE SYSTEM SHALL offer leaving the row out, importing it as a separate entry, or keeping it as a draft.

WHEN importing transfers
THE SYSTEM SHALL use transfer-specific duplicate fields including source account, target account, source amount, target amount, date, and source label.

## Export Requirements

WHEN many entries have been on this device only for some days
THE SYSTEM SHALL offer to save a copy elsewhere, through the device's own share sheet where it has one, at most every two weeks, and count a copy only once it was handed over.

WHEN the user exports clean ledger data
THE SYSTEM SHALL not include image bytes or base64 data.

WHEN exporting CSV
THE SYSTEM SHALL use UTF-8 with BOM for spreadsheet compatibility.

WHEN exporting JSON
THE SYSTEM SHALL use UTF-8 without BOM.

WHEN exporting dates
THE SYSTEM SHALL use ISO `YYYY-MM-DD`.

WHEN exporting timestamps
THE SYSTEM SHALL use ISO 8601 with timezone or offset.

WHEN exporting multi-value fields
THE SYSTEM SHALL use `|` as the default separator.

WHEN exporting multi-table ZIP
THE SYSTEM SHALL include `manifest.json`, ledger tables, and `reports/account_summary.csv`.

WHEN exporting media relationships
THE SYSTEM SHALL include media ids or linked ids only, not media bytes.

WHEN export is large
THE SYSTEM SHALL use progress or long-running export behavior instead of freezing the UI.
