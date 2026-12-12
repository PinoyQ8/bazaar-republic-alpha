"use client";

/**
 * @file BazaarVirtualMarketplace.tsx
 * @package Bazaar Republic Layer-2 DePIN Infrastructure
 * @version 1.1.0
 * @summary Responsive Marketplace Interface for S23 Ultra (384px) and Desktop.
 * Enforces 7-decimal BigInt precision, 1:1,000 Pi:mBZR peg, Open Standard KYC rail guard,
 * real-Pioneer SoloHost QR & Pi Browser SDK checkout, and Sprint 1 RBAC Escrow creation/testing.
 */

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import {
  ShoppingBag,
  Store,
  ShoppingCart,
  ShieldCheck,
  Info,
  MapPin,
  Star,
  Plus,
  Minus,
  Trash2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  CheckCircle2,
  ShieldAlert,
  Terminal,
  QrCode,
  Scale,
  ExternalLink,
  Smartphone,
  Unlock,
} from "lucide-react";
import { useAuth, type PioneerState } from "@/context/AuthContext";
import {
  evaluateCheckoutRailGuard,
  type RailEligibilityDecision,
} from "@/lib/compliance/openStandardGuard";
import {
  SoloHostQrModal,
  type PaymentChallengeInput,
  type ApprovedChallengeResult,
} from "@/components/auth/SoloHostQrModal";
import {
  safePiAuthenticate,
  recoverIncompletePaymentOnServer,
} from "@/app/utils/safePi";

interface CartItem {
  id: string | number;
  name: string;
  pricePi: number;
  priceSubunits: number;
  quantity: number;
  storeName: string;
  providerUid: string;
  providerId: string;
  category?: string;
  merchantCountry?: string;
}

type CheckoutMethod = "SOLOHOST_QR" | "PI_BROWSER_SDK";

interface EscrowActionFeedback {
  type: "RELEASE" | "DISPUTE";
  success: boolean;
  message: string;
  txHash?: string | null;
  disputeId?: string | null;
  selectedElders?: string[];
  bondAmount?: number | null;
  warning?: string | null;
}

interface EscrowResultState {
  success: boolean;
  escrowId?: string;
  status?: string;
  amount?: number;
  token?: string;
  storeName?: string;
  settlementRail?: string;
  timelockExpiresAt?: string;
  orderId?: string;
  paymentId?: string;
  txid?: string;
  consumerUid?: string;
  checkoutMethod?: CheckoutMethod;
  rbacBlocked?: boolean;
  error?: string;
  remedialUrl?: string;
}

type MarketplacePioneer = PioneerState & {
  isKycAnchored?: boolean | null;
  kycCountryCode?: string | null;
};

const FALLBACK_CATALOG = {
  categories: [
    {
      id: "CAFETERIA",
      name: "Cafeteria & Rations",
      stalls: [
        {
          businessName: "Alpha Mesh Provisions",
          providerUid: "PinoyQ8-Node-01",
          providerId: "65f1a2b3c4d5e6f7a8b9c0d1",
          strategy: "PREMIUM",
          sectorLocation: "SECTOR-01-X570",
          countryCode: "KW",
          description: "Calibrated daily node operator rations and energy supplies.",
          rating: 4.9,
          baseFeePi: 0.1,
          inventory: [
            {
              id: "item_rat_01",
              name: "Bio-Synthesized MESH MRE",
              category: "CAFETERIA",
              description: "High-density caloric nutrition ration for SoloHost operators.",
              pricePi: 2.5,
              priceSubunits: 25000000,
            },
            {
              id: "item_rat_02",
              name: "Electrolyte Infusion Capsule",
              category: "CAFETERIA",
              description: "Cellular hydration matrix formulated for long hardware shifts.",
              pricePi: 1.2,
              priceSubunits: 12000000,
            },
          ],
        },
      ],
    },
    {
      id: "HARDWARE",
      name: "Node Hardware & Relays",
      stalls: [
        {
          businessName: "SoloHost DePIN Outpost",
          providerUid: "usr_pioneer_1001",
          providerId: "65f1a2b3c4d5e6f7a8b9c0d1",
          strategy: "DISCOUNT",
          sectorLocation: "SECTOR-04-NITRO",
          countryCode: "KW",
          description: "Hardware dongles, port forwarding relays, and SSD backup nodes.",
          rating: 5.0,
          baseFeePi: 0.5,
          inventory: [
            {
              id: "item_hw_01",
              name: "Port 31400-31409 Relay Bridge",
              category: "HARDWARE",
              description: "Pre-configured firmware module ensuring 92% Uptime Shield compliance.",
              pricePi: 15.0,
              priceSubunits: 150000000,
            },
          ],
        },
      ],
    },
  ],
};

const formatSubunitsToPi = (subunitsStr: string): string => {
  const subunits = BigInt(subunitsStr);
  const scale = 10000000n;
  const integerPart = subunits / scale;
  const decimalPart = subunits % scale;
  return `${integerPart}.${decimalPart.toString().padStart(7, "0")}`;
};

const piToMbzr = (piAmountStr: string): string => {
  const amount = parseFloat(piAmountStr);
  return (
    (amount * 1000).toLocaleString(undefined, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }) + " mBZR"
  );
};

const createOrderId = (): string =>
  `ORD_${Date.now().toString(36).toUpperCase()}_${Math.random()
    .toString(36)
    .slice(2, 6)
    .toUpperCase()}`;

export default function BazaarVirtualMarketplace() {
  const { pioneer: rawPioneer, isHydrated } = useAuth();
  const pioneer = rawPioneer as MarketplacePioneer | null | undefined;
  const authenticatedUid =
    pioneer?.isAuthenticated && typeof pioneer.uid === "string" && pioneer.uid.trim()
      ? pioneer.uid.trim()
      : null;

  const [catalog, setCatalog] = useState<any>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>("CAFETERIA");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isSubmitting, setIsCreating] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [strategyFilter, setStrategyFilter] = useState<string>("ALL");
  const [activeTab, setActiveTab] = useState<"catalog" | "cart">("catalog");
  const [escrowResult, setEscrowResult] = useState<EscrowResultState | null>(null);
  const [activePaymentChallenge, setActivePaymentChallenge] =
    useState<PaymentChallengeInput | null>(null);
  const [sdkStatus, setSdkStatus] = useState<string | null>(null);
  const [sdkFeedback, setSdkFeedback] = useState<string | null>(null);
  const [escrowActionBusy, setEscrowActionBusy] = useState<"RELEASE" | "DISPUTE" | null>(null);
  const [disputeReason, setDisputeReason] = useState<string>(
    "Virtual Store test dispute initiated by Pioneer"
  );
  const [escrowActionFeedback, setEscrowActionFeedback] =
    useState<EscrowActionFeedback | null>(null);

  useEffect(() => {
    import("./virtual-store-catalog.json")
      .then((data) => {
        setCatalog(data.default || data);
      })
      .catch(() => {
        setCatalog(FALLBACK_CATALOG);
      });
  }, []);

  const totalSubunits = cart.reduce(
    (sum, item) => sum + BigInt(item.priceSubunits) * BigInt(item.quantity),
    0n
  );
  const totalPiFormatted = formatSubunitsToPi(totalSubunits.toString());
  const totalMbzrFormatted = piToMbzr(totalPiFormatted);

  const primaryCartItem = cart[0];
  const railDecision: RailEligibilityDecision = evaluateCheckoutRailGuard({
    isKycAnchored: pioneer?.isKycAnchored ?? false,
    kycCountryCode: pioneer?.kycCountryCode ?? null,
    itemCategory: primaryCartItem?.category || selectedCategory || "GENERAL_MERCHANDISE",
    merchantCountry: primaryCartItem?.merchantCountry || "KW",
  });
  const effectiveRail = railDecision.allowOusdSettlement ? "DUAL_OUSD_PI" : "NATIVE_PI_ONLY";

  const checkoutSnapshotRef = useRef({
    cart,
    totalPiFormatted,
    selectedCategory,
    effectiveRail,
    railDecision,
    authenticatedUid,
  });
  checkoutSnapshotRef.current = {
    cart,
    totalPiFormatted,
    selectedCategory,
    effectiveRail,
    railDecision,
    authenticatedUid,
  };

  const lockEscrowWithPayment = useCallback(
    async (params: {
      paymentId: string;
      txid: string;
      orderId?: string | null;
      consumerUid: string;
      checkoutMethod: CheckoutMethod;
    }) => {
      const snap = checkoutSnapshotRef.current;
      if (snap.cart.length === 0) {
        setEscrowResult({
          success: false,
          error: "Cart is empty; cannot lock escrow.",
        });
        return;
      }

      const cleanConsumerUid = params.consumerUid.trim();
      if (!cleanConsumerUid) {
        setEscrowResult({
          success: false,
          error: "Real authenticated Pioneer UID is required before locking escrow.",
        });
        return;
      }

      const cleanPaymentId = params.paymentId.trim();
      const cleanTxid = params.txid.trim();
      if (!cleanPaymentId || !cleanTxid) {
        setEscrowResult({
          success: false,
          error: "Approved Pi paymentId and txid are required before locking escrow.",
          consumerUid: cleanConsumerUid,
        });
        return;
      }

      const storeMetadata = snap.cart[0];
      const numericAmount = parseFloat(snap.totalPiFormatted);
      const itemSummary = snap.cart.map((i) => `${i.quantity}x ${i.name}`).join(", ");
      const orderTag = params.orderId ? ` [Order: ${params.orderId}]` : "";

      setIsCreating(true);
      setEscrowResult(null);
      setEscrowActionFeedback(null);

      try {
        const payload = {
          consumerUid: cleanConsumerUid,
          providerId: storeMetadata.providerId,
          amount: numericAmount,
          paymentId: cleanPaymentId,
          txid: cleanTxid,
          orderId: params.orderId || undefined,
          itemCategory:
            storeMetadata.category || snap.selectedCategory || "GENERAL_MERCHANDISE",
          merchantCountry: storeMetadata.merchantCountry || "KW",
          settlementRail: snap.effectiveRail,
          kycAnchored: snap.railDecision.isKycAnchored,
          kycCountryCode: snap.railDecision.normalizedCountryCode,
          railReasons: snap.railDecision.reasons,
          serviceDescription: `Purchase of ${itemSummary} at ${storeMetadata.storeName}${orderTag} [PiPay: ${cleanPaymentId} | TX: ${cleanTxid}]`,
          timelockHours: 48,
        };

        const response = await fetch("/api/escrow/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        const data = await response.json().catch(() => ({}));

        if (response.ok && data.success) {
          setEscrowResult({
            success: true,
            escrowId: data.escrowId,
            status: data.status || "LOCKED",
            amount: data.amount ?? numericAmount,
            token: data.token || "PI",
            storeName: storeMetadata.storeName,
            settlementRail: data.settlementRail || snap.effectiveRail,
            timelockExpiresAt: data.timelockExpiresAt
              ? new Date(data.timelockExpiresAt).toLocaleString()
              : undefined,
            orderId: params.orderId || undefined,
            paymentId: data.paymentId || cleanPaymentId,
            txid: data.txid || cleanTxid,
            consumerUid: cleanConsumerUid,
            checkoutMethod: params.checkoutMethod,
          });
          setCart([]);
          setActiveTab("catalog");
        } else {
          setEscrowResult({
            success: false,
            rbacBlocked: response.status === 403 || response.status === 423,
            error: data.error || "Route validation rejected transaction.",
            remedialUrl: data.remedialUrl || "/academy/module-01",
            storeName: storeMetadata.storeName,
            amount: numericAmount,
            paymentId: cleanPaymentId,
            txid: cleanTxid,
            consumerUid: cleanConsumerUid,
            checkoutMethod: params.checkoutMethod,
          });
        }
      } catch (err: any) {
        setEscrowResult({
          success: false,
          error: err?.message || "Failed to communicate with Next.js database API.",
          storeName: storeMetadata.storeName,
          amount: numericAmount,
          paymentId: cleanPaymentId,
          txid: cleanTxid,
          consumerUid: cleanConsumerUid,
          checkoutMethod: params.checkoutMethod,
        });
      } finally {
        setIsCreating(false);
        setSdkStatus(null);
      }
    },
    []
  );

  const handleQrPaymentApproved = useCallback(
    async (result: ApprovedChallengeResult) => {
      if (result.purpose !== "PAYMENT") return;

      const snap = checkoutSnapshotRef.current;
      const paymentId = result.payment?.paymentId?.trim() || "";
      const txid = result.payment?.txid?.trim() || "";
      const orderId = result.payment?.orderId || null;
      const consumerUid = snap.authenticatedUid || result.pioneer?.uid?.trim() || "";

      setActivePaymentChallenge(null);

      if (!consumerUid) {
        setEscrowResult({
          success: false,
          error:
            "Authenticated Pioneer UID is required before locking escrow. Sign in with a verified Pioneer session.",
          paymentId: paymentId || undefined,
          txid: txid || undefined,
        });
        return;
      }

      if (!paymentId || !txid) {
        setEscrowResult({
          success: false,
          error:
            "SoloHost QR payment approved without paymentId or txid. Cannot lock escrow.",
          consumerUid,
        });
        return;
      }

      await lockEscrowWithPayment({
        paymentId,
        txid,
        orderId,
        consumerUid,
        checkoutMethod: "SOLOHOST_QR",
      });
    },
    [lockEscrowWithPayment]
  );

  const handleCloseQrModal = useCallback(() => {
    setActivePaymentChallenge(null);
  }, []);

  if (!catalog) {
    return (
      <div className="flex flex-col items-center justify-center min-h-100 bg-slate-950 text-slate-300 font-mono">
        <RefreshCw className="animate-spin text-indigo-500 mb-3" size={24} />
        <p className="text-xs uppercase tracking-widest">Hydrating Virtual Grid...</p>
      </div>
    );
  }

  const addToCart = (item: any, stall: any) => {
    const differentStoreItem = cart.find((cartItem) => cartItem.providerUid !== stall.providerUid);
    const resolvedProviderId = stall.providerId || "65f1a2b3c4d5e6f7a8b9c0d1";
    const resolvedCategory = item.category || stall.category || selectedCategory || "GENERAL_MERCHANDISE";
    const resolvedMerchantCountry = stall.countryCode || "KW";

    if (differentStoreItem) {
      if (
        confirm(
          `You can only escrow items from one store at a time. Clear cart to add items from "${stall.businessName}"?`
        )
      ) {
        setCart([
          {
            id: item.id,
            name: item.name,
            pricePi: item.pricePi,
            priceSubunits: item.priceSubunits,
            quantity: 1,
            storeName: stall.businessName,
            providerUid: stall.providerUid,
            providerId: resolvedProviderId,
            category: resolvedCategory,
            merchantCountry: resolvedMerchantCountry,
          },
        ]);
      }
      return;
    }

    const existingIndex = cart.findIndex((cartItem) => cartItem.id === item.id);
    if (existingIndex > -1) {
      const updatedCart = [...cart];
      updatedCart[existingIndex].quantity += 1;
      setCart(updatedCart);
    } else {
      setCart([
        ...cart,
        {
          id: item.id,
          name: item.name,
          pricePi: item.pricePi,
          priceSubunits: item.priceSubunits,
          quantity: 1,
          storeName: stall.businessName,
          providerUid: stall.providerUid,
          providerId: resolvedProviderId,
          category: resolvedCategory,
          merchantCountry: resolvedMerchantCountry,
        },
      ]);
    }
  };

  const updateQuantity = (itemId: string | number, delta: number) => {
    const index = cart.findIndex((item) => String(item.id) === String(itemId));
    if (index === -1) return;

    const updatedCart = [...cart];
    updatedCart[index].quantity += delta;

    if (updatedCart[index].quantity <= 0) {
      updatedCart.splice(index, 1);
    }
    setCart(updatedCart);
  };

  const handleOpenQrPayment = () => {
    if (cart.length === 0 || isSubmitting || Boolean(sdkStatus)) return;
    if (!authenticatedUid) {
      setEscrowResult({
        success: false,
        error:
          "Real Pioneer authentication required. Please sign in with a verified Pioneer account before starting checkout.",
      });
      return;
    }

    const numericAmount = parseFloat(totalPiFormatted);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setEscrowResult({
        success: false,
        error: "Cart total must be greater than 0 PI.",
      });
      return;
    }

    const storeMetadata = cart[0];
    const orderId = createOrderId();
    const totalUnits = cart.reduce((s, i) => s + i.quantity, 0);
    const memo = `Bazaar ${storeMetadata.storeName} (${totalUnits} item${
      totalUnits === 1 ? "" : "s"
    })`.slice(0, 120);

    setEscrowResult(null);
    setEscrowActionFeedback(null);
    setSdkFeedback(null);

    setActivePaymentChallenge({
      amountPi: numericAmount,
      memo,
      orderId,
      metadata: {
        consumerUid: authenticatedUid,
        providerId: storeMetadata.providerId,
        providerUid: storeMetadata.providerUid,
        storeName: storeMetadata.storeName,
        settlementRail: effectiveRail,
        itemCategory: storeMetadata.category || selectedCategory || "GENERAL_MERCHANDISE",
        merchantCountry: storeMetadata.merchantCountry || "KW",
        items: cart.map((item) => ({
          id: item.id,
          name: item.name,
          quantity: item.quantity,
          pricePi: item.pricePi,
        })),
      },
    });
  };

  const handleDirectPiSdkCheckout = async () => {
    if (cart.length === 0 || isSubmitting || Boolean(sdkStatus)) return;
    if (!authenticatedUid) {
      setEscrowResult({
        success: false,
        error:
          "Real Pioneer authentication required. Please sign in with a verified Pioneer account before using Pi Browser SDK checkout.",
      });
      return;
    }

    const numericAmount = parseFloat(totalPiFormatted);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setSdkFeedback("Cart total must be greater than 0 PI.");
      return;
    }

    const piSdk = typeof window !== "undefined" ? (window as any).Pi : null;
    if (!piSdk || typeof piSdk.createPayment !== "function") {
      setSdkFeedback(
        "Pi Browser SDK unavailable here. Use 'Pay via SoloHost QR' above or open inside Pi Browser."
      );
      return;
    }

    const storeMetadata = cart[0];
    const orderId = createOrderId();
    const totalUnits = cart.reduce((s, i) => s + i.quantity, 0);
    const memo = `Bazaar ${storeMetadata.storeName} (${totalUnits} item${
      totalUnits === 1 ? "" : "s"
    })`.slice(0, 120);

    setEscrowResult(null);
    setEscrowActionFeedback(null);
    setSdkFeedback(null);
    setSdkStatus("AUTHENTICATING");

    let approvedOnce = false;
    let completedOnce = false;

    try {
      const authResult = await safePiAuthenticate(
        ["username", "payments", "wallet_address"],
        async (incompletePayment) => {
          setSdkStatus("RECOVERING_INCOMPLETE");
          await recoverIncompletePaymentOnServer(incompletePayment);
        }
      );

      const verifiedConsumerUid = authResult?.user?.uid?.trim() || authenticatedUid;
      setSdkStatus("OPENING_PI_WALLET");

      piSdk.createPayment(
        {
          amount: numericAmount,
          memo,
          metadata: {
            orderId,
            consumerUid: verifiedConsumerUid,
            providerId: storeMetadata.providerId,
            providerUid: storeMetadata.providerUid,
            storeName: storeMetadata.storeName,
            settlementRail: effectiveRail,
            type: "ESCROW_LOCK",
          },
        },
        {
          onReadyForServerApproval: async (paymentId: string) => {
            if (approvedOnce) return;
            approvedOnce = true;
            setSdkStatus("SERVER_APPROVING");
            try {
              const res = await fetch("/api/payments", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "approve", paymentId }),
              });
              const data = await res.json().catch(() => ({}));
              if (!res.ok || data?.success === false) {
                setSdkFeedback(data?.error || "Pi payment approval rejected by server.");
                setSdkStatus(null);
                return;
              }
              setSdkStatus("AWAITING_WALLET_SIGN");
            } catch (err: any) {
              setSdkFeedback(err?.message || "Failed to approve Pi payment on server.");
              setSdkStatus(null);
            }
          },
          onReadyForServerCompletion: async (paymentId: string, txid: string) => {
            if (completedOnce) return;
            completedOnce = true;
            setSdkStatus("SERVER_COMPLETING");
            try {
              const res = await fetch("/api/payments", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "complete",
                  paymentId,
                  txid,
                  pioneerUid: verifiedConsumerUid,
                }),
              });
              const data = await res.json().catch(() => ({}));
              if (!res.ok || data?.success === false) {
                setSdkFeedback(data?.error || "Pi payment completion failed.");
                setSdkStatus(null);
                return;
              }
              setSdkStatus("LOCKING_ESCROW");
              await lockEscrowWithPayment({
                paymentId,
                txid,
                orderId,
                consumerUid: verifiedConsumerUid,
                checkoutMethod: "PI_BROWSER_SDK",
              });
            } catch (err: any) {
              setSdkFeedback(err?.message || "Failed to complete Pi payment.");
              setSdkStatus(null);
            }
          },
          onCancel: () => {
            setSdkFeedback("Direct Pi Wallet payment cancelled.");
            setSdkStatus(null);
          },
          onError: (err: any) => {
            setSdkFeedback(err?.message || "Pi Browser SDK payment error.");
            setSdkStatus(null);
          },
        }
      );
    } catch (err: any) {
      setSdkFeedback(err?.message || "Failed to initialize Pi Browser SDK checkout.");
      setSdkStatus(null);
    }
  };

  const handleReleaseEscrow = async () => {
    if (!escrowResult?.success || !escrowResult.escrowId || escrowActionBusy) return;
    setEscrowActionBusy("RELEASE");
    setEscrowActionFeedback(null);

    try {
      const res = await fetch("/api/escrow/release", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          escrowId: escrowResult.escrowId,
          ...(pioneer?.publicKey ? { callerAddress: pioneer.publicKey } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        setEscrowActionFeedback({
          type: "RELEASE",
          success: false,
          message: data?.error || `Escrow release failed (HTTP ${res.status}).`,
        });
        return;
      }

      const nextStatus = data.status || "RELEASED";
      setEscrowResult((prev) => (prev ? { ...prev, status: nextStatus } : prev));
      setEscrowActionFeedback({
        type: "RELEASE",
        success: true,
        message: data.alreadyReleased
          ? "Escrow was already released."
          : `Escrow ${escrowResult.escrowId} released (${nextStatus}).`,
        txHash: data.txHash || null,
      });
    } catch (err: any) {
      setEscrowActionFeedback({
        type: "RELEASE",
        success: false,
        message: err?.message || "Failed to contact /api/escrow/release.",
      });
    } finally {
      setEscrowActionBusy(null);
    }
  };

  const handleRaiseTestDispute = async () => {
    if (!escrowResult?.success || !escrowResult.escrowId || escrowActionBusy) return;
    setEscrowActionBusy("DISPUTE");
    setEscrowActionFeedback(null);

    try {
      const res = await fetch("/api/escrow/dispute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          escrowId: escrowResult.escrowId,
          initiatorUid: authenticatedUid || escrowResult.consumerUid,
          reason:
            disputeReason.trim() || "Virtual Store test dispute initiated by Pioneer",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        setEscrowActionFeedback({
          type: "DISPUTE",
          success: false,
          message: data?.error || `Test dispute failed (HTTP ${res.status}).`,
        });
        return;
      }

      const nextStatus = data.status || "DISPUTED";
      setEscrowResult((prev) => (prev ? { ...prev, status: nextStatus } : prev));
      setEscrowActionFeedback({
        type: "DISPUTE",
        success: true,
        message: `Dispute initiated (VOTING) → Escrow ${nextStatus}.`,
        disputeId: data.disputeId || null,
        selectedElders: Array.isArray(data.selectedElders) ? data.selectedElders : [],
        bondAmount: typeof data.bondAmount === "number" ? data.bondAmount : null,
      });
    } catch (err: any) {
      setEscrowActionFeedback({
        type: "DISPUTE",
        success: false,
        message: err?.message || "Failed to contact /api/escrow/dispute.",
      });
    } finally {
      setEscrowActionBusy(null);
    }
  };

  const isEscrowTerminal =
    escrowResult?.status === "RELEASED" || escrowResult?.status === "REFUNDED";

  const activeCategory = catalog.categories.find((c: any) => c.id === selectedCategory);

  const filteredStalls =
    activeCategory?.stalls.filter((stall: any) => {
      const matchesSearch =
        stall.businessName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        stall.description.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesStrategy = strategyFilter === "ALL" || stall.strategy === strategyFilter;
      return matchesSearch && matchesStrategy;
    }) || [];

  return (
    <div className="flex flex-col min-h-screen bg-slate-950 border border-slate-900 rounded-2xl overflow-hidden shadow-2xl max-w-4xl mx-auto font-mono text-xs text-slate-100">
      {/* Marketplace Header */}
      <div className="p-4 bg-slate-900 border-b border-slate-800 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Store className="text-emerald-500 shrink-0" size={18} />
            <h1 className="text-base font-bold uppercase tracking-tight text-slate-100 truncate">
              E-Network Daily Marketplace
            </h1>
          </div>
          <div className="flex items-center gap-1.5 mt-1 min-w-0">
            <span className="w-1.5 h-1.5 shrink-0 rounded-full bg-emerald-500 animate-pulse" />
            <p className="text-xs text-emerald-500 tracking-wider uppercase font-bold truncate">
              Closed-Loop Sandbox Matrix Active (1:1,000 Peg)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
          {authenticatedUid ? (
            <span
              className="shrink-0 whitespace-nowrap max-w-full truncate px-2.5 py-1 rounded-lg bg-emerald-950/60 border border-emerald-800/80 text-emerald-300 text-xs font-bold"
              title={authenticatedUid}
            >
              {pioneer?.username ? `@${pioneer.username}` : authenticatedUid.slice(0, 12)}
            </span>
          ) : (
            <Link
              href="/log-in"
              className="shrink-0 whitespace-nowrap min-h-10 inline-flex items-center px-3 py-1.5 rounded-lg bg-amber-950/60 hover:bg-amber-900/60 border border-amber-700/70 text-amber-300 text-xs font-bold uppercase tracking-wider transition"
            >
              {isHydrated ? "Sign In Required" : "Hydrating Session..."}
            </Link>
          )}

          <div className="flex bg-slate-950 border border-slate-800 p-0.5 rounded-xl shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab("catalog")}
              className={`min-h-10 shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg font-bold text-xs uppercase transition ${
                activeTab === "catalog"
                  ? "bg-indigo-950 border border-indigo-800 text-indigo-300"
                  : "text-slate-500 hover:text-slate-300"
              }`}
            >
              Storefronts
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("cart")}
              className={`min-h-10 shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg font-bold text-xs uppercase tabular-nums transition flex items-center gap-1.5 ${
                activeTab === "cart"
                  ? "bg-indigo-950 border border-indigo-800 text-indigo-300"
                  : "text-slate-500 hover:text-slate-300"
              }`}
            >
              <ShoppingCart size={13} className="shrink-0" />
              <span>Cart ({cart.reduce((sum, i) => sum + i.quantity, 0)})</span>
            </button>
          </div>
        </div>
      </div>

      {escrowResult && (
        <div className="px-4 pt-4 bg-slate-950">
          <div
            className={`p-3.5 rounded-xl border ${
              escrowResult.success
                ? "bg-emerald-950/20 border-emerald-800 text-emerald-300"
                : "bg-amber-950/20 border-amber-800 text-amber-300"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 min-w-0">
                {escrowResult.success ? (
                  <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                ) : (
                  <ShieldAlert size={14} className="text-amber-400 shrink-0" />
                )}
                <span className="font-bold text-xs sm:text-sm uppercase tracking-wider min-w-0 wrap-break-word">
                  {escrowResult.success
                    ? "Escrow Contract Verified & Locked!"
                    : escrowResult.rbacBlocked
                    ? "Cryptographic Access Gate Intercept"
                    : "Escrow Submission Error"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEscrowResult(null);
                  setEscrowActionFeedback(null);
                }}
                className="shrink-0 whitespace-nowrap min-h-10 text-xs text-slate-400 hover:text-white px-3 py-1.5 rounded-lg border border-slate-800"
              >
                Dismiss
              </button>
            </div>

            <div className="space-y-1.5 text-xs font-mono leading-relaxed">
              {escrowResult.success ? (
                <>
                  <p className="tabular-nums wrap-break-word">
                    • <strong>Escrow Target:</strong> {escrowResult.storeName} (
                    {escrowResult.amount} {escrowResult.token || "PI"} Locked)
                  </p>
                  <p className="break-all">
                    • <strong>Escrow ID:</strong>{" "}
                    <span className="text-slate-100 font-bold select-all">
                      {escrowResult.escrowId}
                    </span>
                  </p>
                  <p className="flex flex-wrap items-center gap-1.5">
                    <span>
                      • <strong>State:</strong>
                    </span>
                    <span className="shrink-0 whitespace-nowrap bg-slate-950 px-1.5 py-0.5 rounded text-indigo-300 font-bold">
                      {escrowResult.status}
                    </span>
                    <span>
                      • <strong>Rail:</strong>
                    </span>
                    <span className="shrink-0 whitespace-nowrap bg-slate-950 px-1.5 py-0.5 rounded text-emerald-400 font-bold">
                      {escrowResult.settlementRail}
                    </span>
                  </p>
                  {escrowResult.consumerUid && (
                    <p className="break-all">
                      • <strong>Pioneer UID:</strong>{" "}
                      <span className="text-slate-200">{escrowResult.consumerUid}</span>
                      {escrowResult.checkoutMethod && (
                        <span className="text-slate-400">
                          {" "}
                          ({escrowResult.checkoutMethod === "SOLOHOST_QR" ? "SoloHost QR" : "Pi Browser SDK"})
                        </span>
                      )}
                    </p>
                  )}
                  {escrowResult.orderId && (
                    <p className="break-all">
                      • <strong>Order ID:</strong>{" "}
                      <span className="text-slate-200">{escrowResult.orderId}</span>
                    </p>
                  )}
                  {escrowResult.paymentId && (
                    <p className="break-all">
                      • <strong>Pi Payment ID:</strong>{" "}
                      <span className="text-cyan-300 select-all">{escrowResult.paymentId}</span>
                    </p>
                  )}
                  {escrowResult.txid && (
                    <p className="break-all">
                      • <strong>Pi TXID:</strong>{" "}
                      <span className="text-cyan-300 select-all">{escrowResult.txid}</span>
                    </p>
                  )}
                  {escrowResult.timelockExpiresAt && (
                    <p className="tabular-nums">
                      • <strong>Timelock Window:</strong> {escrowResult.timelockExpiresAt}
                    </p>
                  )}

                  {/* Inspect / Release / Test Dispute Controls */}
                  <div className="mt-3 pt-2.5 border-t border-emerald-900/60 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href="/mesh/escrow"
                        className="shrink-0 whitespace-nowrap min-h-10 px-3 py-2 rounded-lg bg-slate-950 hover:bg-slate-900 border border-slate-700 text-slate-200 font-bold text-xs uppercase tracking-wider inline-flex items-center gap-1.5 transition"
                      >
                        <ExternalLink size={13} className="shrink-0" />
                        <span>Inspect in Escrow Ledger</span>
                      </Link>
                      <Link
                        href="/vault"
                        className="shrink-0 whitespace-nowrap min-h-10 px-3 py-2 rounded-lg bg-slate-950 hover:bg-slate-900 border border-slate-700 text-slate-300 font-bold text-xs uppercase tracking-wider inline-flex items-center gap-1.5 transition"
                      >
                        <ShieldCheck size={13} className="shrink-0" />
                        <span>Treasury Vault</span>
                      </Link>
                      <button
                        type="button"
                        disabled={Boolean(escrowActionBusy) || isEscrowTerminal}
                        onClick={handleReleaseEscrow}
                        className="shrink-0 whitespace-nowrap min-h-10 px-3 py-2 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-600/60 text-emerald-200 font-bold text-xs uppercase tracking-wider inline-flex items-center gap-1.5 transition disabled:opacity-40"
                      >
                        {escrowActionBusy === "RELEASE" ? (
                          <RefreshCw size={13} className="shrink-0 animate-spin" />
                        ) : (
                          <Unlock size={13} className="shrink-0" />
                        )}
                        <span>
                          {escrowActionBusy === "RELEASE" ? "Releasing..." : "Release Escrow"}
                        </span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={disputeReason}
                        onChange={(e) => setDisputeReason(e.target.value)}
                        disabled={Boolean(escrowActionBusy) || isEscrowTerminal}
                        placeholder="Test dispute reason..."
                        className="flex-1 min-w-44 min-h-10 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-amber-500 disabled:opacity-40"
                      />
                      <button
                        type="button"
                        disabled={Boolean(escrowActionBusy) || isEscrowTerminal}
                        onClick={handleRaiseTestDispute}
                        className="shrink-0 whitespace-nowrap min-h-10 px-3 py-2 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 border border-amber-600/60 text-amber-200 font-bold text-xs uppercase tracking-wider inline-flex items-center gap-1.5 transition disabled:opacity-40"
                      >
                        {escrowActionBusy === "DISPUTE" ? (
                          <RefreshCw size={13} className="shrink-0 animate-spin" />
                        ) : (
                          <Scale size={13} className="shrink-0" />
                        )}
                        <span>
                          {escrowActionBusy === "DISPUTE"
                            ? "Initiating Dispute..."
                            : "Raise Test Dispute"}
                        </span>
                      </button>
                    </div>

                    {escrowActionFeedback && (
                      <div
                        className={`p-2.5 rounded-lg border text-xs space-y-0.5 ${
                          escrowActionFeedback.success
                            ? "bg-slate-950/80 border-emerald-700/70 text-emerald-300"
                            : "bg-rose-950/40 border-rose-800/70 text-rose-300"
                        }`}
                      >
                        <p className="font-bold wrap-break-word">{escrowActionFeedback.message}</p>
                        {escrowActionFeedback.disputeId && (
                          <p className="text-amber-300 break-all tabular-nums">
                            Dispute ID: {escrowActionFeedback.disputeId}
                            {escrowActionFeedback.bondAmount !== null &&
                            escrowActionFeedback.bondAmount !== undefined
                              ? ` • Bond: ${escrowActionFeedback.bondAmount} mBZR`
                              : ""}
                          </p>
                        )}
                        {escrowActionFeedback.selectedElders &&
                          escrowActionFeedback.selectedElders.length > 0 && (
                            <p className="text-slate-400 break-all tabular-nums">
                              VRF Elders ({escrowActionFeedback.selectedElders.length}):{" "}
                              {escrowActionFeedback.selectedElders.join(", ")}
                            </p>
                          )}
                        {escrowActionFeedback.txHash && (
                          <p className="text-cyan-300 break-all">
                            TX Hash: {escrowActionFeedback.txHash}
                          </p>
                        )}
                        {escrowActionFeedback.warning && (
                          <p className="text-amber-300 wrap-break-word">
                            Note: {escrowActionFeedback.warning}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <p className="text-amber-200 wrap-break-word">{escrowResult.error}</p>
                  {escrowResult.paymentId && (
                    <p className="text-slate-400 break-all">
                      Pi Payment ID: {escrowResult.paymentId}
                      {escrowResult.txid ? ` • TXID: ${escrowResult.txid}` : ""}
                    </p>
                  )}
                  {escrowResult.rbacBlocked && escrowResult.remedialUrl && (
                    <div className="mt-2 pt-2 border-t border-amber-900/50 flex flex-col gap-2">
                      <p className="text-xs text-zinc-400">
                        Clearance required: You must complete Module 01 in the MESH Academy before locking contracts.
                      </p>
                      <Link
                        href={escrowResult.remedialUrl}
                        className="shrink-0 whitespace-nowrap min-h-10 py-2 px-3 bg-amber-900/50 hover:bg-amber-800/60 border border-amber-700/50 rounded-lg text-xs font-bold text-amber-300 uppercase tracking-widest flex items-center justify-center gap-1.5"
                      >
                        <Terminal size={13} className="shrink-0" />
                        <span>Begin Academy Module 01</span>
                      </Link>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === "catalog" ? (
        <div className="flex-1 grid grid-cols-1 md:grid-cols-4 min-h-112.5">
          <div className="p-3 bg-slate-950 border-b md:border-b-0 md:border-r border-slate-900 md:col-span-1 flex flex-row md:flex-col overflow-x-auto md:overflow-y-auto whitespace-nowrap md:whitespace-normal gap-2 md:space-y-1.5">
            <h3 className="hidden md:block text-xs font-bold text-slate-500 uppercase tracking-widest pl-1 mb-2">
              Categories
            </h3>
            {catalog.categories.map((cat: any) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat.id);
                  setStrategyFilter("ALL");
                }}
                className={`shrink-0 whitespace-nowrap min-h-10 px-3 py-2 rounded-lg font-bold transition flex items-center justify-between gap-2 text-xs md:w-full md:text-left ${
                  selectedCategory === cat.id
                    ? "bg-slate-900 border border-slate-800 text-emerald-400"
                    : "text-slate-400 hover:bg-slate-900/40 hover:text-slate-200"
                }`}
              >
                <span className="truncate">{cat.name.split(" ")[0]}</span>
                <span className="shrink-0 tabular-nums text-xs bg-slate-950 border border-slate-800 text-slate-500 px-1.5 py-0.5 rounded-md">
                  {cat.stalls.length}
                </span>
              </button>
            ))}
          </div>

          <div className="md:col-span-3 p-4 bg-slate-950/40 overflow-y-auto space-y-4 min-w-0">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="relative sm:col-span-2 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-600" size={14} />
                <input
                  type="text"
                  placeholder="Search stalls or daily goods..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full min-w-0 min-h-10 bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-600"
                />
              </div>
              <div className="flex items-center gap-1.5 min-w-0">
                <SlidersHorizontal className="text-slate-500 shrink-0" size={14} />
                <select
                  value={strategyFilter}
                  onChange={(e) => setStrategyFilter(e.target.value)}
                  className="w-full min-w-0 min-h-10 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-300 focus:outline-none"
                >
                  <option value="ALL">All Strategies</option>
                  <option value="PREMIUM">Premium Class</option>
                  <option value="DISCOUNT">Discount Class</option>
                </select>
              </div>
            </div>

            {filteredStalls.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-8 bg-slate-900/30 border border-slate-900 rounded-xl text-slate-500 text-xs">
                <Info size={16} className="mb-1 text-slate-600" />
                <p>No competing stalls match your query filters.</p>
              </div>
            ) : (
              filteredStalls.map((stall: any) => (
                <div
                  key={stall.businessName}
                  className="p-4 bg-slate-900/60 border border-slate-900 rounded-xl space-y-3 min-w-0"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-800 pb-2.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-slate-100 text-sm truncate">{stall.businessName}</span>
                        <span
                          className={`shrink-0 whitespace-nowrap text-xs px-2 py-0.5 rounded font-bold ${
                            stall.strategy === "PREMIUM"
                              ? "bg-purple-950/80 border border-purple-800 text-purple-300"
                              : "bg-blue-950/80 border border-blue-800 text-blue-300"
                          }`}
                        >
                          {stall.strategy}
                        </span>
                        <span className="shrink-0 whitespace-nowrap text-xs bg-slate-950 border border-slate-800 text-slate-400 px-2 py-0.5 rounded font-bold inline-flex items-center gap-1">
                          <MapPin size={12} className="text-rose-500 shrink-0" />
                          <span>{stall.sectorLocation}</span>
                        </span>
                      </div>
                      <p className="text-slate-400 text-xs mt-1 hidden sm:block leading-relaxed">{stall.description}</p>
                    </div>

                    <div className="flex items-center gap-2.5 self-start sm:self-auto shrink-0 tabular-nums">
                      <div className="shrink-0 whitespace-nowrap flex items-center text-amber-400 gap-1 bg-slate-950 border border-slate-800 px-2 py-1 rounded-lg">
                        <Star size={12} fill="currentColor" className="shrink-0" />
                        <span className="font-bold text-xs">{stall.rating}</span>
                      </div>
                      <div className="text-right shrink-0 whitespace-nowrap">
                        <span className="text-xs text-slate-500 block">BASE FEE</span>
                        <span className="font-bold text-xs text-slate-200 font-mono">{stall.baseFeePi} PI</span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {stall.inventory.map((item: any) => (
                      <div
                        key={item.id}
                        className="p-3 bg-slate-950 border border-slate-800 rounded-lg flex items-center justify-between gap-2.5 hover:border-slate-700 transition min-w-0"
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <span className="font-bold text-slate-200 block text-sm truncate">{item.name}</span>
                          <span className="text-xs text-slate-400 block line-clamp-1">
                            {item.description}
                          </span>
                          <div className="flex items-center gap-1.5 flex-wrap tabular-nums">
                            <span className="text-emerald-400 font-bold text-xs whitespace-nowrap">{item.pricePi} PI</span>
                            <span className="text-slate-600">|</span>
                            <span className="text-slate-500 text-xs whitespace-nowrap">
                              {piToMbzr(item.pricePi.toString())}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          aria-label={`Add ${item.name} to cart`}
                          onClick={() => addToCart(item, stall)}
                          className="shrink-0 self-end min-h-10 min-w-10 inline-flex items-center justify-center bg-indigo-950 hover:bg-indigo-900 border border-indigo-800 text-indigo-300 rounded-lg transition cursor-pointer"
                        >
                          <Plus size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="p-4 bg-slate-950 grow space-y-4 min-w-0">
          <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest pl-1">
            Handshake Escrow Cart
          </h3>

          {cart.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 bg-slate-900/30 border border-slate-900 rounded-2xl text-slate-500 text-center">
              <ShoppingBag size={24} className="mb-2 text-slate-700 animate-bounce" />
              <p className="text-sm uppercase tracking-wider font-bold">Your Escrow Cart is Empty</p>
              <p className="text-xs text-slate-500 mt-1">
                Go back to the storefronts and add daily market products.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab("catalog")}
                className="mt-4 min-h-10 shrink-0 whitespace-nowrap px-4 py-2 bg-indigo-950 hover:bg-indigo-900 border border-indigo-800 text-indigo-300 font-bold text-xs rounded-xl transition cursor-pointer"
              >
                Return to Directory
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2 space-y-2 min-w-0">
                <div className="p-2.5 bg-slate-900/50 border border-slate-900 rounded-lg text-slate-400 text-xs flex items-center gap-2 min-w-0">
                  <Info size={14} className="text-indigo-400 shrink-0" />
                  <span className="min-w-0 break-all">
                    Provider: <strong>{cart[0].storeName}</strong> ({cart[0].providerUid})
                  </span>
                </div>

                {cart.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 bg-slate-900 border border-slate-900 rounded-xl flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5 min-w-0 flex-1">
                      <span className="font-bold text-sm text-slate-200 block truncate">{item.name}</span>
                      <div className="flex items-center gap-1.5 flex-wrap tabular-nums">
                        <span className="text-emerald-400 font-bold font-mono text-xs whitespace-nowrap">{item.pricePi} PI each</span>
                        <span className="text-slate-600">|</span>
                        <span className="text-slate-500 text-xs whitespace-nowrap">
                          {piToMbzr(item.pricePi.toString())}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex items-center bg-slate-950 border border-slate-800 p-0.5 rounded-lg font-mono">
                        <button
                          type="button"
                          aria-label={`Decrease quantity of ${item.name}`}
                          onClick={() => updateQuantity(item.id, -1)}
                          className="min-h-10 min-w-10 inline-flex items-center justify-center text-slate-400 hover:text-slate-200 cursor-pointer"
                        >
                          <Minus size={13} />
                        </button>
                        <span className="px-2.5 font-bold text-sm text-slate-100 tabular-nums">{item.quantity}</span>
                        <button
                          type="button"
                          aria-label={`Increase quantity of ${item.name}`}
                          onClick={() => updateQuantity(item.id, 1)}
                          className="min-h-10 min-w-10 inline-flex items-center justify-center text-slate-400 hover:text-slate-200 cursor-pointer"
                        >
                          <Plus size={13} />
                        </button>
                      </div>

                      <button
                        type="button"
                        aria-label={`Remove ${item.name} from cart`}
                        onClick={() => updateQuantity(item.id, -item.quantity)}
                        className="min-h-10 min-w-10 inline-flex items-center justify-center bg-slate-950 hover:bg-rose-950/20 border border-slate-800 hover:border-rose-900/50 text-slate-500 hover:text-rose-400 rounded-lg transition cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-4 bg-slate-900 border border-slate-900 rounded-2xl flex flex-col justify-between gap-4 min-w-0">
                <div className="space-y-3.5 min-w-0">
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest border-b border-slate-800 pb-1.5">
                    Order Summary
                  </h4>

                  <div className="space-y-1.5 font-mono text-xs tabular-nums leading-relaxed">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 shrink-0">Total Items:</span>
                      <span className="text-slate-300 font-bold text-right truncate">
                        {cart.reduce((s, i) => s + i.quantity, 0)} units
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 shrink-0">Escrow Total (PI):</span>
                      <span className="text-emerald-400 font-bold text-right truncate">{totalPiFormatted} PI</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 shrink-0">Convert Fuel (mBZR):</span>
                      <span className="text-indigo-400 font-bold text-right truncate">{totalMbzrFormatted}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 shrink-0">Settlement Rail:</span>
                      <span
                        className={`font-bold text-right truncate min-w-0 ${
                          railDecision.allowOusdSettlement ? "text-emerald-400" : "text-amber-300"
                        }`}
                      >
                        {effectiveRail}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 shrink-0">KYC Anchor:</span>
                      <span className="text-slate-300 font-bold text-right truncate min-w-0">
                        {railDecision.isKycAnchored
                          ? railDecision.normalizedCountryCode || "ANCHORED"
                          : "NATIVE_PI_FALLBACK"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 shrink-0">Pioneer UID:</span>
                      <span
                        className={`font-bold truncate min-w-0 text-right ${
                          authenticatedUid ? "text-emerald-400" : "text-amber-400"
                        }`}
                        title={authenticatedUid || "Sign in required"}
                      >
                        {authenticatedUid
                          ? pioneer?.username
                            ? `@${pioneer.username}`
                            : authenticatedUid
                          : "UNAUTHENTICATED"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 shrink-0">Precision Subunits:</span>
                      <span className="text-slate-400 font-bold truncate min-w-0 text-right">
                        {totalSubunits.toString()}n
                      </span>
                    </div>
                  </div>

                  {!authenticatedUid && (
                    <div className="p-2.5 bg-amber-950/30 border border-amber-800/60 text-xs leading-relaxed text-amber-200 rounded-lg space-y-1.5">
                      <p>
                        A real authenticated Pioneer session is required before locking escrow.
                      </p>
                      <Link
                        href="/log-in"
                        className="min-h-10 inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 underline font-bold"
                      >
                        <span>Sign in with Pioneer Account</span>
                        <ExternalLink size={12} className="shrink-0" />
                      </Link>
                    </div>
                  )}

                  <div className="p-2.5 bg-purple-950/20 border border-purple-900/50 text-xs leading-relaxed text-purple-300 rounded-lg flex gap-1.5">
                    <ShieldCheck size={14} className="text-purple-400 shrink-0 mt-0.5" />
                    <span className="min-w-0 wrap-break-word">
                      <strong>1:1,000 Peg Enforced:</strong>{" "}
                      {railDecision.allowOusdSettlement
                        ? "Dual OUSD + Pi rail eligible for verified anchor and non-restricted category/corridor."
                        : "Routed safely to 100% Native Pi rail (no KYC anchor, restricted corridor, or restricted category)."}
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={handleOpenQrPayment}
                    disabled={!authenticatedUid || isSubmitting || Boolean(sdkStatus)}
                    className="w-full min-h-11 px-3 py-3 bg-linear-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 font-bold text-xs sm:text-sm rounded-xl text-white uppercase tracking-wider flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap transition shadow-lg disabled:opacity-50 cursor-pointer"
                  >
                    {isSubmitting ? (
                      <>
                        <RefreshCw size={14} className="shrink-0 animate-spin text-cyan-300" />
                        <span>Verifying RBAC & Locking...</span>
                      </>
                    ) : (
                      <>
                        <QrCode size={14} className="shrink-0" />
                        <span>Pay via SoloHost QR & Lock</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleDirectPiSdkCheckout}
                    disabled={!authenticatedUid || isSubmitting || Boolean(sdkStatus)}
                    className="w-full min-h-11 px-3 py-2.5 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/50 font-bold text-xs rounded-xl text-amber-300 uppercase tracking-wider flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap transition disabled:opacity-50 cursor-pointer"
                  >
                    {sdkStatus ? (
                      <>
                        <RefreshCw size={14} className="shrink-0 animate-spin text-amber-300" />
                        <span>{sdkStatus.replace(/_/g, " ")}...</span>
                      </>
                    ) : (
                      <>
                        <Smartphone size={14} className="shrink-0" />
                        <span>Direct Pi Browser SDK Checkout</span>
                      </>
                    )}
                  </button>

                  {sdkFeedback && (
                    <div className="p-2.5 rounded-lg bg-slate-950 border border-amber-900/60 text-amber-300 text-xs leading-snug wrap-break-word">
                      {sdkFeedback}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (confirm("Are you sure you want to clear your cart?")) setCart([]);
                    }}
                    className="w-full min-h-10 px-3 py-2 bg-slate-950 hover:bg-slate-900 border border-slate-800 text-slate-400 text-xs rounded-xl transition text-center font-bold shrink-0 whitespace-nowrap cursor-pointer"
                  >
                    Clear Cart
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="p-3 bg-slate-950 border-t border-slate-900 text-center text-slate-600 text-xs font-mono">
        © BAZAAR REPUBLIC • IN CODE WE TRUST • STAGE-ONE SANDBOX TESTNET
      </div>

      <SoloHostQrModal
        open={Boolean(activePaymentChallenge)}
        purpose="PAYMENT"
        nodeId={authenticatedUid || undefined}
        payment={activePaymentChallenge || undefined}
        onClose={handleCloseQrModal}
        onApproved={handleQrPaymentApproved}
      />
    </div>
  );
}