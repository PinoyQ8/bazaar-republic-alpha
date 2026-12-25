import { NextRequest, NextResponse } from 'next/server';
import { checkBlockchainStatus } from '@/lib/blockchain';
import { rejectIfUnauthenticatedDevSeedRoute } from '@/lib/devSeedRouteGuard';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: NextRequest) { // 🛡️ MESH-GATE: Named Export enforced
  const locked = rejectIfUnauthenticatedDevSeedRoute(req);
  if (locked) return locked;

  const data = await checkBlockchainStatus();
  
  if (data.status === "FRACTURE") {
    return NextResponse.json(data, { status: 500 });
  }
  
  return NextResponse.json(data, { status: 200 });
}
