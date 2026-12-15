import { rejectIfMainnetDemoReadOnly } from "@/lib/demoReadOnlyGuard";
import { NextResponse } from 'next/server';

export async function POST(req: Request) {
  const demoBlock = await rejectIfMainnetDemoReadOnly(req);
  if (demoBlock) return demoBlock;

  // 🛡️ THE MESH OVERRIDE: Legacy Staking Logic Bypassed
  // Pending migration to Neon Postgres tables: 'vault_stakes'
  console.log("[MESH-SYNC] Legacy NoSQL Staking logic neutralized.");
  
  return NextResponse.json({ 
    status: "bypassed", 
    message: "Staking engine awaiting Drizzle migration" 
  });
}
