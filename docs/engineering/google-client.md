# Google Client for Gmail Statements

Finding bank statements in Gmail needs a Google client ID. It names the app, so
whoever runs MealLedger sets it up **once**. People who use the app never see
it: they tap 連結 Gmail 信箱 and answer Google's own window. While the setting is
missing, the app does not offer Gmail at all.

The client ID is public. The client secret shown beside it is not used anywhere:
do not set it, commit it, or send it to anyone.

## One-Time Steps

MealLedger's Google sign-in already has a Google project and a web client; see
[provider-setup.md](../specs/auth/provider-setup.md). Use those again: enable the
Gmail API there, and add the JavaScript origins of step 4 to that web client.
Signing in itself never asks for mail, so nothing changes for people who only
sign in.

1. In the Google Cloud console, create a project, or open the one used for
   sign-in, and enable the **Gmail API**.
2. Under Google Auth Platform, fill in the app's name and contact address, and
   choose the **External** audience.
3. While the app is in testing, add each mailbox that may use it as a **test user**.
4. Create a client of type **Web application**. As authorized JavaScript origins,
   enter each address the app is opened at, such as
   `https://mealledger.g1014308.workers.dev`, without a path. The preview of a
   branch has an address of its own, and needs a line too.
5. In the Cloudflare build variables, set `VITE_GOOGLE_CLIENT_ID` to the client
   ID, for preview builds too if they should offer Gmail, and build again. It
   is a **build** variable: it is written into the pages while they are built,
   so a runtime variable of the Worker, or a build from before, does not have it.

## Who Can Use It

| Google status | Who | What they see |
|---|---|---|
| In testing | up to 100 test users, added one by one | a warning, and the question again after seven days |
| In production, not verified | up to 100 people | a warning that Google has not checked the app |
| In production, verified | anyone | Google's normal question |

Opening it to everyone needs Google's verification, because reading mail is a
*restricted* scope: a public home page and a privacy policy on the same verified
domain, a reason for the scope, and a video of its use. Google decides whether
the use is allowed.

`/privacy` says in plain words where the app keeps people's data. It is a start,
not a finished policy: whoever runs the app has to read it, add a contact
(`VITE_CONTACT_EMAIL`), and add the statement on limited use that Google asks for.

Google also asks for a security assessment, at least every 12 months, from an app
that can reach restricted data from or through a server. MealLedger reads the mail and
opens the file in the browser and sends neither anywhere. Keep it that way: a
server that touches mail brings the assessment with it.

Read in Google's documentation on 2026-12-26; check it again before applying.
