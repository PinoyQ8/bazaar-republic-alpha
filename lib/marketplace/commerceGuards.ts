// Location: lib/marketplace/commerceGuards.ts
// Pure, deterministic security & validation guards for P2 Marketplace UX:
//  1. Hardened listing & dispute-evidence media validation (blocks SVG XSS & SSRF URLs)
//  2. Order-scoped Buyer <-> Seller messaging authorization (read-only for assigned 5-Elder jury)
//  3. Verified post-escrow review rules (strictly RELEASED escrows, buyer-only, 1 per order)

export const MAX_MEDIA_DATA_URI_BYTES = 350_000; // 350 KB cap for inline compressed raster photos
export const MAX_MEDIA_URL_LENGTH = 2_048;
export const MAX_ORDER_MESSAGE_LENGTH = 800;
export const MAX_REVIEW_COMMENT_LENGTH = 500;

const ALLOWED_DATA_URI_PREFIX = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i;
const PRIVATE_OR_LOCAL_HOST_REGEX =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|::1|\[::1\]|172\.(1[6-9]|2\d|3[01])\.)/i;

export interface MediaValidationResult {
  valid: boolean;
  normalizedUrl: string;
  kind: "EMPTY" | "HTTPS_URL" | "DATA_URI";
  error?: string;
}

/**
 * Validates optional product or dispute-evidence photo input.
 * - Accepts empty string (optional media).
 * - Accepts HTTPS URLs pointing to public hostnames (blocks HTTP, javascript:, file:, private/SSRF hosts).
 * - Accepts compressed raster data URIs (`image/jpeg`, `image/png`, `image/webp`) <= 350 KB.
 * - Explicitly blocks `image/svg+xml` to prevent embedded script XSS.
 */
export function validateMarketplaceMediaUrl(raw: unknown): MediaValidationResult {
  if (raw === null || raw === undefined) {
    return { valid: true, normalizedUrl: "", kind: "EMPTY" };
  }

  const trimmed = String(raw).trim();
  if (!trimmed) {
    return { valid: true, normalizedUrl: "", kind: "EMPTY" };
  }

  if (trimmed.toLowerCase().startsWith("data:")) {
    const match = ALLOWED_DATA_URI_PREFIX.exec(trimmed);
    if (!match) {
      return {
        valid: false,
        normalizedUrl: "",
        kind: "DATA_URI",
        error: "UNSUPPORTED_MEDIA_TYPE: Only JPEG, PNG, or WebP images are permitted.",
      };
    }

    const base64Payload = match[2].replace(/\s+/g, "");
    const approxBytes = Math.floor((base64Payload.length * 3) / 4);
    if (approxBytes <= 0 || approxBytes > MAX_MEDIA_DATA_URI_BYTES) {
      return {
        valid: false,
        normalizedUrl: "",
        kind: "DATA_URI",
        error: `MEDIA_TOO_LARGE: Inline image must be <= ${Math.round(MAX_MEDIA_DATA_URI_BYTES / 1000)} KB.`,
      };
    }

    return {
      valid: true,
      normalizedUrl: `data:image/${match[1].toLowerCase() === "jpg" ? "jpeg" : match[1].toLowerCase()};base64,${base64Payload}`,
      kind: "DATA_URI",
    };
  }

  if (trimmed.length > MAX_MEDIA_URL_LENGTH) {
    return {
      valid: false,
      normalizedUrl: "",
      kind: "HTTPS_URL",
      error: "MEDIA_URL_TOO_LONG",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalizedUrl: "",
      kind: "HTTPS_URL",
      error: "INVALID_MEDIA_URL: Provide a valid https:// image URL or upload a photo.",
    };
  }

  if (parsed.protocol !== "https:") {
    return {
      valid: false,
      normalizedUrl: "",
      kind: "HTTPS_URL",
      error: "INSECURE_MEDIA_PROTOCOL: Only https:// image URLs are allowed.",
    };
  }

  if (!parsed.hostname || PRIVATE_OR_LOCAL_HOST_REGEX.test(parsed.hostname)) {
    return {
      valid: false,
      normalizedUrl: "",
      kind: "HTTPS_URL",
      error: "RESTRICTED_MEDIA_HOST: Local or private network image URLs are blocked.",
    };
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    kind: "HTTPS_URL",
  };
}

export interface OrderMessageAccessInput {
  callerUid: string;
  callerUsername?: string | null;
  isSteward: boolean;
  buyerUid?: string | null;
  sellerUid?: string | null;
  isDisputed: boolean;
  selectedElders?: string[];
}

export interface OrderMessageAccessDecision {
  canRead: boolean;
  canWrite: boolean;
  role: "BUYER" | "SELLER" | "ELDER_READONLY" | "STEWARD_READONLY" | "DENIED";
  reason: string;
}

function sameIdentity(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = String(a || "").trim().toLowerCase();
  const y = String(b || "").trim().toLowerCase();
  return Boolean(x && y && x === y);
}

/**
 * Enforces strict order-scoped messaging permissions:
 * - Buyer & Seller: read + write
 * - Selected 5-Elder juror (only when disputed): read-only evidence inspection
 * - Steward / Founder: read-only audit access
 * - Unrelated users: denied
 */
export function canAccessOrderMessages(
  input: OrderMessageAccessInput
): OrderMessageAccessDecision {
  const isBuyer =
    sameIdentity(input.callerUid, input.buyerUid) ||
    sameIdentity(input.callerUsername, input.buyerUid);
  if (isBuyer) {
    return {
      canRead: true,
      canWrite: true,
      role: "BUYER",
      reason: "Order buyer authorized for messaging.",
    };
  }

  const isSeller =
    sameIdentity(input.callerUid, input.sellerUid) ||
    sameIdentity(input.callerUsername, input.sellerUid);
  if (isSeller) {
    return {
      canRead: true,
      canWrite: true,
      role: "SELLER",
      reason: "Order seller authorized for messaging.",
    };
  }

  if (input.isDisputed && Array.isArray(input.selectedElders)) {
    const isAssignedElder = input.selectedElders.some(
      (elder) =>
        sameIdentity(elder, input.callerUid) ||
        sameIdentity(elder, input.callerUsername)
    );
    if (isAssignedElder) {
      return {
        canRead: true,
        canWrite: false,
        role: "ELDER_READONLY",
        reason: "Assigned 5-Elder juror has read-only dispute evidence access.",
      };
    }
  }

  if (input.isSteward) {
    return {
      canRead: true,
      canWrite: false,
      role: "STEWARD_READONLY",
      reason: "Steward/Founder has read-only audit inspection access.",
    };
  }

  return {
    canRead: false,
    canWrite: false,
    role: "DENIED",
    reason: "Only the order buyer, seller, or assigned dispute jurors may view this thread.",
  };
}

export function validateOrderMessageInput(input: {
  body: unknown;
  evidenceImageUrl?: unknown;
}):
  | { ok: true; body: string; evidenceImageUrl: string }
  | { ok: false; error: string } {
  const cleanBody = String(input.body ?? "").trim();
  if (!cleanBody) {
    return { ok: false, error: "EMPTY_MESSAGE: Message text is required." };
  }
  if (cleanBody.length > MAX_ORDER_MESSAGE_LENGTH) {
    return {
      ok: false,
      error: `MESSAGE_TOO_LONG: Keep messages under ${MAX_ORDER_MESSAGE_LENGTH} characters.`,
    };
  }

  const media = validateMarketplaceMediaUrl(input.evidenceImageUrl);
  if (!media.valid) {
    return { ok: false, error: media.error || "INVALID_EVIDENCE_MEDIA" };
  }

  return {
    ok: true,
    body: cleanBody,
    evidenceImageUrl: media.normalizedUrl,
  };
}

export interface VerifiedReviewValidationInput {
  escrowStatus: string;
  isBuyer: boolean;
  alreadyReviewed: boolean;
  rating: unknown;
  comment?: unknown;
}

export function validateVerifiedReviewInput(
  input: VerifiedReviewValidationInput
):
  | { ok: true; rating: number; comment: string }
  | { ok: false; error: string; status: number } {
  if (!input.isBuyer) {
    return {
      ok: false,
      error: "BUYER_ONLY_REVIEW: Only the verified escrow buyer can submit a review.",
      status: 403,
    };
  }

  const statusUpper = String(input.escrowStatus || "").trim().toUpperCase();
  if (statusUpper !== "RELEASED") {
    return {
      ok: false,
      error: `ESCROW_NOT_COMPLETED: Verified reviews unlock only after escrow is RELEASED (current: ${statusUpper || "UNKNOWN"}).`,
      status: 409,
    };
  }

  if (input.alreadyReviewed) {
    return {
      ok: false,
      error: "DUPLICATE_REVIEW: This completed escrow has already been reviewed.",
      status: 409,
    };
  }

  const numericRating = Number(input.rating);
  if (
    !Number.isInteger(numericRating) ||
    numericRating < 1 ||
    numericRating > 5
  ) {
    return {
      ok: false,
      error: "INVALID_RATING: Rating must be an integer from 1 to 5.",
      status: 400,
    };
  }

  const cleanComment = String(input.comment ?? "").trim();
  if (cleanComment.length > MAX_REVIEW_COMMENT_LENGTH) {
    return {
      ok: false,
      error: `COMMENT_TOO_LONG: Review comment must be <= ${MAX_REVIEW_COMMENT_LENGTH} characters.`,
      status: 400,
    };
  }

  return {
    ok: true,
    rating: numericRating,
    comment: cleanComment,
  };
}

export interface SellerRatingSummary {
  averageRating: number;
  totalReviews: number;
  fiveStarPct: number;
}

export function computeSellerRatingSummary(
  ratings: number[]
): SellerRatingSummary {
  const valid = ratings.filter((r) => Number.isFinite(r) && r >= 1 && r <= 5);
  if (valid.length === 0) {
    return { averageRating: 0, totalReviews: 0, fiveStarPct: 0 };
  }
  const sum = valid.reduce((acc, r) => acc + r, 0);
  const fiveStars = valid.filter((r) => r === 5).length;
  return {
    averageRating: Number((sum / valid.length).toFixed(2)),
    totalReviews: valid.length,
    fiveStarPct: Math.round((fiveStars / valid.length) * 100),
  };
}
