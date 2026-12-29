import { Purchases, readsMessages } from "./bridge";

/** A web page inside an app has no downloads and no share sheet of its own. */
export const inAndroidApp = readsMessages;

async function asBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = "";
  // In pieces: a long list of arguments would overflow the stack.
  for (let start = 0; start < bytes.length; start += 8192) text += String.fromCharCode(...bytes.subarray(start, start + 8192));
  return btoa(text);
}

export async function shareFromApp(blob: Blob, name: string): Promise<void> {
  await Purchases.shareFile({ name, type: blob.type.split(";")[0] || "text/csv", base64: await asBase64(blob) });
}
