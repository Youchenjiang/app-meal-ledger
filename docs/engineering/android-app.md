# Android App

## Status

Test version. Not in any store, and not merged into `main`.

## What it is

The same page as the web version, packed with Capacitor, plus one thing a web
page cannot do: notice a card purchase from the text message about it, record it,
and ask in a notification what was bought.

| Part | Where |
| --- | --- |
| Rules that read a message | `src/purchases/nativeReader.ts`, on top of `src/ai/bankText.ts` |
| What the phone hands to the page | `src/purchases/bridge.ts` |
| Putting purchases into the ledger | `src/purchases/takeOver.ts` |
| Android side | `android/app/src/main/java/com/youchenjiang/mealledger/` |

There is one set of rules. The app runs the built file `purchase-reader.js` in a
small JavaScript engine when a message arrives while the page is closed.

## What is read and kept

- Text messages of the senders the user named, and nothing before one is named.
- Notifications only after a second switch, and only of the apps the user ticked.
- Kept: amount, shop, day, and the user's answer. The message itself is neither
  stored, logged, nor sent anywhere.
- A message that mentions a code or a password is dropped before anything else.
  Only the number of such messages is kept.
- A message that is not understood is shown as such. No amount is guessed.

## Permissions

`android/permissions.txt` is the whole list; a build that asks for more fails.

| Permission | Why |
| --- | --- |
| `RECEIVE_SMS` | To be told when a message arrives. It does not open the inbox, which would be `READ_SMS`. |
| `POST_NOTIFICATIONS` | To ask what was bought. |
| `RECEIVE_BOOT_COMPLETED` | To set the evening reminder again after a restart. |
| `INTERNET` | The page's own network use. |
| Notification access | Only for the second switch; the user grants it in the phone's settings. |

## Building

`.github/workflows/android.yml` builds on every push to `feature/android-app`,
runs the tests, and tries the app on emulators. The signed file is on the run's
page under Artifacts.

The build uses the Android SDK that is on GitHub's machines. Its terms are for
the owner of the repository to accept.

### Releasing

A build goes to a public pre-release only when `android/release.md`, the text of
that release, changes in the last commit of a push, and only after the emulator
checks passed. The owner of the repository asks for each one.

### Signing

Android installs a version over an earlier one, and keeps its data, only when
both carry the same signature. The key is worked out from the repository secret
`ANDROID_SIGNING_SECRET` (`scripts/android/signing-key.py`), so it is the same
each time and is never committed. Without the secret a
build gets a key of its own, is named `onetime`, and cannot be updated. Losing or changing the secret means the next
version cannot replace the installed one: export the ledger first, then
uninstall. The key is for test builds and not for a store.

`appId`, `androidScheme`, and `hostname` in `capacitor.config.ts` must stay as
they are. The ledger is stored under them.

## Bringing records over

The app starts empty, since a browser's records are its own. In the web version
choose Settings, Data, Export as CSV; open the file in the app under the same
page. Photos are not part of that file.

## Known limits

- Signing in with Google does not work inside the app yet, so there is no cloud
  copy. Exporting goes through the phone's share sheet.
- Speaking an entry needs the microphone key of the phone's own keyboard.
- Google Play Protect blocks some files that ask for `RECEIVE_SMS` when they are
  opened from a browser or file manager, depending on the country.
- When Google Play services restart, for example for an update, Android closes
  the app if it is open: its WebView takes fonts from them. What was recorded
  stays, and reading a message does not use the WebView.
- Some phones stop apps in the background; only that phone can show it.
