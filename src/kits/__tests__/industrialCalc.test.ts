import { describe, expect, it } from "vitest";
import {
  buildIndustrialHandoverReport,
  calcQuoteMargin,
  calcThreePhaseMotor,
  computeModbusCrc16,
  lookupIso286Fit,
  registersToFloat32,
  scaleAnalog420mA,
} from "../industrialCalc";

describe("industrialCalc", () => {
  it("computes standard Modbus RTU CRC-16 accurately", () => {
    // Classic Modbus Read Holding Registers: 01 03 00 00 00 0A -> CRC 0xCDC5 (bytes C5 CD)
    const res = computeModbusCrc16("01 03 00 00 00 0A");
    expect(res).not.toBeNull();
    expect(res!.crcHex).toBe("0xCDC5");
    expect(res!.loHiBytes).toBe("C5 CD");
    expect(res!.byteCount).toBe(6);
    expect(computeModbusCrc16("01 0")).toBeNull();
  });

  it("decodes IEEE-754 Float32 registers in ABCD and CDAB word order", () => {
    // 12.5f = 0x41480000
    expect(registersToFloat32(0x4148, 0x0000, false)).toBeCloseTo(12.5, 4);
    expect(registersToFloat32(0x0000, 0x4148, true)).toBeCloseTo(12.5, 4);
  });

  it("scales 4-20 mA to engineering unit and Siemens 0..27648 raw accurately", () => {
    const mid = scaleAnalog420mA(12, 0, 10); // 50% of 0..10 bar = 5.0 bar
    expect(mid.pct).toBeCloseTo(50, 2);
    expect(mid.eng).toBeCloseTo(5.0, 2);
    expect(mid.siemensRaw).toBe(13824);
    expect(mid.underRange).toBe(false);

    const fault = scaleAnalog420mA(2.0, 0, 10);
    expect(fault.underRange).toBe(true);
  });

  it("looks up ISO 286 fits with correct clearance vs interference classification", () => {
    const clearance = lookupIso286Fit(25, "H7/g6");
    expect(clearance.fitType).toBe("Clearance");
    expect(clearance.minClearanceUm).toBe(7);

    const press = lookupIso286Fit(25, "H7/p6");
    expect(press.fitType).toBe("Interference");
    expect(press.maxClearanceUm).toBeLessThan(0);
  });

  it("calculates 3-phase motor nominal current and quote margins", () => {
    const motor = calcThreePhaseMotor(7.5, 400, 0.85, 0.9);
    expect(motor.currentA).toBeGreaterThan(13);
    expect(motor.currentA).toBeLessThan(16);
    expect(motor.breakerA).toBeGreaterThanOrEqual(20);

    const quote = calcQuoteMargin(1000, 10, 50, 10, 30, 10);
    expect(quote.directCost).toBe(1500);
    expect(quote.totalCost).toBeCloseTo(1650, 2);
    expect(quote.listPrice).toBeCloseTo(1650 / 0.7, 2);
    expect(quote.floorPrice).toBeCloseTo(quote.listPrice * 0.9, 2);
  });

  it("builds a clean Markdown handover report", () => {
    const md = buildIndustrialHandoverReport(null, [
      { id: "1", text: "Check S7-1200 Profinet cable", done: false, createdAt: 1 },
    ]);
    expect(md).toContain("VELIQ Shift & Commissioning Handover");
    expect(md).toContain("Check S7-1200 Profinet cable");
  });
});
