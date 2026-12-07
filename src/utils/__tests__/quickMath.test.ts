import { describe, expect, it } from "vitest";
import { evalQuickMath } from "../quickMath";

describe("evalQuickMath", () => {
  it("evaluates basic arithmetic and operator precedence", () => {
    expect(evalQuickMath("2 + 3 * 4")).toBe("14");
    expect(evalQuickMath("(2 + 3) * 4")).toBe("20");
    expect(evalQuickMath("100 / 8")).toBe("12.5");
    expect(evalQuickMath("17 % 5")).toBe("2");
  });

  it("supports commas as decimal separators and negative numbers", () => {
    expect(evalQuickMath("1,5 * 4")).toBe("6");
    expect(evalQuickMath("-12 + 30")).toBe("18");
  });

  it("rejects non-math strings, plain numbers, and division by zero", () => {
    expect(evalQuickMath("42")).toBeNull();
    expect(evalQuickMath("chrome")).toBeNull();
    expect(evalQuickMath("10 / 0")).toBeNull();
    expect(evalQuickMath("(2 + 3")).toBeNull();
  });
});
