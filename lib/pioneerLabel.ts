// Location: lib/pioneerLabel.ts
export interface PioneerIdentityLike {
  uid?: string | null;
  username?: string | null;
  role?: string | null;
  tier?: string | null;
  customLabel?: string | null;
}

export function formatPioneerLabel(
  pioneer?: PioneerIdentityLike | null,
  customLabel?: string
): string {
  const explicitLabel = (customLabel || pioneer?.customLabel || "").trim();
  if (explicitLabel) return explicitLabel;

  const cleanUsername = (pioneer?.username || "").replace(/^@+/, "").trim();
  if (cleanUsername) return `@${cleanUsername}`;

  const roleUpper = String(pioneer?.role || "").toUpperCase();
  if (roleUpper.includes("FOUNDER")) return "Founder Anchor";

  if (pioneer?.uid) {
    return `Pioneer ${pioneer.uid.slice(0, 5)}...${pioneer.uid.slice(-4)}`;
  }

  return "Guest / Unsynced";
}