// After the cloud model fails once, the next sentences go straight to the
// on-device parser for a while. Without this, someone who is signed out or
// offline waits for the same failure, and reads the same notice, every time.
const REST_MS = 5 * 60_000;

let restingUntil = 0;

export function noteAiResult(answered: boolean): void {
  restingUntil = answered ? 0 : Date.now() + REST_MS;
}

export function aiIsResting(): boolean {
  return Date.now() < restingUntil;
}
