# App Shell Requirements

The app shell is the first usable V1 surface. It provides navigation, authentication states, offline/sync visibility, and empty states for later ledger features.

## Scope

This spec covers:

- initial PWA shell
- top-level navigation
- local-only and authenticated states
- empty states for V1 sections
- offline and local-only status indicators
- review queue entry point
- manual-entry entry point and local-draft review handoff

This spec does not implement confirmed ledger CRUD, account/category CRUD, balance calculation, import parsing, media upload, AI/OCR, or Supabase schema. Those features get separate specs.

This spec does not implement localization. It must avoid layouts that break with longer Traditional Chinese labels, while the [localization spec](../localization/requirements.md) defines language selection, copy dictionaries, and formatting.

## Requirements

WHEN the app first loads
THE SYSTEM SHALL show a stable application shell without requiring ledger data.

WHEN the user is not authenticated
THE SYSTEM SHALL show the local-only workspace directly without requiring account verification.

WHEN the user chooses to verify an account
THE SYSTEM SHALL provide a separate account-verification entry point without blocking local ledger use.

WHEN the user is authenticated
THE SYSTEM SHALL show the primary navigation.

WHEN primary navigation is visible
THE SYSTEM SHALL include 概覽 (Overview), 明細 (Ledger), 新增 (Add), 專區 (Zone), and 設定 (Settings).

WHEN primary navigation is visible
THE SYSTEM SHALL render 新增 (Add) as the center item, visually dominant as a raised circular "+" button that links to /capture.

WHEN the user selects 概覽 (Overview)
THE SYSTEM SHALL show, in this order, what was spent today and this month, where this month's spending went by category, the latest entries, and each account's balance summary. Totals are kept per currency, refunds lower spending, and transfers, added funds, and voided entries count as neither spending nor income.

WHEN the user selects 明細 (Ledger)
THE SYSTEM SHALL show the confirmed records grouped by day, newest first, with each day's spending and income, plus any local drafts waiting for review; or an empty confirmed ledger state when there are none.

WHEN the ledger spans more than one month
THE SYSTEM SHALL show each month's spending and income above its days.

WHEN the user sorts by anything other than date
THE SYSTEM SHALL show one flat list in which each record carries its own date.

WHEN the user selects 新增 (Add)
THE SYSTEM SHALL show the voice-capture flow (mode A 整段口說 / mode B 逐欄口說) defined by the [voice capture spec](../voice-capture/requirements.md); manual entry, scan, meal, and attachment tools are not part of the 新增 page.

WHEN the user selects 專區 (Zone)
THE SYSTEM SHALL show the capture tools page — manual entry, scan receipt or invoice, meal photo, and attachment — which moved here when 新增 became the voice-capture flow.

WHEN the user selects manual entry from 專區 (Zone)
THE SYSTEM SHALL provide an entry point into the Manual Ledger form surface.

WHEN the minimal transaction draft form is shown
THE SYSTEM SHALL expose the Manual Ledger draft kinds defined by its specification without creating official records.

WHEN the user selects a transfer draft kind
THE SYSTEM SHALL show source account, amount, currency, and destination account fields, and shall not require a category or merchant field.

WHEN the user selects a non-transfer draft kind
THE SYSTEM SHALL show the category and merchant, source, or reason field appropriate to that kind.

WHEN the user submits the minimal transaction draft form
THE SYSTEM SHALL create a local draft that is visible in the review queue.

WHEN a local draft is created
THE SYSTEM SHALL NOT create a confirmed ledger record.

WHEN local drafts exist
THE SYSTEM SHALL retain them across a page reload as local-only data; this persistence is not cloud backup.

WHEN the user discards a local draft
THE SYSTEM SHALL remove it from the local review queue without affecting confirmed ledger records.

WHEN the user selects Settings
THE SYSTEM SHALL show account, sync, import, and export safeguards.

WHEN the user needs the account verification page
THE SYSTEM SHALL reach it from Settings; /account is not part of the primary navigation.

WHEN the app is offline
THE SYSTEM SHALL show an offline indicator without blocking navigation.

WHEN the app has local-only data
THE SYSTEM SHALL show a local-only indicator until data is synced or discarded.

WHEN the app has unresolved review items
THE SYSTEM SHALL show the review count in the shell and a draft review entry point from Overview and Ledger.

WHEN a section is not implemented yet
THE SYSTEM SHALL show a useful empty state instead of a broken or hidden page.

WHEN viewed on mobile width
THE SYSTEM SHALL keep primary navigation reachable and avoid overlapping text.

WHEN viewed on desktop width
THE SYSTEM SHALL keep the main content readable without marketing-style landing page layout.

## Non-Functional Requirements

The shell must build with Vite, React, and TypeScript.

The shell must be PWA-ready but does not need final service-worker behavior in this spec.

The shell must not require real Supabase credentials to render local smoke-test states.

The shell must not create official ledger records. Detailed manual-entry fields, record-kind validation, account/category creation, and accounting behavior belong to the Manual Ledger spec even while their local preview is rendered inside this shell.

The shell must not upload media or call AI/OCR services.

The shell must not treat local draft data as backed up cloud data.
