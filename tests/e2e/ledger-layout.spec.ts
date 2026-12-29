import { expect, test, type Page } from "@playwright/test";
import {
  addAccount,
  clippedTexts,
  collectBrowserErrors,
  createExpenseRow,
  expectNoClippedText,
  fontSizeOf,
  openWorkspace,
  ROW_CONTAINER_SELECTOR,
  ROW_SELECTOR,
  rowTextProminence,
  setRowContainerWidth,
  type ExpenseRowFields,
} from "./layout-support";

// Fields the row exists to expose: never ellipsised, at any width.
const MUST_FIT = [".record-detail-line", ".record-amount strong"];
// Fields allowed to truncate (long merchant and item names are normal), but
// they must keep enough room to stay recognisable.
const MAY_TRUNCATE = [".record-item", ".record-merchant"];

// The row's type scale, from the plan's §5.2 floor: the item and the amount are
// body text and the rest is auxiliary.
const BODY_TEXT_FIELDS = [".record-item", ".record-amount strong"];
const AUXILIARY_FIELDS = [".record-merchant", ".record-detail-line"];
const BODY_TEXT_FLOOR = 16;
const AUXILIARY_FLOOR = 14;

// Container widths the row has to survive, down to the 262px a 320px phone
// leaves the ledger section and a little below it.
const CONTAINER_WIDTHS = [900, 620, 470, 440, 380, 320, 300, 280, 262, 240];
// 262px is pinned because it is the narrowest screen the plan supports, rather
// than a round number nothing renders at.
const SNAPSHOT_WIDTHS = [900, 380, 262];
// The tightest width that still has to show the account and category in full
// next to a merchant name that fills whatever it is given.
const TIGHTEST_FULL_DETAIL = 262;
// Two text lines and their padding, at every width.
const MAX_ROW_HEIGHT = 70;
const MIN_TAP_TARGET = 44;

const SHORT_ROW: ExpenseRowFields = {
  account: "Daily wallet",
  category: "日用",
  merchant: "全聯",
  item: "香蕉",
  amount: "417",
};

async function openLedgerWithRow(page: Page, fields: ExpenseRowFields): Promise<void> {
  await openWorkspace(page);
  await addAccount(page, fields.account);
  await createExpenseRow(page, fields);
}

test("keeps every field the row exists to show readable at any container width", async ({ page }) => {
  const errors = collectBrowserErrors(page);
  // Deliberately wide: the row must follow its own container, so a wide window
  // with a narrow container (side panel) gets the same treatment as on a phone.
  await page.setViewportSize({ width: 1280, height: 900 });
  await openLedgerWithRow(page, SHORT_ROW);

  for (const width of CONTAINER_WIDTHS) {
    await setRowContainerWidth(page, width);
    const label = `container ${width}px`;

    await expectNoClippedText(page, ROW_SELECTOR, MUST_FIT, label);
    // A short name has no reason to be shortened at any of these widths.
    await expectNoClippedText(page, ROW_SELECTOR, MAY_TRUNCATE, label);

    const layout = await page.locator(ROW_SELECTOR).evaluate((row) => {
      const target = row.querySelector(".record-open")?.getBoundingClientRect();
      return {
        targetHeight: Math.round(target?.height ?? 0),
        targetWidth: Math.round(target?.width ?? 0),
        height: Math.round(row.getBoundingClientRect().height),
      };
    });

    expect(layout.targetHeight, `${label}: the row is the button that opens it`).toBeGreaterThanOrEqual(MIN_TAP_TARGET);
    expect(layout.targetWidth, `${label}: the whole row opens it, not a corner of it`).toBeGreaterThanOrEqual(width);
    expect(layout.height, `${label}: a row is two text lines`).toBeLessThan(MAX_ROW_HEIGHT);
  }

  await setRowContainerWidth(page, null);
  expect(errors).toEqual([]);
});

test("keeps the row's text on the documented type floor", async ({ page }) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openLedgerWithRow(page, SHORT_ROW);

  for (const selector of BODY_TEXT_FIELDS) {
    const size = await fontSizeOf(page, ROW_SELECTOR, selector);
    expect(size, `${selector} is body text and must not fall under ${BODY_TEXT_FLOOR}px`).toBeGreaterThanOrEqual(
      BODY_TEXT_FLOOR,
    );
  }
  for (const selector of AUXILIARY_FIELDS) {
    const size = await fontSizeOf(page, ROW_SELECTOR, selector);
    expect(
      size,
      `${selector} is auxiliary and must not fall under ${AUXILIARY_FLOOR}px — the row is not allowed to buy width with unreadable type`,
    ).toBeGreaterThanOrEqual(AUXILIARY_FLOOR);
  }

  expect(errors).toEqual([]);
});

test("truncates the title and merchant before the account and category", async ({ page }) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openLedgerWithRow(page, {
    account: "Daily wallet",
    category: "日用",
    merchant: "這是一個非常非常長的商家名稱用來測試省略號截斷效果是否正常運作",
    item: "有夠長的品項名稱也應該先被截斷而不是把整列撐爆",
    amount: "417",
  });

  await setRowContainerWidth(page, TIGHTEST_FULL_DETAIL);
  await expectNoClippedText(page, ROW_SELECTOR, MUST_FIT, `container ${TIGHTEST_FULL_DETAIL}px with long names`);

  const clipped = await clippedTexts(page, ROW_SELECTOR, ".record-merchant");
  expect(clipped.length, "the long merchant name is expected to be ellipsised first").toBe(1);
  expect(clipped[0].text).toContain("這是一個非常非常長的商家名稱");

  await setRowContainerWidth(page, null);
  expect(errors).toEqual([]);
});

// What the row is *for* outranks what it merely reports. The item is the row's
// reason to exist, the amount is the number it carries, and the merchant and
// account \u00b7 category are the context around both. The row shipped this
// inverted: the title inherited the muted colour while the amount kept the
// brightest text on the page, so a reader's eye landed on the figure first.
const PRIMARY_FIELD = ".record-item";
const AMOUNT_FIELD = ".record-amount strong";
const SECONDARY_FIELDS = [".record-merchant", ".record-detail-line"];

// The app defaults to the dark theme and offers a light one, so the ordering has
// to hold for a palette pair that resolves in opposite directions.
const THEMES = ["dark", "light"] as const;

test("makes the item the loudest value in the row, above the amount it reports", async ({ page }) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openLedgerWithRow(page, SHORT_ROW);

  for (const theme of THEMES) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);

    const measured = await rowTextProminence(page, [
      PRIMARY_FIELD,
      AMOUNT_FIELD,
      ...SECONDARY_FIELDS,
    ]);
    const fields = new Map(measured.map((entry) => [entry.selector, entry]));
    const item = fields.get(PRIMARY_FIELD)!;
    const amount = fields.get(AMOUNT_FIELD)!;
    const describe = (entry: { contrast: number; color: string }) => `${entry.contrast}:1 ${entry.color}`;

    expect(item.text, `${theme}: the measured element is the item title`).toBe(SHORT_ROW.item);

    for (const selector of SECONDARY_FIELDS) {
      const secondary = fields.get(selector)!;
      expect(
        item.contrast,
        `${theme}: the item (${describe(item)}) must outrank ${selector} (${describe(secondary)})`,
      ).toBeGreaterThan(secondary.contrast);
    }

    expect(
      item.contrast,
      `${theme}: the item (${describe(item)}) must outrank the amount (${describe(amount)})`,
    ).toBeGreaterThan(amount.contrast);
    expect(
      item.fontWeight,
      `${theme}: the item must not be lighter than the amount it belongs to`,
    ).toBeGreaterThanOrEqual(amount.fontWeight);

    // Demoted is not the same as dimmed away: the amount is still a number the
    // user came to read, so it keeps body-text contrast.
    expect(
      amount.contrast,
      `${theme}: the amount (${describe(amount)}) must stay readable, not fade into the meta tier`,
    ).toBeGreaterThanOrEqual(4.5);
  }

  // Leave the page on the theme it loads with, so a failure in a later test in
  // this file is not explained by state this one left behind.
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  expect(errors).toEqual([]);
});

test("matches the recorded row visuals", async ({ page }) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openLedgerWithRow(page, SHORT_ROW);

  for (const width of SNAPSHOT_WIDTHS) {
    await setRowContainerWidth(page, width);
    const label = `container ${width}px`;

    // A baseline that does not exist yet is recorded rather than compared (see
    // docs/testing/visual-regression.md), so the pixel layer can be a no-op on
    // a fresh platform. Keep a geometry assertion in the same test so it always
    // says something even while the baselines are bootstrapping.
    await expectNoClippedText(page, ROW_SELECTOR, MUST_FIT, label);

    await expect(page.locator(ROW_CONTAINER_SELECTOR)).toHaveScreenshot(`ledger-row-${width}.png`);
  }

  await setRowContainerWidth(page, null);
  expect(errors).toEqual([]);
});
