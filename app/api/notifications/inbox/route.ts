// Location: app/api/notifications/inbox/route.ts
// Authenticated Pioneer In-App Notification Center API (GET inbox + PATCH mark read).

import { NextRequest, NextResponse } from "next/server";
import dbConnect from "@/lib/dbConnect";
import { verifyEscrowCaller } from "@/lib/escrow/escrowAuth";
import { InAppNotification } from "@/models/InAppNotification";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  try {
    const authRes = await verifyEscrowCaller(req, null);
    if (!authRes.ok) {
      return NextResponse.json(
        { success: false, error: authRes.error },
        { status: authRes.status }
      );
    }
    const { caller } = authRes;

    await dbConnect();
    const recipientFilter = caller.username
      ? { recipientUid: { $in: [caller.uid, caller.username] } }
      : { recipientUid: caller.uid };

    const items = await InAppNotification.find(recipientFilter)
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    const unreadCount = items.filter((n: any) => !n.readAt).length;

    return NextResponse.json({
      success: true,
      unreadCount,
      notifications: items.map((n: any) => ({
        id: String(n._id),
        type: n.type,
        title: n.title,
        body: n.body,
        subroute: n.subroute || "/dashboard",
        escrowId: n.escrowId || "",
        readAt: n.readAt || null,
        createdAt: n.createdAt,
      })),
    });
  } catch (err: unknown) {
    console.error("[GET /api/notifications/inbox]:", err);
    return NextResponse.json(
      {
        success: false,
        error: "NOTIFICATION_INBOX_ERROR",
        message: err instanceof Error ? err.message : "Failed to load notifications.",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const authRes = await verifyEscrowCaller(req, body);
    if (!authRes.ok) {
      return NextResponse.json(
        { success: false, error: authRes.error },
        { status: authRes.status }
      );
    }
    const { caller } = authRes;

    await dbConnect();
    const recipientFilter = caller.username
      ? { recipientUid: { $in: [caller.uid, caller.username] } }
      : { recipientUid: caller.uid };

    const now = new Date();
    if (body?.markAllRead === true) {
      const res = await InAppNotification.updateMany(
        { ...recipientFilter, readAt: null },
        { $set: { readAt: now } }
      );
      return NextResponse.json({
        success: true,
        markedCount: res.modifiedCount ?? 0,
      });
    }

    const notificationId = String(body?.notificationId || "").trim();
    if (!notificationId) {
      return NextResponse.json(
        {
          success: false,
          error: "MISSING_NOTIFICATION_ID: Provide notificationId or markAllRead: true.",
        },
        { status: 400 }
      );
    }

    const res = await InAppNotification.updateOne(
      { _id: notificationId, ...recipientFilter },
      { $set: { readAt: now } }
    );

    return NextResponse.json({
      success: true,
      markedCount: res.modifiedCount ?? 0,
    });
  } catch (err: unknown) {
    console.error("[PATCH /api/notifications/inbox]:", err);
    return NextResponse.json(
      {
        success: false,
        error: "NOTIFICATION_UPDATE_ERROR",
        message: err instanceof Error ? err.message : "Failed to update notifications.",
      },
      { status: 500 }
    );
  }
}
