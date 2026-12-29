import { describe, expect, test } from "vitest";
import { unclearCategoryReason } from "./aliases";

describe("category labels in an import", () => {
  test("asks about labels that do not say where the money went", () => {
    expect(unclearCategoryReason("特殊")).toBe("選個具體一點的，例如手續費、罰款、押金、禮物或請客。");
    expect(unclearCategoryReason("0")).toBe("看起來是當時沒記清楚的支出。");
    expect(unclearCategoryReason(" ? ")).toBe("看起來是當時沒記清楚的支出。");
  });

  test("leaves ordinary labels alone", () => {
    expect(unclearCategoryReason("日用")).toBeNull();
    expect(unclearCategoryReason("")).toBeNull();
  });
});
