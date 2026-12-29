// Location: app/actions/marketActions.ts
"use server";

import mongoose from "mongoose";
import { MarketListing } from "@/models/MarketListing";
import { PioneerNode } from "@/models/PioneerNode";
import { TransactionLedger } from "@/models/TransactionLedger";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { resolveServerRbacByUid } from "@/app/lib/governance/serverRbac";
import { resolveVaultContractId } from "@/lib/soroban-config";
import {
  isValidMarketplaceCategory,
  type MarketplaceCategory,
} from "@/lib/marketplace/categories";
import { validateMarketplaceMediaUrl } from "@/lib/marketplace/commerceGuards";
import {
  evaluateCountryAdaptiveTax,
  type BuyerAudienceType,
  type MerchantTaxStatus,
} from "@/lib/fiscal/countryAdaptiveTaxEngine";

function safeRevalidatePath(p: string) {
  try {
    revalidatePath(p);
  } catch {
    // Ignore outside Next.js request context (e.g., CLI scripts)
  }
}
const DEFAULT_VAULT_CONTRACT = resolveVaultContractId();

/**
 * 🛡️ MONGODB CONNECTION GATEWAY
 */
async function connectDB() {
  if (mongoose.connection.readyState === 1) return true;
  const uri = process.env.MONGODB_URI || process.env.XXXMONGODB_URI;
  if (!uri) return false;

  try {
    await mongoose.connect(uri, { bufferCommands: false, serverSelectionTimeoutMS: 3000 });
    return true;
  } catch (err) {
    console.warn("[MESH-MARKET] ⚠️ Atlas unreachable.");
    return false;
  }
}

// ----------------------------------------------------------------------
// 1. 🛍️ FETCH ALL ACTIVE E-NETWORK LISTINGS
// ----------------------------------------------------------------------
export async function getActiveListings() {
  try {
    const isConnected = await connectDB();
    if (!isConnected) return [];

    const listings = await MarketListing.find({ status: 'ACTIVE' })
      .sort({ createdAt: -1 })
      .lean();

    return JSON.parse(JSON.stringify(listings));
  } catch (error) {
    console.error(`[MESH-MARKET] 🚨 FETCH FRACTURE:`, error);
    return [];
  }
}

// ----------------------------------------------------------------------
// 2. 📝 CREATE NEW SERVICE LISTING (Requires Collateral Audit)
// ----------------------------------------------------------------------
export async function createMarketListing(
  providerId: string,
  title: string,
  description: string,
  serviceCategory: MarketplaceCategory,
  pricePi: number,
  requiredCollateral: number,
  imageUrl?: string
) {
  try {
    const cleanProvider = String(providerId || "").trim();
    const cleanTitle = String(title || "").trim();
    const cleanDesc = String(description || "").trim();
    const cleanCategory = String(serviceCategory || "").trim().toUpperCase();
    if (!isValidMarketplaceCategory(cleanCategory)) {
      return { success: false, message: "INVALID_CATEGORY: Choose a valid marketplace category." };
    }
    const mediaCheck = validateMarketplaceMediaUrl(imageUrl);
    if (!mediaCheck.valid) {
      return { success: false, message: mediaCheck.error || "INVALID_MEDIA: Provide a valid image." };
    }
    if (!cleanProvider || cleanTitle.length < 3 || cleanDesc.length < 6 || !Number.isFinite(pricePi) || pricePi <= 0) {
      return { success: false, message: "INVALID_LISTING: Provide title, description, and positive Pi price." };
    }

    const rbac = await resolveServerRbacByUid(cleanProvider);
    if (!rbac) {
      return { success: false, message: "UNAUTHORIZED: Active Pioneer account required to create listings." };
    }
    if (rbac.isFrozen) {
      return { success: false, message: "ACCOUNT_PAUSED: Frozen or quarantined accounts cannot publish listings." };
    }
    if (rbac.tier < 2 && !rbac.isFounder) {
      return { success: false, message: "LEVEL_2_REQUIRED: Complete Academy Step 1 (Member level) to publish listings." };
    }

    const isConnected = await connectDB();
    if (!isConnected) return { success: false, message: "NETWORK_OFFLINE: Market Engine offline." };

    let node = await PioneerNode.findOne({
      $or: [{ username: cleanProvider }, { uid: cleanProvider }, { uid: rbac.uid }]
    });

    if (!node && process.env.NODE_ENV !== "production") {
      node = await PioneerNode.create({
        username: cleanProvider,
        uid: rbac.uid,
        stake_amount: 0,
        mbzrBalance: 0,
        trust_score: 60,
        status: 'ACTIVE'
      });
    }

    const newListing = await MarketListing.create({
      listingId: `SVC-${Date.now().toString().slice(-6)}`,
      providerId: rbac.uid,
      title: cleanTitle,
      description: cleanDesc,
      serviceCategory: cleanCategory,
      pricePi: Number(pricePi.toFixed(4)),
      requiredCollateral: Math.max(0, Number(requiredCollateral) || 0),
      imageUrl: mediaCheck.normalizedUrl,
      status: 'ACTIVE'
    });

    safeRevalidatePath('/dashboard/marketplace');
    return {
      success: true,
      message: "Listing published to the Bazaar Marketplace.",
      listingId: newListing.listingId
    };
  } catch (error: any) {
    console.error(`[MESH-MARKET] CREATION FRACTURE:`, error.message);
    return { success: false, message: `CREATION_FAILED: ${error.message}` };
  }
}

// ----------------------------------------------------------------------
// 3. DELIST / PAUSE SERVICE
// ----------------------------------------------------------------------
export async function toggleListingStatus(listingId: string, providerId: string, newStatus: 'PAUSED' | 'DELISTED') {
  try {
    const rbac = await resolveServerRbacByUid(providerId);
    if (!rbac || rbac.isFrozen) {
      return { success: false, message: "UNAUTHORIZED: Active non-frozen seller account required." };
    }

    const isConnected = await connectDB();
    if (!isConnected) return { success: false, message: "NETWORK_OFFLINE" };

    const listing = await MarketListing.findOne({
      listingId,
      ...(rbac.isFounder ? {} : { providerId: { $in: [providerId, rbac.uid] } }),
    });
    if (!listing) return { success: false, message: "UNAUTHORIZED: Listing not found." };

    listing.status = newStatus;
    await listing.save();

    safeRevalidatePath('/dashboard/marketplace');
    return { success: true, message: `Listing status updated to ${newStatus}.` };
  } catch (error: any) {
    return { success: false, message: `UPDATE_FAILED: ${error.message}` };
  }
}

// ----------------------------------------------------------------------
// 4. 🛡️ THE MESH-MARKET: TRIPLE-LEDGER & PROTOCOL 28 VAULT BRIDGE
// ----------------------------------------------------------------------
export async function executeMarketTransaction(
  buyerId: string, 
  merchantId: string, 
  pricePi: number,
  fiscalOptions?: {
    merchantCountry?: string | null;
    buyerCountry?: string | null;
    category?: MarketplaceCategory | string | null;
    merchantTaxStatus?: MerchantTaxStatus;
    buyerAudience?: BuyerAudienceType;
  }
) {
  try {
    const isConnected = await connectDB();
    if (!isConnected) return { success: false, message: "NETWORK_OFFLINE: Atlas unreachable." };

    let [buyer, merchant] = await Promise.all([
      PioneerNode.findOne({ $or: [{ username: buyerId }, { uid: buyerId }] }).lean(),
      PioneerNode.findOne({ $or: [{ username: merchantId }, { uid: merchantId }] }).lean()
    ]);

    if (!buyer && process.env.NODE_ENV !== "production" && buyerId) {
      await PioneerNode.updateOne(
        { uid: buyerId },
        {
          $setOnInsert: {
            uid: buyerId,
            username: buyerId.startsWith("G") ? `Pioneer_${buyerId.slice(0, 6)}` : buyerId,
            stake_amount: 500,
            mbzrBalance: 1000000,
            trust_score: 90,
            status: "ACTIVE",
          },
        },
        { upsert: true }
      );
      buyer = await PioneerNode.findOne({ uid: buyerId }).lean();
      console.log(`[MESH-MARKET] 🟢 Auto-provisioned dev buyer node: ${buyerId}`);
    }

    if (!merchant && process.env.NODE_ENV !== "production" && merchantId) {
      await PioneerNode.updateOne(
        { uid: merchantId },
        {
          $setOnInsert: {
            uid: merchantId,
            username: merchantId,
            stake_amount: 1000,
            mbzrBalance: 500000,
            trust_score: 95,
            status: "ACTIVE",
          },
        },
        { upsert: true }
      );
      merchant = await PioneerNode.findOne({ uid: merchantId }).lean();
      console.log(`[MESH-MARKET] 🟢 Auto-provisioned dev merchant node: ${merchantId}`);
    }

    if (!buyer || !merchant) {
      return {
        success: false,
        message: `MESH-FRACTURE: Node identity unverified (buyer=${Boolean(buyer)}, merchant=${Boolean(merchant)}).`,
      };
    }

    // 🛡️ 1. TRUST SHIELD & COUNTRY-ADAPTIVE DYNAMIC TAXATION (10^7 BigInt Stroops)
    const buyerTS = buyer.trust_score || buyer.trustScore || 10;
    const MBZR_CONVERSION_RATIO = 1000;
    const SUBUNITS_PER_MBZR_NUM = 10_000_000;

    const resolvedMerchantCountry =
      fiscalOptions?.merchantCountry ??
      (merchant as any)?.kycCountryCode ??
      (merchant as any)?.countryCode ??
      process.env.STORE_COUNTRY_CODE ??
      "UNSPECIFIED";
    const resolvedBuyerCountry =
      fiscalOptions?.buyerCountry ??
      (buyer as any)?.kycCountryCode ??
      (buyer as any)?.countryCode ??
      resolvedMerchantCountry;

    const taxQuote = evaluateCountryAdaptiveTax({
      amountPi: pricePi,
      merchantCountry: resolvedMerchantCountry,
      buyerCountry: resolvedBuyerCountry,
      category: fiscalOptions?.category ?? "LOCAL_RETAIL",
      buyerAudience: fiscalOptions?.buyerAudience ?? "BUYER",
      merchantTaxStatus: fiscalOptions?.merchantTaxStatus ?? "REGISTERED",
      pricingMode: "TAX_INCLUSIVE",
      protocolLevySchedule: "QUAD_LEDGER_SERVICE_800",
      trustScore: buyerTS,
    });

    const toMbzr2 = (subunits: bigint) =>
      Number((Number(subunits) / SUBUNITS_PER_MBZR_NUM).toFixed(2));

    const grossTotalMBZR = toMbzr2(taxQuote.buyerTotalPayableMbzrSubunits);
    const eVatAmount = toMbzr2(taxQuote.countryTaxMbzrSubunits);
    const totalServiceTax = toMbzr2(taxQuote.protocolLevyMbzrSubunits);
    const daoOperations = toMbzr2(taxQuote.protocolPrimaryPoolPiStroops * 1_000n);
    const republicShieldVault = toMbzr2(taxQuote.protocolSecondaryPoolPiStroops * 1_000n);
    const unitPriceYield = toMbzr2(taxQuote.merchantNetRevenueMbzrSubunits);
    const totalRebateBps =
      taxQuote.protocolLevy.trustShieldRebateBps +
      taxQuote.protocolLevy.countryTaxCushionRebateBps;
    const subsidyValue = Number(
      ((pricePi * MBZR_CONVERSION_RATIO * totalRebateBps) / 10_000).toFixed(2)
    );
    const dynamicServiceRatePct = (
      taxQuote.protocolLevy.effectiveProtocolLevyBps / 100
    ).toFixed(2);

    // 🛡️ 3. LIQUIDITY VERIFICATION
    if ((buyer.mbzrBalance || 0) < grossTotalMBZR) {
      return { 
        success: false, 
        message: `INSUFFICIENT_FUNDS: Required ${grossTotalMBZR} mBZR. Balance: ${(buyer.mbzrBalance || 0).toFixed(2)}` 
      };
    }

    // Check frozen / sanctioned status on Prisma buyer record
    const buyerRbac = await resolveServerRbacByUid(buyerId);
    if (buyerRbac?.isFrozen) {
      return {
        success: false,
        message: "ACCOUNT_PAUSED: Frozen or quarantined accounts cannot execute purchases.",
      };
    }

    // 4. ESCROW HOLD: Debit buyer balance into 48h protected escrow (merchant credited upon delivery release)
    await PioneerNode.updateOne(
      { uid: buyer.uid, mbzrBalance: { $gte: grossTotalMBZR } },
      { $inc: { mbzrBalance: -grossTotalMBZR } }
    );

    // 📊 5. LOG QUAD-LEDGER TELEMETRY
    const txId = `TX-${Date.now().toString().slice(-8)}`;
    const cleanOrderId = txId.replace(/-/g, '_');
    const normalizedEscrowId = `ESC_${cleanOrderId}`;
    
    await TransactionLedger.create({
      txId,
      buyerId: buyer.uid,
      merchantId: merchant.uid,
      cartValue: pricePi, 
      buyerPaid: grossTotalMBZR,
      subsidyApplied: subsidyValue,
      taxCollected: totalServiceTax, 
      daoOperationsYield: daoOperations,
      republicShieldYield: republicShieldVault, 
      eVatCollected: eVatAmount, 
      timestamp: Date.now()
    } as any);

    console.log(`[MESH-ADJUDICATOR] 📊 TRANSPARENCY BREAKDOWN (Gross: ${grossTotalMBZR} mBZR · Jurisdiction: ${taxQuote.taxingJurisdictionCode})`);
    console.log(`[MESH-ADJUDICATOR] 1. Merchant Net Revenue : ${unitPriceYield} mBZR`);
    console.log(`[MESH-ADJUDICATOR] 2. DAO Operations Vault : ${daoOperations} mBZR`);
    console.log(`[MESH-ADJUDICATOR] 3. Republic Shield Vault: ${republicShieldVault} mBZR`);
    console.log(`[MESH-ADJUDICATOR] 4. Merchant Tax Reserve : ${eVatAmount} mBZR (${taxQuote.profile.taxAuthorityLabel} ${(taxQuote.effectiveCountryTaxBps / 100).toFixed(2)}%)`);
    console.log(`[MESH-MARKET] 🟢 Tx Cleared & Logged: ${txId}`);

   // 🛡️ 6. PROTOCOL 28 ESCROW BRIDGE (PRISMA DUAL-WRITE)
    try {
      let providerRecord = await prisma.serviceProvider.findFirst({
        where: {
          OR: [
            { providerUid: merchant.uid },
            { businessName: merchant.username || merchantId },
          ],
        },
      });

      if (!providerRecord) {
        providerRecord = await prisma.serviceProvider.create({
          data: {
            businessName: merchant.username || merchantId || "Virtual Merchant",
            category: "COMPUTE",
            description: "Automated Protocol 28 Vault Merchant Node",
            providerUid: merchant.uid,
            sectorLocation: "Sector-01-Mesh",
            mbzrRate: 1000.0,
            unitLabel: "mBZR/Pi",
            isVerified: true,
          },
        });
      }

      await prisma.escrowLock.upsert({
        where: { escrowId: normalizedEscrowId },
        update: {
          status: 'LOCKED',
          amount: pricePi,
          paymentId: `PAY_${cleanOrderId}`,
          contractId: DEFAULT_VAULT_CONTRACT,
          updatedAt: new Date(),
        },
        create: {
          escrowId: normalizedEscrowId,
          paymentId: `PAY_${cleanOrderId}`,
          txid: txId,
          contractId: DEFAULT_VAULT_CONTRACT,
          consumerUid: buyer.uid,
          providerId: providerRecord.id,
          amount: pricePi,
          token: "PI",
          status: 'LOCKED',
          serviceDescription: `Project Bazaar Market Purchase (${txId})`,
          timelockExpiresAt: new Date(Date.now() + 172800 * 1000), // 48-hour timelock
        },
      });
      console.log(`[MESH-ESCROW] ✅ Dual-write EscrowLock synchronized: ${normalizedEscrowId}`);
    } catch (err: any) {
      console.warn(`[MESH-ESCROW] ⚠️ Prisma dual-write skipped/non-blocking:`, err.message);
    }

    // 🛡️ 7. RETURN TRANSPARENT RECEIPT & AUTO-REDIRECT META
    return {
      success: true,
      message: "Quad-Ledger Transaction Secured & Vault Linked.",
      txId,
      orderId: cleanOrderId,
      escrowId: normalizedEscrowId,
      redirectUrl: `/checkout/success?orderId=${cleanOrderId}`,
      receipt: {
        txId,
        grossTotal: grossTotalMBZR,
        unitPrice: unitPriceYield,
        daoOperations: daoOperations,
        republicShield: republicShieldVault,
        eVat: eVatAmount,
        dynamicTaxRate: `${dynamicServiceRatePct}%`,
        taxJurisdiction: taxQuote.taxingJurisdictionCode,
        taxAuthorityLabel: taxQuote.profile.taxAuthorityLabel,
        countryTaxRate: `${(taxQuote.effectiveCountryTaxBps / 100).toFixed(2)}%`,
        nexusRule: taxQuote.nexusRule,
        fiscalSealHash: taxQuote.receipt.fiscalSealHash,
        currency: 'mBZR'
      }
    };

  } catch (error) {
    console.error("[MESH-MARKET] 🚨 Transaction Fracture:", error);
    return { success: false, message: "FATAL: MARKET ENGINE OFFLINE" };
  }
}

// ----------------------------------------------------------------------
// 5. 🌱 DEVELOPMENT ONLY: SEED VIRTUAL MARKET & TEST NODES
// ----------------------------------------------------------------------
export async function seedVirtualMarket() {
  try {
    const isConnected = await connectDB();
    if (!isConnected) return { success: false, message: "NETWORK_OFFLINE" };
    
    // 1. Seed Virtual Merchant with Collateral & Balances
    await PioneerNode.findOneAndUpdate(
      { uid: 'Virtual_Node' },
      {
        username: 'Virtual_Node',
        uid: 'Virtual_Node',
        stake_amount: 500,
        mbzrBalance: 500000,
        trust_score: 95,
        status: 'ACTIVE'
      },
      { upsert: true, returnDocument: 'after' }
    );

    // 2. Seed Local Dev Node (PinoyQ8_Dev) with Test Liquidity
    await PioneerNode.findOneAndUpdate(
      { uid: 'local_x570_node' },
      {
        username: 'PinoyQ8_Dev',
        uid: 'local_x570_node',
        stake_amount: 500, 
        mbzrBalance: 1000000, // 1 Million mBZR Test Liquidity
        trust_score: 90,
        status: 'ACTIVE'
      },
      { upsert: true, returnDocument: 'after' }
    );

    // 3. Clear and Reset Virtual Listings
    await MarketListing.deleteMany({ providerId: 'Virtual_Node' });

    const virtualListings = [
      {
        listingId: `SVC-V1-${Date.now()}`,
        providerId: 'Virtual_Node',
        title: 'Virtual: Docker Container (1GB RAM)',
        description: 'Test listing. Automated cloud compute node for executing light logic scripts.',
        serviceCategory: 'COMPUTE',
        pricePi: 15,
        requiredCollateral: 0,
        status: 'ACTIVE'
      },
      {
        listingId: `SVC-V2-${Date.now() + 1}`,
        providerId: 'Virtual_Node',
        title: 'Virtual: UX/UI Matrix Audit',
        description: 'Test listing. Comprehensive design review of your E-Network viewport.',
        serviceCategory: 'CONSULTING',
        pricePi: 50,
        requiredCollateral: 0,
        status: 'ACTIVE'
      },
      {
        listingId: `SVC-V3-${Date.now() + 2}`,
        providerId: 'Virtual_Node',
        title: 'Virtual: Neo Protocol Scripting API',
        description: 'Test listing. Access to automated Adjudicator endpoints.',
        serviceCategory: 'DIGITAL_ASSET',
        pricePi: 100,
        requiredCollateral: 0,
        status: 'ACTIVE'
      }
    ];

    await MarketListing.insertMany(virtualListings);
    safeRevalidatePath('/dashboard/marketplace');
    
    return { success: true, message: "VIRTUAL MARKET & TEST NODES SEEDED: Ready for transaction execution." };
  } catch (error: any) {
    console.error("[MESH-MARKET] 🚨 SEED FRACTURE:", error);
    return { success: false, message: `SEED_FAILED: ${error.message}` };
  }
}