// Location: app/api/pos/settings/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorizePosAdmin, requireStaffSession } from "@/lib/pos/staff-auth";
import { isMainnetListingRequest } from "@/lib/mainnetListingGuard";
import {
  isValidU2UWalletAddress,
  resolveStoreU2UWalletAddress,
  saveStoreU2UWalletAddress,
} from "@/lib/pos/u2uHorizonVerifier";
import {
  evaluateCountryAdaptiveTax,
  resolveCountryTaxCode,
  type MerchantTaxStatus,
} from "@/lib/fiscal/countryAdaptiveTaxEngine";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireStaffSession(req);
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: auth.error },
      { status: auth.status }
    );
  }

  try {
    const db = prisma as any;
    const existing = await db.storeConfig.findUnique({
      where: { storeSlug: "default" },
    });

    const defaultCountryCode = resolveCountryTaxCode(
      process.env.STORE_COUNTRY_CODE
    );
    const config = existing || {
      storeName: process.env.STORE_NAME?.trim() || "My Bazaar Store",
      storeSlug: "default",
      fiatCurrency: (process.env.STORE_CURRENCY || "PI").trim().toUpperCase(),
      storeCountryCode: defaultCountryCode,
      merchantTaxStatus: "REGISTERED",
      taxRateBps: Math.max(
        0,
        Math.min(Number.parseInt(process.env.POS_TAX_BPS || "0", 10) || 0, 5000)
      ),
      piFiatRate: 1.0,
      defaultSaleMode: "INSTANT_POS",
      allowOfflineCash: process.env.POS_ALLOW_OFFLINE_CASH !== "false",
      allowOfflineTab: false,
      receiptHeader: null,
      receiptFooter: "Thank you for supporting local SoloHost commerce!",
    };

    const u2uWalletAddress = await resolveStoreU2UWalletAddress(
      auth.staff.pioneerUid
    );

    return NextResponse.json(
      {
        success: true,
        persisted: Boolean(existing),
        config: {
          ...config,
          u2uWalletAddress,
        },
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[POS_SETTINGS_GET_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "SETTINGS_FETCH_FAILED" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const admin = await authorizePosAdmin(req);
  if (!admin.ok) {
    return NextResponse.json(
      { success: false, error: admin.error },
      { status: admin.status }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, error: "INVALID_JSON_PAYLOAD" },
        { status: 400 }
      );
    }

    const storeName =
      typeof body.storeName === "string" && body.storeName.trim()
        ? body.storeName.trim().slice(0, 80)
        : process.env.STORE_NAME?.trim() || "My Bazaar Store";
    const fiatCurrency =
      typeof body.fiatCurrency === "string" && body.fiatCurrency.trim()
        ? body.fiatCurrency.trim().toUpperCase().slice(0, 8)
        : "PI";
    const storeCountryCode = resolveCountryTaxCode(
      typeof body.storeCountryCode === "string"
        ? body.storeCountryCode
        : process.env.STORE_COUNTRY_CODE
    );
    const rawTaxStatus =
      typeof body.merchantTaxStatus === "string"
        ? body.merchantTaxStatus.trim().toUpperCase()
        : "REGISTERED";
    const merchantTaxStatus: MerchantTaxStatus =
      rawTaxStatus === "SME_EXEMPT" || rawTaxStatus === "CUSTOM_OVERRIDE"
        ? rawTaxStatus
        : "REGISTERED";

    const hasExplicitTaxRate =
      body.taxRateBps !== undefined && body.taxRateBps !== null && body.taxRateBps !== "";
    const taxRateBpsRaw = Number.parseInt(String(body.taxRateBps ?? 0), 10);
    const parsedManualBps = Number.isFinite(taxRateBpsRaw)
      ? Math.max(0, Math.min(taxRateBpsRaw, 5000))
      : 0;
    const taxRateBps =
      storeCountryCode !== "UNSPECIFIED" &&
      merchantTaxStatus !== "CUSTOM_OVERRIDE" &&
      !hasExplicitTaxRate
        ? evaluateCountryAdaptiveTax({
            amountPi: 10,
            merchantCountry: storeCountryCode,
            supplyChannel: "COUNTER_POS",
            merchantTaxStatus,
          }).effectiveCountryTaxBps
        : parsedManualBps;
    const piFiatRateRaw = Number(body.piFiatRate ?? 1.0);
    const piFiatRate =
      Number.isFinite(piFiatRateRaw) && piFiatRateRaw > 0 ? piFiatRateRaw : 1.0;
    const defaultSaleMode =
      body.defaultSaleMode === "ESCROW_48H" ? "ESCROW_48H" : "INSTANT_POS";
    const allowOfflineCash =
      typeof body.allowOfflineCash === "boolean" ? body.allowOfflineCash : true;

    if (
      isMainnetListingRequest(req) &&
      (fiatCurrency !== "PI" || allowOfflineCash)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "MAINNET_FIAT_CASH_DISABLED",
          mainnetPolicyEnforced: true,
          message:
            "Non-Pi store currencies and offline cash checkout cannot be enabled on Mainnet listing hosts.",
        },
        { status: 403 }
      );
    }
    const allowOfflineTab =
      typeof body.allowOfflineTab === "boolean" ? body.allowOfflineTab : false;
    const receiptHeader =
      typeof body.receiptHeader === "string" && body.receiptHeader.trim()
        ? body.receiptHeader.trim().slice(0, 240)
        : null;
    const receiptFooter =
      typeof body.receiptFooter === "string" && body.receiptFooter.trim()
        ? body.receiptFooter.trim().slice(0, 240)
        : null;

    const hasU2UWalletField = Object.prototype.hasOwnProperty.call(
      body,
      "u2uWalletAddress"
    );
    let nextU2UWallet: string | null | undefined = undefined;
    if (hasU2UWalletField) {
      const rawWallet =
        typeof body.u2uWalletAddress === "string"
          ? body.u2uWalletAddress.trim()
          : "";
      if (!rawWallet) {
        nextU2UWallet = null;
      } else if (!isValidU2UWalletAddress(rawWallet)) {
        return NextResponse.json(
          {
            success: false,
            error: "INVALID_U2U_WALLET_ADDRESS",
            message:
              "Direct U2U receiving wallet must be a valid 56-character Pi/Stellar public key starting with 'G'.",
          },
          { status: 400 }
        );
      } else {
        nextU2UWallet = rawWallet;
      }
    }

    const db = prisma as any;
    const updated = await db.storeConfig.upsert({
      where: { storeSlug: "default" },
      update: {
        storeName,
        fiatCurrency,
        storeCountryCode,
        merchantTaxStatus,
        taxRateBps,
        piFiatRate,
        defaultSaleMode,
        allowOfflineCash,
        allowOfflineTab,
        receiptHeader,
        receiptFooter,
      },
      create: {
        storeSlug: "default",
        storeName,
        fiatCurrency,
        storeCountryCode,
        merchantTaxStatus,
        taxRateBps,
        piFiatRate,
        defaultSaleMode,
        allowOfflineCash,
        allowOfflineTab,
        receiptHeader,
        receiptFooter,
      },
    });

    if (nextU2UWallet !== undefined) {
      await saveStoreU2UWalletAddress({
        walletAddress: nextU2UWallet,
        actorStaffId: admin.staffId || admin.pioneerUid || "pos_admin",
      });
    }

    const resolvedU2UWallet =
      nextU2UWallet !== undefined
        ? nextU2UWallet
        : await resolveStoreU2UWalletAddress(null);

    return NextResponse.json(
      {
        success: true,
        config: {
          ...updated,
          u2uWalletAddress: resolvedU2UWallet,
        },
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("[POS_SETTINGS_PATCH_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "SETTINGS_UPDATE_FAILED" },
      { status: 500 }
    );
  }
}
