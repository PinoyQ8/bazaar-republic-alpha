import { NextResponse } from 'next/server';
// 🛡️ MESH ALIGNED: Verified filesystem traversal
import { prisma } from "../../../../lib/mesh-prisma";
import { resolveUnmuxedSorobanAddress } from "../../../../lib/protocol30";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { username, walletAddress } = body;

    // 1. Payload Validation (C84-7: canonical Protocol 30 CRC16 StrKey validation & unwrapping)
    if (!username || !walletAddress) {
      return NextResponse.json({ error: 'MESH REJECTED: Incomplete payload.' }, { status: 400 });
    }

    const rawWallet = String(walletAddress).trim();
    const canonicalWalletAddress = resolveUnmuxedSorobanAddress(rawWallet);
    if (!canonicalWalletAddress) {
      return NextResponse.json(
        { error: 'MESH REJECTED: Invalid Stellar/Soroban wallet address (expected G..., M..., C..., or W... StrKey).' },
        { status: 400 }
      );
    }

    // 2. Check for existing Node (Prisma) matching canonical or raw address
    const existingNode = await prisma.pioneerNode.findFirst({
      where: {
        OR: [
          { walletAddress: canonicalWalletAddress },
          ...(rawWallet !== canonicalWalletAddress ? [{ walletAddress: rawWallet }] : []),
        ],
      },
    });

    if (existingNode) {
      console.log(`[MESH-SCAN] Authorized Pioneer detected: ${username}`);
      return NextResponse.json({ message: 'Node verified.', status: 'returning_node' });
    }

    // 3. Enforce 10-Node Security Circle Limit (Prisma)
    const activeNodesCount = await prisma.pioneerNode.count();

    if (activeNodesCount >= 10) {
      console.warn(`[MESH-SCAN] Intrusion attempt blocked. Security Circle locked.`);
      return NextResponse.json({ error: 'SECURITY CIRCLE LOCKED: Capacity (10) reached.' }, { status: 403 });
    }

    // 4. Register new Pioneer (Prisma) using unmuxed canonical walletAddress to avoid storage fragmentation
    const newNode = await prisma.pioneerNode.create({
      data: {
        uid: `node_${Date.now()}`,
        username: username,
        walletAddress: canonicalWalletAddress,
        status: "ACTIVE",
        createdAt: new Date(),
      },
    });

    console.log(`[MESH-SYNC] New Pioneer locked. Total nodes: ${activeNodesCount + 1}/10`);

    return NextResponse.json({ 
      message: 'Security Circle Node captured successfully.', 
      status: 'new_node',
      node: newNode 
    });

  } catch (error) {
    console.error('[MESH-CRITICAL] API Failure:', error);
    return NextResponse.json({ error: 'Internal Server Error. MESH routing failed.' }, { status: 500 });
  }
}