/**
 * Safe recursive-descent arithmetic evaluator for instant launcher math (zero eval/Function).
 */
export function evalQuickMath(expr: string): string | null {
  const cleaned = expr.trim().replace(/,/g, ".");
  if (!cleaned || !/^[0-9+\-*/().%\s]+$/.test(cleaned) || !/[+\-*/%]/.test(cleaned)) {
    return null;
  }
  try {
    let pos = 0;
    const ws = () => {
      while (pos < cleaned.length && cleaned[pos] === " ") pos++;
    };
    const parseExpr = (): number => {
      let v = parseTerm();
      while (true) {
        ws();
        if (cleaned[pos] === "+") {
          pos++;
          v += parseTerm();
        } else if (cleaned[pos] === "-") {
          pos++;
          v -= parseTerm();
        } else {
          break;
        }
      }
      return v;
    };
    const parseTerm = (): number => {
      let v = parseFactor();
      while (true) {
        ws();
        if (cleaned[pos] === "*") {
          pos++;
          v *= parseFactor();
        } else if (cleaned[pos] === "/") {
          pos++;
          v /= parseFactor();
        } else if (cleaned[pos] === "%") {
          pos++;
          v %= parseFactor();
        } else {
          break;
        }
      }
      return v;
    };
    const parseFactor = (): number => {
      ws();
      if (cleaned[pos] === "(") {
        pos++;
        const v = parseExpr();
        ws();
        if (cleaned[pos] !== ")") throw new Error(")");
        pos++;
        return v;
      }
      if (cleaned[pos] === "-") {
        pos++;
        return -parseFactor();
      }
      if (cleaned[pos] === "+") {
        pos++;
        return parseFactor();
      }
      const start = pos;
      while (pos < cleaned.length && /[0-9.]/.test(cleaned[pos])) pos++;
      if (start === pos) throw new Error("nan");
      const n = Number(cleaned.slice(start, pos));
      if (!Number.isFinite(n)) throw new Error("nan");
      return n;
    };
    const res = parseExpr();
    ws();
    if (pos !== cleaned.length || !Number.isFinite(res)) return null;
    return Number.isInteger(res) ? String(res) : String(Number(res.toFixed(6)));
  } catch {
    return null;
  }
}
