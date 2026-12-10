// Location: lib/pos/wholesale-restock.ts
import crypto from "crypto";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkPioneerSanction } from "@/lib/solohost-auth";

export interface PasskeyAssertionInput {
  credentialId?: string;
  id?: string;
  rawId?: string;
  clientDataJSON?: string;
  authenticatorData?: string;
  signature?: string;
  response?: {
    clientDataJSON?: string;
    authenticatorData?: string;
    signature?: string;
  };
}

export type PasskeyVerifyResult =
  | {
      ok: true;
      pioneerUid: string;
      credentialId: string;
      counter: number;
    }
  | {
      ok: false;
      status: 400 | 401 | 403 | 404;
      error: string;
    };

function decodeBase64Any(raw: string): Buffer | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  try {
    const normalized = cleaned.replace(/-/g, "+").replace(/_/g, "/");
    const padded =
      normalized.length % 4 === 0
        ? normalized
        : normalized + "=".repeat(4 - (normalized.length % 4));
    return Buffer.from(padded, "base64");
  } catch {
    return null;
  }
}

function buildCredentialIdCandidates(rawId: string): string[] {
  const trimmed = rawId.trim();
  const candidates = new Set<string>([trimmed]);
  const buf = decodeBase64Any(trimmed);
  if (buf && buf.length > 0) {
    candidates.add(buf.toString("base64url"));
    candidates.add(buf.toString("base64"));
  }
  return Array.from(candidates);
}

/**
 * Cryptographically verifies a WebAuthn Passkey assertion against MongoDB `PasskeyCredential`
 * SPKI public key and enforces `PioneerNode` sanctions. Rejects simulated/client-forged assertions.
 */
export async function verifyWholesalePasskeyAssertion(
  _req: NextRequest,
  assertion: PasskeyAssertionInput | null | undefined
): Promise<PasskeyVerifyResult> {
  if (!assertion || typeof assertion !== "object") {
    return { ok: false, status: 401, error: "PASSKEY_ASSERTION_REQUIRED" };
  }

  const rawCredentialId = (
    assertion.credentialId ||
    assertion.id ||
    assertion.rawId ||
    ""
  ).trim();
  const clientDataRaw = (
    assertion.response?.clientDataJSON ||
    assertion.clientDataJSON ||
    ""
  ).trim();
  const authenticatorDataRaw = (
    assertion.response?.authenticatorData ||
    assertion.authenticatorData ||
    ""
  ).trim();
  const signatureRaw = (
    assertion.response?.signature ||
    assertion.signature ||
    ""
  ).trim();

  if (
    !rawCredentialId ||
    rawCredentialId.startsWith("knox-s23-") ||
    !clientDataRaw ||
    !authenticatorDataRaw ||
    !signatureRaw
  ) {
    return {
      ok: false,
      status: 401,
      error: "INVALID_OR_SIMULATED_PASSKEY_ASSERTION",
    };
  }

  const clientDataBuf = decodeBase64Any(clientDataRaw);
  const authDataBuf = decodeBase64Any(authenticatorDataRaw);
  const sigBuf = decodeBase64Any(signatureRaw);
  if (!clientDataBuf || !authDataBuf || !sigBuf || authDataBuf.length < 37) {
    return { ok: false, status: 400, error: "MALFORMED_WEBAUTHN_PAYLOAD" };
  }

  let parsedClientData: { type?: unknown; challenge?: unknown } | null = null;
  try {
    parsedClientData = JSON.parse(clientDataBuf.toString("utf8"));
  } catch {
    return { ok: false, status: 400, error: "INVALID_CLIENT_DATA_JSON" };
  }

  if (parsedClientData?.type !== "webauthn.get") {
    return { ok: false, status: 400, error: "INVALID_WEBAUTHN_TYPE" };
  }

  const db = prisma as any;
  const candidateIds = buildCredentialIdCandidates(rawCredentialId);
  const credential = await db.passkeyCredential
    ?.findFirst?.({
      where: { credentialId: { in: candidateIds } },
    })
    .catch(() => null);

  if (!credential || typeof credential.publicKey !== "string") {
    return { ok: false, status: 404, error: "PASSKEY_CREDENTIAL_NOT_FOUND" };
  }

  const pubKeyBuf = decodeBase64Any(credential.publicKey);
  if (!pubKeyBuf) {
    return { ok: false, status: 401, error: "PASSKEY_PUBLIC_KEY_CORRUPT" };
  }

  let spkiKey: crypto.KeyObject;
  try {
    spkiKey = crypto.createPublicKey({
      key: pubKeyBuf,
      format: "der",
      type: "spki",
    });
  } catch {
    return { ok: false, status: 401, error: "PASSKEY_SPKI_KEY_REQUIRED" };
  }

  const clientDataHash = crypto
    .createHash("sha256")
    .update(clientDataBuf)
    .digest();
  const signedPayload = Buffer.concat([authDataBuf, clientDataHash]);
  const sigOk = crypto.verify("sha256", signedPayload, spkiKey, sigBuf);

  if (!sigOk) {
    return { ok: false, status: 401, error: "PASSKEY_SIGNATURE_INVALID" };
  }

  const boundNode = await db.pioneerNode
    ?.findUnique?.({
      where: { uid: credential.pioneerUid },
    })
    .catch(() => null);

  if (!boundNode) {
    return { ok: false, status: 404, error: "BOUND_PIONEER_NOT_FOUND" };
  }

  const sanction = checkPioneerSanction(boundNode);
  if (sanction.blocked) {
    return { ok: false, status: 403, error: sanction.error };
  }

  const updatedCred = await db.passkeyCredential.update({
    where: { id: credential.id },
    data: { counter: { increment: 1 } },
  });

  return {
    ok: true,
    pioneerUid: boundNode.uid,
    credentialId: updatedCred.credentialId,
    counter: updatedCred.counter,
  };
}

export interface WholesaleCreditResult {
  credited: boolean;
  alreadyCredited?: boolean;
  reason?: string;
  sku?: string;
  quantity?: number;
  productId?: string;
  balanceAfter?: number;
  movementId?: string;
}

/**
 * Idempotently credits `Product.stockQty` and appends an immutable `StockMovement(WHOLESALE_DELIVERY)`
 * inside an active Prisma `$transaction` when a B2B wholesale restock escrow delivery is confirmed/released.
 */
export async function creditWholesaleRestockDeliveryTx(
  tx: any,
  params: {
    escrowId: string;
    actorStaffId?: string | null;
    note?: string;
  }
): Promise<WholesaleCreditResult> {
  const escrow = await tx.escrowLock.findUnique({
    where: { escrowId: params.escrowId },
  });

  if (!escrow) {
    return { credited: false, reason: "ESCROW_NOT_FOUND" };
  }

  const sku =
    typeof escrow.restockSku === "string"
      ? escrow.restockSku.trim().toUpperCase()
      : "";
  const qty = Number(escrow.restockQty || 0);

  if (!sku || !Number.isFinite(qty) || qty <= 0) {
    return { credited: false, reason: "NOT_A_WHOLESALE_RESTOCK_ESCROW" };
  }

  if (escrow.restockCreditedAt) {
    return {
      credited: false,
      alreadyCredited: true,
      sku,
      quantity: qty,
    };
  }

  // Atomic idempotent claim prevents double-crediting across concurrent release/confirm calls
  const claim = await tx.escrowLock.updateMany({
    where: {
      id: escrow.id,
      restockCreditedAt: null,
    },
    data: {
      restockCreditedAt: new Date(),
    },
  });

  if (claim.count === 0) {
    return {
      credited: false,
      alreadyCredited: true,
      sku,
      quantity: qty,
    };
  }

  const product = await tx.product.findUnique({
    where: { sku },
  });

  if (!product) {
    // Revert credit marker so operator can create the SKU and re-confirm cleanly
    await tx.escrowLock.update({
      where: { id: escrow.id },
      data: { restockCreditedAt: null },
    });
    return {
      credited: false,
      reason: `PRODUCT_SKU_NOT_FOUND:${sku}`,
      sku,
      quantity: qty,
    };
  }

  let resolvedActorStaffId = params.actorStaffId || null;
  if (!resolvedActorStaffId) {
    const linkedStaff = await tx.staffMember
      .findFirst({
        where: {
          OR: [
            { pioneerUid: escrow.consumerUid, isActive: true },
            { staffRole: "OWNER", isActive: true },
            { isActive: true },
          ],
        },
        select: { id: true },
      })
      .catch(() => null);
    resolvedActorStaffId = linkedStaff?.id || null;
  }

  const updatedProduct = await tx.product.update({
    where: { id: product.id },
    data: {
      stockQty: { increment: qty },
    },
    select: { id: true, sku: true, stockQty: true },
  });

  let movementId: string | undefined;
  if (resolvedActorStaffId) {
    const movement = await tx.stockMovement.create({
      data: {
        productId: updatedProduct.id,
        deltaQty: qty,
        balanceAfter: updatedProduct.stockQty,
        reason: "WHOLESALE_DELIVERY",
        actorStaffId: resolvedActorStaffId,
        note:
          params.note ||
          `B2B wholesale delivery confirmed (Escrow ${escrow.escrowId})`,
      },
      select: { id: true },
    });
    movementId = movement.id;
  }

  return {
    credited: true,
    sku: updatedProduct.sku,
    quantity: qty,
    productId: updatedProduct.id,
    balanceAfter: updatedProduct.stockQty,
    movementId,
  };
}
