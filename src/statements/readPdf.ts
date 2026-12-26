import type { StatementLine } from "./lines";
import { linesFrom, type PlacedText } from "./lines";

// Opens a statement file and returns its text with the place of every word.
//
// Everything happens in this browser: pdf.js is part of the app and is loaded
// only when a file is chosen, and the file and its password are handed to it
// and to nothing else. The password is not kept, logged, or put in a message.

export type OpenedStatement =
  | { kind: "lines"; lines: StatementLine[] }
  | { kind: "password"; wrong: boolean }
  // Pages without any text: a scan, or a file that draws its letters.
  | { kind: "no-text" }
  | { kind: "not-pdf" }
  | { kind: "broken" }
  // The reader itself did not load, which is a matter of the network.
  | { kind: "reader-missing" };

export type PdfReaderFiles = { worker: string; characterMaps: string };

const PASSWORD_NEEDED = 1;
const MAX_PAGES = 60;

async function shippedFiles(): Promise<PdfReaderFiles> {
  const { default: worker } = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
  return { worker, characterMaps: new URL("/pdf-cmaps/", window.location.href).href };
}

/** A PDF says so within its first bytes; some banks put a line before it. */
function isPdf(bytes: Uint8Array): boolean {
  return new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");
}

export async function openStatement(bytes: Uint8Array, password?: string, files?: PdfReaderFiles): Promise<OpenedStatement> {
  if (!isPdf(bytes)) return { kind: "not-pdf" };
  let pdfjs: typeof import("pdfjs-dist/legacy/build/pdf.mjs");
  let shipped: PdfReaderFiles;
  try {
    pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    shipped = files ?? await shippedFiles();
  } catch {
    return { kind: "reader-missing" };
  }
  pdfjs.GlobalWorkerOptions.workerSrc = shipped.worker;

  const task = pdfjs.getDocument({
    // pdf.js takes the bytes over, and a wrong password needs them again.
    data: bytes.slice(),
    ...(password ? { password } : {}),
    cMapUrl: shipped.characterMaps,
    cMapPacked: true,
    isEvalSupported: false,
    enableXfa: false,
    disableFontFace: true,
    verbosity: 1,
  });
  try {
    const document = await task.promise;
    const lines: StatementLine[] = [];
    for (let number = 1; number <= Math.min(document.numPages, MAX_PAGES); number += 1) {
      const page = await document.getPage(number);
      const upright = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const texts = content.items.flatMap((item): PlacedText[] => {
        if (!("str" in item) || !item.str.trim()) return [];
        // The viewport turns a page that is stored sideways the right way up,
        // and counts down from the top.
        const [left, top] = upright.convertToViewportPoint(item.transform[4], item.transform[5]);
        return [{ text: item.str, left, top, width: item.width, height: item.height || Math.hypot(item.transform[2], item.transform[3]) }];
      });
      lines.push(...linesFrom(texts, number));
    }
    return lines.length > 0 ? { kind: "lines", lines } : { kind: "no-text" };
  } catch (error) {
    if (error instanceof Error && error.name === "PasswordException") {
      return { kind: "password", wrong: (error as Error & { code?: number }).code !== PASSWORD_NEEDED };
    }
    return { kind: "broken" };
  } finally {
    await task.destroy();
  }
}
