# Voice Capture Requirements

Status: **mode A/B implemented** (branch `feature/voice-capture`, merged to
main); the direct audio path (ADR 0013) is planned, not implemented.

## Purpose

Make the Capture page (`/capture`, the bottom-nav center 新增 button) a
voice-first flow with two in-page modes plus a coexisting direct-audio input
path. Voice capture is the primary capture surface; manual form, scan, meal,
and attachment tools moved to the 專區 (Zone) page when `/capture` became
the voice flow.

This spec is the behavior home for [ADR 0009](../../decisions/0009-voice-capture-two-modes.md)
(two modes), [ADR 0010](../../decisions/0010-mode-b-defaults-to-ai-correction.md)
(Mode B per-field AI correction), and [ADR 0013](../../decisions/0013-direct-audio-parse-coexists-with-browser-asr.md)
(direct audio-to-ledger parsing). The parse semantics of AI output into ledger
drafts stay in the [AI ledger drafts spec](../ai-ledger-drafts/requirements.md);
this spec covers the capture surface and the audio mechanics around them.

## Field Blocks

Ledger fields render as blocks in the fixed order
`日期 → 類型 → 帳戶 → 類別 → 對象 → 品項 → 金額`, each block displaying its
state: filled (shows the value) or pending (grey, empty). Mode B lights the
blocks up one at a time; Mode A renders one entry card per parsed draft.

WHEN a field value is inferred by AI rather than typed verbatim
THE SYSTEM SHALL mark it visibly as inferred.

WHEN a suggestion names an account or category that does not yet exist
THE SYSTEM SHALL mark that block with a not-yet-existing badge and treat the
value according to the entity policy ([ADR 0012](../../decisions/0012-ai-capture-entity-policy-configurable.md)),
which is user-configurable per entity type and defaults to existing-only.

## Mode A (整段口說)

WHEN the user is in Mode A and speaks or types a whole entry description
(browser speech recognition is available for speech)
THE SYSTEM SHALL parse the description into prefilled ledger drafts (see the
AI ledger drafts spec) and render each draft as an entry card that reads like
the ledger row it will become.

WHEN the user speaks in Mode A
THE SYSTEM SHALL show the words as they are recognized and parse the sentence
when the speaker stops, without another tap.

WHEN AI is not configured, fails, or does not answer a sentence within 10
seconds
THE SYSTEM SHALL parse the sentence on the device (`src/ai/localParse.ts`) and,
when AI is configured, say that the on-device rules were used.

WHEN AI failed within the last 5 minutes
THE SYSTEM SHALL read the next sentences on the device at once, without asking
AI again or repeating the notice; a photo still goes to AI.

WHEN a sentence names no account or no category
THE SYSTEM SHALL fill the account last used (or the first account) and a
guessed category, and mark both as inferred.

WHEN a sentence names a range of days and something paid on each of them
THE SYSTEM SHALL write one entry for each day up to today, and one entry on the
first day when the price is not said to be daily.

WHEN the workspace has no account yet
THE SYSTEM SHALL offer a cash account on the entry, marked as new, and create
it only as part of the confirmed write.

WHEN the user opens an entry card, or a card misses a required value
THE SYSTEM SHALL show every field as an editable control in place, and keep the
save-draft and apply-to-form actions available.

WHEN several entries are waiting
THE SYSTEM SHALL save all complete entries with one confirmation, stop at the
first entry that cannot be saved, and keep the rest on screen.

WHEN the same item (or shop, without an item) was bought on two or more days of
the last 60
THE SYSTEM SHALL offer it under 常記的, at most four, with its last price, and add
it as an entry for today on one tap. Fees and recurring entries are left out.

WHEN the user leaves 新增 with unsaved entries or typed text
THE SYSTEM SHALL keep them on the device, with the dates they were said on, and
show them again when the user returns. The same holds for the answers given so
far in 逐欄口說, which goes on at the field where it was left.

WHEN entries were just saved
THE SYSTEM SHALL offer 復原, which voids or removes those records as Settings says
(ADR 0007) and puts the entries back on screen for correction.

WHEN the user confirms a Mode A draft
THE SYSTEM SHALL write an official ledger record only through the existing
confirmed-record boundary, resolving new entities per the entity policy
([ADR 0003](../../decisions/0003-draft-first-ai-and-import-suggestions.md),
[ADR 0012](../../decisions/0012-ai-capture-entity-policy-configurable.md)).

## Mode B (逐步口說)

WHEN the user is in Mode B
THE SYSTEM SHALL light up one field at a time in the fixed order
`日期 → 類型 → 帳戶 → 類別 → 對象 → 品項 → 金額`, showing a per-field prompt
(e.g. 請說金額) for the current field.

WHEN a Mode B record was just saved
THE SYSTEM SHALL offer 復原, which takes the record back and returns to the
filled fields.

WHEN the date, kind, or account step opens
THE SYSTEM SHALL fill in today, 支出, and the account used last, for the user to
confirm or replace.

WHEN the user speaks the current field (browser speech recognition is
available)
THE SYSTEM SHALL transcribe it and, when AI is configured, normalize the
transcript into the field's required format through a per-field AI correction
(date to `YYYY-MM-DD`, amount words like 兩百五十 to `250`, account/category
fuzzy match) per [ADR 0010](../../decisions/0010-mode-b-defaults-to-ai-correction.md).

WHEN AI is not configured or the correction fails
THE SYSTEM SHALL keep the raw transcript as the value so Mode B still
completes without AI.

WHEN a per-field correction is shown
THE SYSTEM SHALL display it for the user to confirm or edit before it is
written into the field (correction is never a silent write).

WHEN the user is in Mode B
THE SYSTEM SHALL provide 上一步 (re-fill the previous field) and 重新說一次
(re-record the current field) actions.

WHEN all seven Mode B fields are filled and the user confirms
THE SYSTEM SHALL write an official ledger record only through the existing
confirmed-record boundary, resolving new entities per the entity policy.

## Direct Audio Path (ADR 0013)

_Planned — not implemented in V1. Design intent and rollout assumptions live
in the [voice capture design](design.md#direct-audio-path-planned)._

WHEN the user chooses the direct audio path for a single utterance and AI is
configured
THE SYSTEM SHALL record the utterance (MediaRecorder) and send the audio bytes
to the configured AI provider, which transcribes and field-parses it into the
same prefilled draft suggestions (see the [AI ledger drafts spec](../ai-ledger-drafts/requirements.md)
for the parse contract).

WHEN the provider accepts audio inline (e.g. Gemini `inline_data`)
THE SYSTEM SHALL perform the audio → JSON step in one call; when the provider
does not accept audio
THE SYSTEM SHALL hide the difference behind the client interface using
transcription-then-parse.

WHEN the direct audio call fails (recording failure, provider rejects audio,
timeout, network error)
THE SYSTEM SHALL show a readable failure state and keep the browser
transcription path available as a fallback for the same utterance.

WHEN the user records audio for the direct path
THE SYSTEM SHALL request microphone permission only when the direct path is
used, and show a readable explanation when permission is denied.

WHEN the user's browser or provider cannot support the direct audio path
THE SYSTEM SHALL keep the direct path unavailable (or hidden) without
breaking the transcript path.

WHEN audio is sent through the edge-function proxy
THE SYSTEM SHALL forward audio alongside text and photo inputs with a size cap
and client-side downsampling so payloads stay within the edge-function body
limit.

## Bank Text Messages

WHEN the submitted text is a notice from a bank or a payment app
THE SYSTEM SHALL read it on the device, never send it to an AI provider, and
turn a finished purchase into an entry the user checks before it is saved.

WHEN the notice holds a one-time code
THE SYSTEM SHALL record nothing, clear the text, and not keep it on the device.

WHEN the notice is about anything other than a finished purchase (a refused or
refunded payment, a bill, a transfer, a withdrawal, a parcel, an advertisement)
THE SYSTEM SHALL record nothing and say so.

WHEN the ledger already holds the same amount within a day of the notice, or the
same notice waits twice
THE SYSTEM SHALL say so on the entry and leave the choice to the user. A spoken
or typed entry gets the same note only when its day and its shop or item match.

WHEN the notice names no shop, or its bank fits no single account
THE SYSTEM SHALL leave the shop empty and mark the account as a guess.

WHEN the notice gives only a foreign price
THE SYSTEM SHALL keep that price in the note and ask for the amount charged.

## Sentences About The Ledger

Some sentences are not entries. `readCommand` (`src/ai/command.ts`) reads them on
the device, before the model is asked, and none of them becomes an entry.

- 「剛剛那筆改成 80」 and 「咖啡改成 80」 change an amount;
  「剛剛那筆是昨天的」, 「改成晚餐」 and 「是刷卡」 change its day, category or
  account, and 「剛剛那筆是牛肉麵」 its name; 「刪掉上一筆」 takes an
  entry out. An entry still waiting on the page changes at once. A record in the
  ledger is named with its day and amount, and changes only after the button
  that says so is pressed.
- 「這個月花了多少」, 「上禮拜咖啡花了多少」 and 「這個月還剩多少」 are answered from
  the records on the device: spending or income of a day, week, month or year,
  of everything, a category or a word.
- 「台銀還有多少錢」 is answered with that account's balance as the overview shows
  it, 「上次加油什麼時候」 and 「房租付了沒」 with the latest entry about it.
- 「每月預算設成兩萬」 sets the budget after the button that says so is pressed.
- 「今天沒花錢」 and 「小明欠我五百」 record nothing and say why.
- 「存入」 or 「好」 saves what is waiting on the page, as its button does.
- What is not understood is read as an entry, as before.

## Offline And Degraded Environments

WHEN the app is offline
THE SYSTEM SHALL keep browser transcription and field blocks usable where the
browser supports speech recognition; the direct audio path depends on AI and
is unavailable offline until [offline AI](../offline-ai/requirements.md) (V2+)
adds a local audio model.

WHEN AI credentials are not configured
THE SYSTEM SHALL keep Mode A working through the on-device parser, keep manual
entry and Mode B's raw transcript usable, and explain that reading a photo
needs AI only when the user adds one.

## Boundaries

- AI output is draft/suggestion data only; official records are written only
  on the user's confirmed write (ADR 0003).
- The direct audio path is an opt-in choice per utterance, never the default;
  browser transcription remains the default because it is free, instant,
  on-device, and sends no audio bytes off the device.
- Audio bytes leave the device only on the direct path and only through the
  same auth-gated edge-function proxy (or the local direct-provider fallback)
  as text and photos.
- Receipt/meal photos keep their existing entry points; this spec does not
  change [capture media](../capture-media/requirements.md) behavior.
