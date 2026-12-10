// Location: lib/pos/format.ts
const STROOPS_PER_PI = 10_000_000n;

export function formatStroopsToPi(
  raw: string | bigint | number | null | undefined,
  maxDecimals = 4
): string {
  try {
    const bi =
      typeof raw === "bigint"
        ? raw
        : BigInt(String(raw ?? "0").replace(/[^\d-]/g, "") || "0");
    const negative = bi < 0n;
    const abs = negative ? -bi : bi;
    const whole = abs / STROOPS_PER_PI;
    const fracFull = (abs % STROOPS_PER_PI).toString().padStart(7, "0");
    const sliced = fracFull.slice(0, Math.max(0, Math.min(7, maxDecimals)));
    const trimmed = sliced.replace(/0+$/, "");
    const prefix = negative ? "-" : "";
    return trimmed ? `${prefix}${whole}.${trimmed}` : `${prefix}${whole}`;
  } catch {
    return "0";
  }
}

export function piStringToStroops(raw: string | number): string {
  const cleaned = String(raw ?? "").trim();
  if (!cleaned) return "0";
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return "0";
  return BigInt(Math.round(num * 10_000_000)).toString();
}

export function getCurrencyMinorDecimals(currency: string): number {
  const code = String(currency || "USD").trim().toUpperCase();
  if (code === "KWD" || code === "BHD" || code === "OMR") return 3;
  if (code === "JPY" || code === "KRW") return 0;
  return 2;
}

export function formatFiatMinor(
  minor: number | null | undefined,
  currency = "USD"
): string {
  const code = String(currency || "USD").trim().toUpperCase();
  if (code === "PI") return "";
  const decimals = getCurrencyMinorDecimals(code);
  const divisor = Math.pow(10, decimals);
  const value = (Number(minor || 0) / divisor).toFixed(decimals);
  return `${code} ${value}`;
}

export function majorToFiatMinor(raw: string | number, currency = "USD"): number {
  const num = Number(String(raw ?? "").trim());
  if (!Number.isFinite(num) || num < 0) return 0;
  const decimals = getCurrencyMinorDecimals(currency);
  return Math.round(num * Math.pow(10, decimals));
}

export function fiatMinorToMajorInput(
  minor: number | null | undefined,
  currency = "USD"
): string {
  const decimals = getCurrencyMinorDecimals(currency);
  const divisor = Math.pow(10, decimals);
  return (Number(minor || 0) / divisor).toFixed(decimals);
}
