#!/usr/bin/env bash
# Sends made-up text messages to a real Android system and looks at what the app
# makes of them. Every message, number and shop here is invented.
set -euo pipefail
api=$1
only=${2:-}
app=com.youchenjiang.mealledger
runner=$app.test/androidx.test.runner.AndroidJUnitRunner
results=emulator-results
mkdir -p "$results"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"

image="system-images;android-$api;google_apis;x86_64"
# Uses the license files that are on this machine already and accepts none.
sdkmanager --install "$image" "emulator" "platform-tools" < /dev/null > "$results/sdk.log" 2>&1 || { tail -n 20 "$results/sdk.log"; echo "::error::The system image could not be installed."; exit 1; }
# The two tools do not agree on their own about where virtual phones are kept.
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"
echo no | avdmanager create avd --force --name test --package "$image" --device pixel_5 > /dev/null
emulator -avd test -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 3072 > "$results/emulator.log" 2>&1 &
emulator_id=$!
for ((i = 0; ; i++)); do
  [ "$(adb shell getprop sys.boot_completed 2> /dev/null | tr -d '\r')" = 1 ] && break
  if [ $i -ge 150 ] || ! kill -0 "$emulator_id" 2> /dev/null; then
    echo "::error title=Android $api did not start::$(tail -n 25 "$results/emulator.log" | sed ':a;N;$!ba;s/%/%25/g;s/\n/%0A/g')"
    exit 1
  fi
  sleep 2
done
adb shell settings put global window_animation_scale 0

step() { echo "::group::$1"; }
fail() {
  adb logcat -d > "$results/logcat.txt" || true
  adb logcat -b events -d > "$results/events.txt" || true
  adb exec-out screencap -p > "$results/failure.png" || true
  # Who was ended and why, in the words of Android itself.
  echo "::error title=Android $api, what was ended::$( { grep -aE 'am_kill|am_proc_died|am_crash|am_low_memory|am_anr|killinfo' "$results/events.txt" | tail -n 25; grep -aE 'lowmemorykiller|lmkd|Fatal signal|FATAL EXCEPTION|WebViewUpdate|WebViewFactory|OutOfMemory' "$results/logcat.txt" | tail -n 12; adb shell 'grep -E "MemTotal|MemAvailable|SwapFree" /proc/meminfo'; } | cut -c1-220 | sed 's/%/%25/g' | sed ':a;N;$!ba;s/\n/%0A/g')"
  echo "::error title=Android $api::$1"
  # What the phone did with the last message: who took it, and who was killed. All of it is made up.
  echo "::error title=Android $api, the phone's own log::$(grep -aE 'InboundSms|SmsDispatch|SMS_RECEIVED|MealLedger|QuickJs|FATAL|(Killing|Start proc|Force stopping|ANR in|died|WIN DEATH).*(mealledger|system_server)|Fatal signal|has crashed' "$results/logcat.txt" | tail -n 45 | cut -c1-200 | sed 's/%/%25/g' | sed ':a;N;$!ba;s/\n/%0A/g')"
  exit 1
}
check() {
  local out
  out=$(adb shell am instrument -w -r -e class "$app.PhoneTest#$1" "$runner" 2>&1)
  echo "$out" | grep -q "^OK (1 test)" && { echo "passed: $1"; echo "::endgroup::"; return; }
  fail "$1: $(echo "$out" | grep -m1 -A6 -E 'stack=|shortMsg|Error' | tr '\n' ' ' | head -c 900)"
}
# What the app holds, read from outside so that the app is not woken for it.
holds() { adb shell run-as "$app" cat files/purchases.json 2> /dev/null || true; }
sms() {
  local before; before=$(holds)
  adb emu sms send "$1" "$2" | grep -q OK || fail "The emulator did not take the message"
  # A message that changes nothing gets the whole time.
  for _ in $(seq "${3:-12}"); do sleep 1; [ "$(holds)" != "$before" ] && break; done
  sleep 1
}

# A phone that just started still hands out news of the start, and everything
# else waits behind that. The checks are about what comes after.
quiet() { timeout 240 adb shell am wait-for-broadcast-idle > /dev/null 2>&1 || echo "::warning title=Android $api::Still busy"; }

# Google Play services restart themselves once on a new phone. Android then also
# ends every app that shows a web page, because its WebView takes fonts from
# them. No app can change that, so the checks begin when they have run for a while.
play_services_stay() {
  local pid="" since=$SECONDS end=$((SECONDS + 300)) now
  while [ $((SECONDS - since)) -lt 60 ] && [ $SECONDS -lt $end ]; do
    now=$(adb shell pidof com.google.android.gms.persistent | tr -d '\r' || true)
    [ "$now" = "$pid" ] || { pid=$now; since=$SECONDS; }
    sleep 3
  done
}
ended_with_play_services() { adb logcat -b events -d | grep -a "am_kill.*$app" | tail -n 1 | grep -q 'depends on provider com.google.android.gms/.fonts'; }
quiet
play_services_stay

step "The signed file opens again and again, and installs over itself"
adb install apks/mealledger-*.apk
starts=5; [ -z "$only" ] || starts=25
excused=0
for n in $(seq "$starts"); do
  adb shell am force-stop "$app"
  adb shell am start -W -n "$app/.MainActivity"
  for _ in 1 2 3 4 5 6; do
    sleep 1
    adb shell pidof "$app" > /dev/null && continue
    # Only for that one reason, and not again and again.
    ended_with_play_services && [ $excused -lt 2 ] || fail "Start $n: the signed app does not stay open"
    excused=$((excused + 1))
    break
  done
done
adb exec-out screencap -p > "$results/first-start.png"
if [ -n "$only" ]; then echo "::notice title=Android $api::$starts starts, $excused ended together with Play services, none by itself"; exit 0; fi
adb install -r apks/mealledger-*.apk
adb uninstall "$app" > /dev/null
echo "::endgroup::"

adb install -g apks/android/app/build/outputs/apk/debug/app-debug.apk
adb install apks/android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb logcat -c
quiet

if [ "$api" = 29 ]; then
  # Its browser part was never updated and is too old for the page.
  step "A phone that has to be updated first"; check saysWhatToUpdate
  echo "::notice title=Android $api::Says what to update."
  exit 0
fi

step "Set up as the user would"; check setUp
adb shell dumpsys telephony.registry | grep -m1 -o 'mServiceState={[^,]*' || true

step "A message of the chosen sender while the app is closed"
sms 0912345678 '【測試銀行】您的VISA金融卡末四碼1234於12/30 12:05消費249元'
adb shell cmd statusbar expand-notifications; sleep 2; adb exec-out screencap -p > "$results/question.png"; adb shell cmd statusbar collapse
check askedWhatWasBought
step "Answer in the notification"; check answersInTheNotification
step "Another sender"
sms 0987654321 '【別的銀行】您的VISA金融卡末四碼9999於12/30 12:06消費777元'
check ignoresOtherSenders
step "A one-time code of the chosen sender"
sms 0912345678 '【測試銀行】您於蝦皮消費555元，驗證碼483920，請勿告知他人'
check keepsNothingOfACode
if adb logcat -d | grep -E '483920' | grep -F "$(adb shell pidof "$app" || echo MealLedger)" ; then fail "The code is in the app's log"; fi
step "A shop, and the same shop again"
sms 0912345678 '【測試銀行】您的VISA金融卡末四碼1234於12/30 13:05在全聯消費90元'
check answersTheShop
sms 0912345678 '【測試銀行】您的VISA金融卡末四碼1234於12/30 18:05在全聯消費120元'
check remembersTheShop
step "The same price twice"
sms 0912345678 '【測試銀行】您的VISA金融卡末四碼1234於12/30 18:09在全聯消費120元'
check asksWhetherTwoAreOne
step "A message nobody can read"
sms 0912345678 '測試銀行 VISA 扣款 88 OK'
check saysItWasNotUnderstood
step "A notification of a picked app"; check readsAPickedAppOnly
step "The evening"; check remindsInTheEvening
step "The ledger in the app"; check ledgerHasThemAll
step "The pages fit the screen"; check fitsTheScreen
step "Eight messages, each while the app is not running"
missed=""
for n in 1 2 3 4 5 6 7 8; do
  adb shell input keyevent KEYCODE_HOME; sleep 1; adb shell am kill "$app"
  sms 0912345678 "【測試銀行】您的VISA金融卡末四碼1234於12/30 19:0$n消費400$n元" 40
  holds | grep -q "\"400$n\"" || missed="$missed $n"
done
[ -z "$missed" ] || fail "Messages that were not recorded:$missed"
echo "::endgroup::"

adb shell am start -W -n "$app/.MainActivity"; sleep 8
adb exec-out screencap -p > "$results/overview.png"
adb logcat -d > "$results/logcat.txt"
echo "::notice title=Android $api::Every check passed. $(adb logcat -d -s MealLedgerTest:I | sed -n 's/.*MealLedgerTest: //p' | tr '\n' ' ' | head -c 1500)"
