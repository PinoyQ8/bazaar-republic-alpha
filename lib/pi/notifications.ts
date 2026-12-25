// Location: lib/pi/notifications.ts
import { prisma } from "@/lib/prisma";
import { getMeshServerEnv, type MeshNetwork } from "@/lib/pi/paymentEnv";
import dbConnect from "@/lib/dbConnect";
import {
  InAppNotification,
  type NotificationEventType,
} from "@/models/InAppNotification";

const PI_IN_APP_NOTIFICATIONS_URL =
  "https://api.minepi.com/v2/in_app_notifications/notify";
const MAX_BATCH_SIZE = 256;
const DEFAULT_NOTIFY_TIMEOUT_MS = 4500;
const HEX_OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;
const STELLAR_G_ADDRESS_REGEX = /^G[A-Z2-7]{55}$/;
const SYNTHETIC_ELDER_REGEX = /^genesis_elder_\d+$/i;

export interface PiInAppNotificationItem {
  user_uid: string;
  title: string;
  body: string;
  subroute: string;
}

export interface DispatchNotificationsResult {
  attempted: boolean;
  ok: boolean;
  network?: MeshNetwork;
  targetedCount: number;
  deliveredCount: number;
  skippedReason?: string;
  error?: string;
}

/**
 * Resolves ServiceProvider ObjectIds, usernames, or Pioneer UIDs into valid Pi Platform user_uids
 * suitable for `POST /v2/in_app_notifications/notify` (filtering synthetic placeholders and raw G... keys).
 */
export async function resolveNotifiablePiUids(
  candidates: Array<string | null | undefined>
): Promise<string[]> {
  const db = prisma as any;
  const resolved = new Set<string>();

  for (const raw of candidates) {
    const cleaned = String(raw || "").trim();
    if (!cleaned || SYNTHETIC_ELDER_REGEX.test(cleaned)) continue;

    if (HEX_OBJECT_ID_REGEX.test(cleaned) && db?.serviceProvider?.findUnique) {
      const sp = await db.serviceProvider
        .findUnique({ where: { id: cleaned }, select: { providerUid: true } })
        .catch(() => null);
      const spUid = String(sp?.providerUid || "").trim();
      if (
        spUid &&
        !SYNTHETIC_ELDER_REGEX.test(spUid) &&
        !STELLAR_G_ADDRESS_REGEX.test(spUid) &&
        !HEX_OBJECT_ID_REGEX.test(spUid)
      ) {
        resolved.add(spUid);
      }
      continue;
    }

    if (STELLAR_G_ADDRESS_REGEX.test(cleaned)) {
      if (db?.pioneerNode?.findFirst) {
        const node = await db.pioneerNode
          .findFirst({
            where: { walletAddress: cleaned },
            select: { uid: true },
          })
          .catch(() => null);
        const mappedUid = String(node?.uid || "").trim();
        if (mappedUid && !STELLAR_G_ADDRESS_REGEX.test(mappedUid)) {
          resolved.add(mappedUid);
        }
      }
      continue;
    }

    resolved.add(cleaned);
  }

  return Array.from(resolved);
}

/**
 * Dispatches messages to the official Pi App Notification Center via
 * `POST /v2/in_app_notifications/notify` using the network-isolated Pi Platform API key.
 * Always fails open (never throws) so commerce/escrow flows cannot be disrupted by notification errors.
 */
export async function dispatchPiInAppNotifications(params: {
  items: PiInAppNotificationItem[];
  reqHeaders?: { get(name: string): string | null } | null;
  explicitNetwork?: MeshNetwork | null;
  timeoutMs?: number;
}): Promise<DispatchNotificationsResult> {
  const cleanItems = params.items
    .map((item) => ({
      user_uid: String(item.user_uid || "").trim(),
      title: String(item.title || "").trim().slice(0, 120),
      body: String(item.body || "").trim().slice(0, 320),
      subroute:
        typeof item.subroute === "string" && item.subroute.trim().startsWith("/")
          ? item.subroute.trim()
          : "/",
    }))
    .filter((i) => i.user_uid && i.title && i.body);

  if (cleanItems.length === 0) {
    return {
      attempted: false,
      ok: false,
      targetedCount: 0,
      deliveredCount: 0,
      skippedReason: "NO_VALID_RECIPIENTS",
    };
  }

  let env;
  try {
    env = getMeshServerEnv({
      req: params.reqHeaders ? { headers: params.reqHeaders } : null,
      explicitNetwork: params.explicitNetwork ?? null,
      requireApiKey: true,
    });
  } catch (err: unknown) {
    return {
      attempted: false,
      ok: false,
      targetedCount: cleanItems.length,
      deliveredCount: 0,
      skippedReason:
        err instanceof Error ? err.message : "PI_API_KEY_NOT_CONFIGURED",
    };
  }

  const timeoutMs = params.timeoutMs ?? DEFAULT_NOTIFY_TIMEOUT_MS;
  let deliveredCount = 0;

  try {
    for (let i = 0; i < cleanItems.length; i += MAX_BATCH_SIZE) {
      const batch = cleanItems.slice(i, i + MAX_BATCH_SIZE);
      const res = await fetch(PI_IN_APP_NOTIFICATIONS_URL, {
        method: "POST",
        headers: {
          Authorization: `Key ${env.piApiKey}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({ notifications: batch }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          attempted: true,
          ok: false,
          network: env.network,
          targetedCount: cleanItems.length,
          deliveredCount,
          error:
            typeof data?.error === "string"
              ? data.error
              : `HTTP_${res.status}`,
        };
      }

      if (Array.isArray(data?.delivered_notifications)) {
        deliveredCount += data.delivered_notifications.length;
      } else {
        deliveredCount += batch.length;
      }
    }

    return {
      attempted: true,
      ok: true,
      network: env.network,
      targetedCount: cleanItems.length,
      deliveredCount,
    };
  } catch (err: unknown) {
    return {
      attempted: true,
      ok: false,
      network: env.network,
      targetedCount: cleanItems.length,
      deliveredCount,
      error: err instanceof Error ? err.message : "NOTIFICATION_NETWORK_ERROR",
    };
  }
}

export type EscrowNotificationEvent =
  | "ORDER_LOCKED"
  | "SELLER_DELIVERED"
  | "DISPUTE_OPENED"
  | "SELLER_DISPUTE_RESPONSE"
  | "ESCROW_RELEASED"
  | "ESCROW_REFUNDED";

/**
 * Convenience fail-open helper for Bazaar Republic Buyer/Seller escrow lifecycle alerts.
 */
export async function notifyEscrowLifecycleEvent(params: {
  event: EscrowNotificationEvent;
  escrowId: string;
  amountPi?: number | null;
  recipientCandidates: Array<string | null | undefined>;
  excludeUid?: string | null;
  note?: string | null;
  subroute: string;
  reqHeaders?: { get(name: string): string | null } | null;
}): Promise<DispatchNotificationsResult> {
  try {
    const uids = (await resolveNotifiablePiUids(params.recipientCandidates)).filter(
      (u) => !params.excludeUid || u !== params.excludeUid.trim()
    );

    if (uids.length === 0) {
      return {
        attempted: false,
        ok: false,
        targetedCount: 0,
        deliveredCount: 0,
        skippedReason: "NO_NOTIFIABLE_PI_UIDS",
      };
    }

    const amtLabel =
      typeof params.amountPi === "number" &&
      Number.isFinite(params.amountPi) &&
      params.amountPi > 0
        ? `${params.amountPi.toFixed(2).replace(/\.?0+$/, "")} Pi`
        : "Pi";
    const noteSuffix = params.note?.trim()
      ? ` — "${params.note.trim().slice(0, 120)}"`
      : "";

    let title = `Bazaar Escrow Update (${params.escrowId})`;
    let body = `Order ${params.escrowId} (${amtLabel}) updated.${noteSuffix}`;

    switch (params.event) {
      case "ORDER_LOCKED":
        title = `New ${amtLabel} Pi Escrow Order Locked`;
        body = `Order ${params.escrowId} is locked in 48h escrow. Open SoloHost Fulfillment to mark delivered.${noteSuffix}`;
        break;
      case "SELLER_DELIVERED":
        title = `Seller Marked Order Delivered`;
        body = `Order ${params.escrowId} (${amtLabel}) was marked delivered by Seller. Confirm receipt to release Pi or open a dispute.${noteSuffix}`;
        break;
      case "DISPUTE_OPENED":
        title = `Escrow Dispute Opened (${params.escrowId})`;
        body = `Order ${params.escrowId} (${amtLabel}) entered 5-Elder dispute review.${noteSuffix}`;
        break;
      case "SELLER_DISPUTE_RESPONSE":
        title = `Seller Responded to Dispute`;
        body = `The Seller submitted a fulfillment response for disputed order ${params.escrowId}.${noteSuffix}`;
        break;
      case "ESCROW_RELEASED":
        title = `Escrow Released (${amtLabel})`;
        body = `Buyer confirmed delivery for order ${params.escrowId}. Escrow status is now RELEASED.${noteSuffix}`;
        break;
      case "ESCROW_REFUNDED":
        title = `Escrow Refunded (${amtLabel})`;
        body = `Order ${params.escrowId} transitioned to REFUNDED.${noteSuffix}`;
        break;
    }

    // Persist to in-app notification inbox (best-effort, never blocks escrow settlement)
    void (async () => {
      try {
        await dbConnect();
        await InAppNotification.insertMany(
          uids.map((recipientUid) => ({
            recipientUid,
            type: params.event as NotificationEventType,
            title: title.slice(0, 140),
            body: body.slice(0, 360),
            subroute: params.subroute,
            escrowId: params.escrowId,
          })),
          { ordered: false }
        );
      } catch {
        // Non-blocking fallback when MongoDB URI is absent in offline/test environments
      }
    })();

    return await dispatchPiInAppNotifications({
      reqHeaders: params.reqHeaders,
      items: uids.map((user_uid) => ({
        user_uid,
        title,
        body,
        subroute: params.subroute,
      })),
    });
  } catch (err: unknown) {
    console.warn("[PI_ESCROW_NOTIFY_WARN]", err);
    return {
      attempted: false,
      ok: false,
      targetedCount: 0,
      deliveredCount: 0,
      error: err instanceof Error ? err.message : "NOTIFY_EXCEPTION",
    };
  }
}
