export const dynamic = 'force-dynamic';
export const revalidate = 0;

import { NextRequest, NextResponse } from 'next/server';
import { ServiceProvider } from '@/lib/models/ServiceProvider';
import dbConnect from '@/lib/dbConnect';
import { rejectIfUnauthenticatedDevSeedRoute } from '@/lib/devSeedRouteGuard';

export const GET = async (request: NextRequest) => {
  const locked = rejectIfUnauthenticatedDevSeedRoute(request);
  if (locked) return locked;

  try {
    await dbConnect();
    const allNodes = await ServiceProvider.find({}).lean();
    return NextResponse.json({ allNodes });
  } catch (error) {
    console.error("Ledger Handshake Error:", error);
    return NextResponse.json({ error: "Failed to handshake with the Ledger" }, { status: 500 });
  }
};