import type { IndustrialNetworkSnapshot, QuickNote } from "../types/dock";

/** Computes standard Modbus RTU CRC-16 (poly 0xA001, init 0xFFFF) from hex bytes like "01 03 00 00 00 0A". */
export function computeModbusCrc16(hexInput: string): {
  crcHex: string;
  loHiBytes: string;
  byteCount: number;
} | null {
  const clean = hexInput.replace(/[^0-9a-fA-F]/g, "");
  if (clean.length < 2 || clean.length % 2 !== 0) return null;
  let crc = 0xffff;
  const byteCount = clean.length / 2;
  for (let i = 0; i < clean.length; i += 2) {
    const b = parseInt(clean.slice(i, i + 2), 16);
    crc ^= b;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x0001) !== 0) {
        crc = (crc >> 1) ^ 0xa001;
      } else {
        crc >>= 1;
      }
    }
  }
  const lo = crc & 0xff;
  const hi = (crc >> 8) & 0xff;
  return {
    crcHex: `0x${crc.toString(16).toUpperCase().padStart(4, "0")}`,
    loHiBytes: `${lo.toString(16).toUpperCase().padStart(2, "0")} ${hi
      .toString(16)
      .toUpperCase()
      .padStart(2, "0")}`,
    byteCount,
  };
}

/** Converts two 16-bit Modbus registers to IEEE-754 Float32 (ABCD big-endian or CDAB word-swapped). */
export function registersToFloat32(
  reg0: number,
  reg1: number,
  swapWords = false
): number {
  const buf = new ArrayBuffer(4);
  const view = new DataView(buf);
  const hi = (swapWords ? reg1 : reg0) & 0xffff;
  const lo = (swapWords ? reg0 : reg1) & 0xffff;
  view.setUint16(0, hi, false);
  view.setUint16(2, lo, false);
  return view.getFloat32(0, false);
}

/** Scales 4–20 mA sensor current to engineering units and standard Siemens (0..27648) / 15-bit (0..32767) PLC raw values. */
export function scaleAnalog420mA(
  ma: number,
  minEng: number,
  maxEng: number
): {
  pct: number;
  eng: number;
  siemensRaw: number;
  raw15Bit: number;
  underRange: boolean;
} {
  const pct = ((ma - 4) / 16) * 100;
  const eng = minEng + ((ma - 4) / 16) * (maxEng - minEng);
  const siemensRaw = Math.round(((ma - 4) / 16) * 27648);
  const raw15Bit = Math.round(((ma - 4) / 16) * 32767);
  return { pct, eng, siemensRaw, raw15Bit, underRange: ma < 3.8 };
}

export type Iso286FitCode = "H7/g6" | "H7/f7" | "H7/h6" | "H7/k6" | "H7/p6";

export interface Iso286FitResult {
  diameterMm: number;
  fitCode: Iso286FitCode;
  holeMinUm: number;
  holeMaxUm: number;
  shaftMinUm: number;
  shaftMaxUm: number;
  minClearanceUm: number;
  maxClearanceUm: number;
  fitType: "Clearance" | "Transition" | "Interference";
  callout: string;
}

interface IsoBand {
  maxD: number;
  H7: [number, number];
  g6: [number, number];
  f7: [number, number];
  h6: [number, number];
  k6: [number, number];
  p6: [number, number];
}

// Standard ISO 286-2 tolerance bands in microns (µm) covering Ø3–Ø180 mm
const ISO_286_BANDS: ReadonlyArray<IsoBand> = [
  { maxD: 6, H7: [0, 12], g6: [-12, -4], f7: [-22, -10], h6: [-8, 0], k6: [1, 9], p6: [12, 20] },
  { maxD: 10, H7: [0, 15], g6: [-14, -5], f7: [-28, -13], h6: [-9, 0], k6: [1, 10], p6: [15, 24] },
  { maxD: 18, H7: [0, 18], g6: [-17, -6], f7: [-34, -16], h6: [-11, 0], k6: [1, 12], p6: [18, 29] },
  { maxD: 30, H7: [0, 21], g6: [-20, -7], f7: [-41, -20], h6: [-13, 0], k6: [2, 15], p6: [22, 35] },
  { maxD: 50, H7: [0, 25], g6: [-25, -9], f7: [-50, -25], h6: [-16, 0], k6: [2, 18], p6: [26, 42] },
  { maxD: 80, H7: [0, 30], g6: [-29, -10], f7: [-60, -30], h6: [-19, 0], k6: [2, 21], p6: [32, 51] },
  { maxD: 120, H7: [0, 35], g6: [-34, -12], f7: [-71, -36], h6: [-22, 0], k6: [3, 25], p6: [37, 59] },
  { maxD: 180, H7: [0, 40], g6: [-39, -14], f7: [-83, -43], h6: [-25, 0], k6: [3, 28], p6: [43, 68] },
];

export function lookupIso286Fit(
  diameterMm: number,
  fitCode: Iso286FitCode
): Iso286FitResult {
  const d = Math.max(3, Math.min(180, diameterMm || 20));
  const band = ISO_286_BANDS.find((b) => d <= b.maxD) ?? ISO_286_BANDS[ISO_286_BANDS.length - 1];
  const [holeMinUm, holeMaxUm] = band.H7;
  const shaftKey = fitCode.split("/")[1] as keyof Omit<IsoBand, "maxD" | "H7">;
  const [shaftMinUm, shaftMaxUm] = band[shaftKey];

  const minClearanceUm = holeMinUm - shaftMaxUm;
  const maxClearanceUm = holeMaxUm - shaftMinUm;
  const fitType: Iso286FitResult["fitType"] =
    minClearanceUm >= 0
      ? "Clearance"
      : maxClearanceUm <= 0
      ? "Interference"
      : "Transition";

  return {
    diameterMm: d,
    fitCode,
    holeMinUm,
    holeMaxUm,
    shaftMinUm,
    shaftMaxUm,
    minClearanceUm,
    maxClearanceUm,
    fitType,
    callout: `Ø${d} ${fitCode} (Hole +${holeMaxUm}/${holeMinUm}µm · Shaft ${shaftMaxUm >= 0 ? "+" : ""}${shaftMaxUm}/${shaftMinUm}µm)`,
  };
}

/** 3-Phase AC induction motor current (A), recommended copper cable (mm²) & overload relay hint. */
export function calcThreePhaseMotor(
  kw: number,
  voltageV = 400,
  cosPhi = 0.85,
  efficiency = 0.9
): {
  currentA: number;
  cableMm2: string;
  breakerA: number;
} {
  const p = Math.max(0.1, kw || 0);
  const v = Math.max(110, voltageV || 400);
  const pf = Math.max(0.5, Math.min(1, cosPhi || 0.85));
  const eff = Math.max(0.5, Math.min(1, efficiency || 0.9));
  const currentA = (p * 1000) / (Math.sqrt(3) * v * pf * eff);

  const cableTable: Array<[number, string]> = [
    [13, "1.5 mm²"],
    [18, "2.5 mm²"],
    [25, "4 mm²"],
    [32, "6 mm²"],
    [45, "10 mm²"],
    [63, "16 mm²"],
    [85, "25 mm²"],
    [110, "35 mm²"],
    [145, "50 mm²"],
  ];
  const cableMm2 =
    cableTable.find(([maxA]) => currentA <= maxA)?.[1] ?? "70+ mm²";
  const breakerSizes = [2, 4, 6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160];
  const breakerA =
    breakerSizes.find((a) => a >= currentA * 1.25) ?? Math.ceil(currentA * 1.25);

  return { currentA, cableMm2, breakerA };
}

/** B2B Quote / BOM Cost, Target Margin & Discount Floor Calculator. */
export function calcQuoteMargin(
  materialCost: number,
  laborHours: number,
  laborRate: number,
  overheadPct: number,
  targetMarginPct: number,
  maxDiscountPct: number
): {
  directCost: number;
  totalCost: number;
  listPrice: number;
  netProfit: number;
  floorPrice: number;
  floorMarginPct: number;
} {
  const mat = Math.max(0, materialCost || 0);
  const lab = Math.max(0, laborHours || 0) * Math.max(0, laborRate || 0);
  const directCost = mat + lab;
  const totalCost = directCost * (1 + Math.max(0, overheadPct || 0) / 100);
  const margin = Math.max(0, Math.min(85, targetMarginPct || 0)) / 100;
  const listPrice = margin < 1 ? totalCost / (1 - margin) : totalCost;
  const netProfit = listPrice - totalCost;
  const disc = Math.max(0, Math.min(50, maxDiscountPct || 0)) / 100;
  const floorPrice = listPrice * (1 - disc);
  const floorMarginPct = floorPrice > 0 ? ((floorPrice - totalCost) / floorPrice) * 100 : 0;
  return { directCost, totalCost, listPrice, netProfit, floorPrice, floorMarginPct };
}

/** Generates a timestamped Shift / Commissioning Handover Markdown report (offline-safe). */
export function buildIndustrialHandoverReport(
  netSnap: IndustrialNetworkSnapshot | null,
  notes: ReadonlyArray<QuickNote>
): string {
  const ts = new Date().toLocaleString();
  const lines: string[] = [
    `# VELIQ Shift & Commissioning Handover`,
    `Generated: ${ts}`,
    ``,
    `## Network & Serial Interfaces`,
  ];

  if (netSnap && netSnap.adapters.length > 0) {
    for (const ad of netSnap.adapters) {
      lines.push(`- **${ad.name}** (${ad.isEthernet ? "Ethernet" : "Wi-Fi"}): \`${ad.ipv4}/${ad.prefixLen}\``);
    }
  } else {
    lines.push(`- No active IPv4 adapters captured.`);
  }

  if (netSnap && (netSnap.serialPorts ?? []).length > 0) {
    lines.push(`- **Serial / COM Ports**: ${netSnap.serialPorts!.map((p) => p.port).join(", ")}`);
  }

  lines.push(``, `## PLC / HMI / Robot Reachability`);
  if (netSnap && netSnap.devices.length > 0) {
    for (const dev of netSnap.devices) {
      const icon = dev.online ? "ONLINE" : dev.subnetMismatch ? "SUBNET_MISMATCH" : "OFFLINE";
      lines.push(
        `- [${icon}] **${dev.label}** (\`${dev.host}${dev.port ? `:${dev.port}` : ""}\`, ${dev.protocol.toUpperCase()}) — ${dev.detail}`
      );
    }
  } else {
    lines.push(`- No configured endpoints probed.`);
  }

  const openNotes = notes.filter((n) => !n.done);
  const doneNotes = notes.filter((n) => n.done);
  lines.push(``, `## Open Field / Commissioning Items (${openNotes.length})`);
  if (openNotes.length === 0) {
    lines.push(`- None`);
  } else {
    for (const n of openNotes.slice(0, 15)) {
      lines.push(`- [ ] ${n.text}`);
    }
  }
  if (doneNotes.length > 0) {
    lines.push(``, `## Completed (${doneNotes.length})`);
    for (const n of doneNotes.slice(0, 10)) {
      lines.push(`- [x] ${n.text}`);
    }
  }

  return lines.join("\n");
}
