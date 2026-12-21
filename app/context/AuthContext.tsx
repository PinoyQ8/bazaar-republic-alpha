"use client";

import {
  createContext,
  useCallback,
  useContext,
  useState,
  useRef,
  ReactNode,
  useMemo,
  useEffect,
} from "react";
import * as StellarSdk from "@stellar/stellar-sdk";
import { isFounderSubject, normalizeTierLevel } from "@/app/lib/governance/tierRbac";
import { isMainnetListingHost } from "@/lib/mainnetListingGuard";
import {
  buildBearerAuthHeaders,
  sanitizeClientBearerToken,
} from "@/lib/auth/client-token";
import { fetchRuntimeSorobanSnapshot } from "@/app/utils/meshConfig";
import {
  resolveNetworkPassphrase,
  resolveSorobanRpcUrl,
  resolveStakeContractId,
  resolveTokenContractId,
  resolveVaultContractId,
} from "@/lib/soroban-config";
import {
  parseSorobanAddress,
  resolveBaseAccountAddress,
  resolveBaseContractAddress,
} from "@/lib/protocol30";

export type NodeTier =
  | "CITIZEN"
  | "NOVICE"
  | "ACADEMY_CORE"
  | "MESH_GUARDIAN"
  | "GENESIS"
  | "BAZAAR_FOUNDER";
export type NodeStatus = "SYNCING" | "ACTIVE" | "FROZEN" | "SUSPENDED";

export interface PioneerState {
  username: string | undefined;
  uid: string | undefined;
  publicKey?: string;
  tier: NodeTier;
  status: NodeStatus;
  role: string;
  trustScore: number;
  isAuthenticated: boolean;
  isHydrated: boolean;
  accessToken: string | null;
  isDemo?: boolean;
}

export interface RoleSwitchParams {
  targetTier: NodeTier;
  requestedRole: string;
  allowDevOverride?: boolean;
  piAccessToken?: string | null;
  accessToken?: string | null;
}

export interface AuthContextType {
  pioneer: PioneerState;
  setPioneer: React.Dispatch<React.SetStateAction<PioneerState>>;
  login: (data: Partial<PioneerState>) => void;
  logout: () => void;
  syncSessionFromServer: (overrideUid?: string) => Promise<PioneerState | null>;
  switchFounderRole: (params: RoleSwitchParams) => Promise<PioneerState>;
  executeStakePayment: (amount: number) => Promise<void>;
  isHydrated: boolean;
  accessToken: string | null;
  hasActiveRole: boolean;
  isFounder: boolean;
  isDemo: boolean;
}

/**
 * Non-authoritative UI hint persisted in localStorage so returning visits can
 * render labels while `/api/auth/session` verifies the HttpOnly `mesh_session`
 * cookie. Never persists `accessToken` or authoritative authentication flags.
 */
function persistPioneerUiHint(state: PioneerState): void {
  if (typeof window === "undefined") return;
  try {
    const uiHint = {
      uid: state.uid,
      username: state.username,
      publicKey: state.publicKey,
      tier: state.tier,
      role: state.role,
      status: state.status,
      trustScore: state.trustScore,
      isDemo: Boolean(state.isDemo),
    };
    window.localStorage.setItem("pi_auth_user", JSON.stringify(uiHint));
    if (state.uid) {
      window.localStorage.setItem("mesh_pioneer_uid", state.uid);
    }
    if (state.username) {
      window.localStorage.setItem("mesh_pioneer_id", state.username);
    }
    // Never mirror Pi OAuth Bearer tokens into localStorage; keep in memory only.
    window.localStorage.removeItem("pi_access_token");
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function clearLegacyTokenAndSessionHints(clearProfileHint = false): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem("pi_access_token");
    window.localStorage.removeItem("mesh_session_active");
    if (clearProfileHint) {
      window.localStorage.removeItem("pi_auth_user");
    }
  } catch {
    // Ignore storage errors
  }
}

const FALLBACK_PIONEER: PioneerState = {
  username: undefined,
  uid: undefined,
  publicKey: undefined,
  tier: "CITIZEN",
  status: "SYNCING",
  role: "NONE",
  trustScore: 0,
  isAuthenticated: false,
  isHydrated: false,
  accessToken: null,
};

const FALLBACK_AUTH: AuthContextType = {
  pioneer: FALLBACK_PIONEER,
  setPioneer: () => {},
  login: () => {},
  logout: () => {},
  syncSessionFromServer: async () => null,
  switchFounderRole: async () => FALLBACK_PIONEER,
  executeStakePayment: async () => {},
  isHydrated: false,
  accessToken: null,
  hasActiveRole: false,
  isFounder: false,
  isDemo: false,
};

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

function assertSignedTxMatchesPrepared(
  preparedTx: StellarSdk.Transaction | StellarSdk.FeeBumpTransaction,
  signedTx: StellarSdk.Transaction | StellarSdk.FeeBumpTransaction
): void {
  const preparedInner =
    preparedTx instanceof StellarSdk.FeeBumpTransaction
      ? preparedTx.innerTransaction
      : preparedTx;
  const signedInner =
    signedTx instanceof StellarSdk.FeeBumpTransaction
      ? signedTx.innerTransaction
      : signedTx;

  if (signedInner.source !== preparedInner.source) {
    throw new Error("[MESH-AUTH] Signed transaction source does not match prepared source.");
  }
  if (signedInner.sequence !== preparedInner.sequence) {
    throw new Error("[MESH-AUTH] Signed transaction sequence does not match prepared sequence.");
  }
  if (signedInner.operations.length !== preparedInner.operations.length) {
    throw new Error("[MESH-AUTH] Signed transaction operation count mismatch.");
  }
}

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [pioneer, setPioneer] = useState<PioneerState>(FALLBACK_PIONEER);
  const didHydrateRef = useRef(false);

  const login = useCallback((data: Partial<PioneerState>) => {
    setPioneer((prev) => {
      const nextAuthenticated =
        typeof data.isAuthenticated === "boolean" ? data.isAuthenticated : true;
      const nextToken =
        data.accessToken !== undefined
          ? sanitizeClientBearerToken(data.accessToken)
          : sanitizeClientBearerToken(prev.accessToken);

      const newState: PioneerState = {
        ...prev,
        ...data,
        tier: (data.tier as NodeTier) || prev.tier || "CITIZEN",
        role: data.role || prev.role || "NONE",
        status: (data.status as NodeStatus) || prev.status || "ACTIVE",
        accessToken: nextToken,
        isAuthenticated: nextAuthenticated,
        isHydrated: true,
      };

      if (typeof window !== "undefined") {
        persistPioneerUiHint(newState);
        if (nextAuthenticated) {
          window.localStorage.setItem("mesh_session_active", "true");
        } else {
          window.localStorage.removeItem("mesh_session_active");
        }
      }
      return newState;
    });
  }, []);

  const syncSessionFromServer = useCallback(
    async (overrideUid?: string): Promise<PioneerState | null> => {
      // 1. Prefer authoritative HttpOnly mesh_session cookie verified server-side on SoloHost
      if (!overrideUid) {
        try {
          const sessionRes = await fetch("/api/auth/session", {
            cache: "no-store",
            credentials: "include",
          });
          if (sessionRes.ok) {
            const sessionData = await sessionRes.json().catch(() => null);

            if (sessionData?.authenticated && sessionData?.pioneer?.uid) {
              const node = sessionData.pioneer;
              let syncedState: PioneerState | null = null;
              setPioneer((prev) => {
                syncedState = {
                  ...prev,
                  uid: node.uid,
                  username: node.username || prev.username,
                  publicKey: node.walletAddress ?? prev.publicKey,
                  tier: (node.tier as NodeTier) || prev.tier || "CITIZEN",
                  role:
                    node.assignedChamber ||
                    (node.isFounder ? "FOUNDER" : prev.role || "CITIZEN"),
                  status: (node.isFrozen
                    ? "FROZEN"
                    : (node.status as NodeStatus) || prev.status || "ACTIVE") as NodeStatus,
                  trustScore: node.trustScore ?? prev.trustScore ?? 100,
                  isAuthenticated: true,
                  isHydrated: true,
                  isDemo: false,
                };
                if (typeof window !== "undefined") {
                  persistPioneerUiHint(syncedState);
                  window.localStorage.setItem("mesh_session_active", "true");
                }
                return syncedState;
              });
              return syncedState;
            }

            if (sessionData?.isDemo && !sessionData?.pioneer?.uid) {
              clearLegacyTokenAndSessionHints(true);
              const demoState: PioneerState = {
                ...FALLBACK_PIONEER,
                role: "DEMO_READ_ONLY",
                isAuthenticated: false,
                isHydrated: true,
                isDemo: true,
              };
              setPioneer(demoState);
              return demoState;
            }

            if (
              sessionData?.error &&
              (sessionData.error === "NODE_SANCTIONED_FROZEN" ||
                sessionData.error === "NODE_QUARANTINED" ||
                sessionData.error === "NODE_SUSPENDED" ||
                sessionData.error === "NODE_REVOKED")
            ) {
              clearLegacyTokenAndSessionHints(true);
              setPioneer({ ...FALLBACK_PIONEER, isHydrated: true, isDemo: false });
              return null;
            }

            // Authoritative server response says no active HttpOnly mesh_session:
            // keep localStorage hints strictly non-authoritative and do not promote via /api/passport.
            clearLegacyTokenAndSessionHints(false);
            setPioneer((prev) => ({
              ...prev,
              accessToken: null,
              isAuthenticated: false,
              isHydrated: true,
              isDemo: false,
            }));
            return null;
          }
        } catch {
          // Fall back to read-only profile metadata sync if /api/auth/session is temporarily unreachable
        }
      }

      const targetUid = (
        overrideUid ||
        pioneer.uid ||
        (typeof window !== "undefined"
          ? localStorage.getItem("mesh_pioneer_uid") ||
            localStorage.getItem("BZR_PIONEER_UID") ||
            ""
          : "")
      ).trim();

      if (!targetUid) return null;

      try {
        const res = await fetch(
          `/api/passport?uid=${encodeURIComponent(targetUid)}`,
          { cache: "no-store", credentials: "include" }
        );
        if (!res.ok) return null;

        const data = await res.json().catch(() => null);
        const node = data?.pioneer;
        if (!node?.uid) return null;

        let syncedState: PioneerState | null = null;
        setPioneer((prev) => {
          syncedState = {
            ...prev,
            uid: node.uid,
            username: node.username || prev.username,
            publicKey: node.walletAddress ?? prev.publicKey,
            tier: (node.tier as NodeTier) || prev.tier,
            role: node.assignedChamber || prev.role,
            status: (node.isFrozen
              ? "FROZEN"
              : (node.status as NodeStatus) || prev.status || "ACTIVE") as NodeStatus,
            trustScore: node.trustScore ?? prev.trustScore ?? 100,
            isHydrated: true,
            isDemo: false,
          };
          if (typeof window !== "undefined") {
            persistPioneerUiHint(syncedState);
            if (syncedState.isAuthenticated) {
              window.localStorage.setItem("mesh_session_active", "true");
            } else {
              window.localStorage.removeItem("mesh_session_active");
            }
          }
          return syncedState;
        });

        return syncedState;
      } catch (err) {
        console.error("[MESH-AUTH] Server passport sync failed:", err);
        return null;
      }
    },
    [pioneer.uid]
  );

  useEffect(() => {
    if (didHydrateRef.current) return;
    didHydrateRef.current = true;

    try {
      if (typeof window === "undefined") return;

      // Scrub any legacy browser-stored Pi OAuth token; HttpOnly mesh_session is authoritative.
      localStorage.removeItem("pi_access_token");

      // Read localStorage mirrors strictly as non-authoritative UI hints (never auth or Bearer tokens).
      const cachedRaw = localStorage.getItem("pi_auth_user");
      const cachedUser = cachedRaw ? JSON.parse(cachedRaw) : null;
      const meshUid =
        cachedUser?.uid ||
        localStorage.getItem("mesh_pioneer_uid") ||
        localStorage.getItem("BZR_PIONEER_UID") ||
        undefined;
      const meshUser =
        cachedUser?.username ||
        localStorage.getItem("mesh_pioneer_id") ||
        localStorage.getItem("BZR_PIONEER_USER") ||
        undefined;

      setPioneer((prev) => ({
        ...prev,
        uid: meshUid || prev.uid,
        username: meshUser || prev.username,
        publicKey: cachedUser?.publicKey || prev.publicKey,
        tier: (cachedUser?.tier as NodeTier) || prev.tier || "CITIZEN",
        role: cachedUser?.role || prev.role || "NONE",
        status: (cachedUser?.status as NodeStatus) || prev.status || "ACTIVE",
        trustScore: cachedUser?.trustScore ?? prev.trustScore ?? 100,
        accessToken: null,
        isAuthenticated: false,
        isHydrated: true,
      }));

      void syncSessionFromServer();
    } catch (e) {
      console.error("[MESH-AUTH] Failed to hydrate pioneer session:", e);
      setPioneer((prev) => ({ ...prev, isHydrated: true }));
    }
  }, [syncSessionFromServer]);

  const switchFounderRole = useCallback(
    async (params: RoleSwitchParams): Promise<PioneerState> => {
      const targetUid = (pioneer.uid || "").trim();
      if (!targetUid) {
        throw new Error("MISSING_TARGET_UID: Authenticate a Pioneer session first.");
      }

      const explicitToken = sanitizeClientBearerToken(
        params.piAccessToken ?? params.accessToken
      );

      const realToken =
        explicitToken || sanitizeClientBearerToken(pioneer.accessToken);

      const useDevOverride =
        !realToken &&
        process.env.NODE_ENV !== "production" &&
        (params.allowDevOverride ?? true);

      if (!realToken && !useDevOverride) {
        throw new Error(
          "MISSING_PI_ACCESS_TOKEN: Sign in via Pi Browser or enable local dev override."
        );
      }

      const res = await fetch("/api/founder/account-role", {
        method: "POST",
        credentials: "include",
        headers: buildBearerAuthHeaders(realToken, {
          "Content-Type": "application/json",
        }),
        body: JSON.stringify({
          targetUid,
          username: pioneer.username,
          targetTier: params.targetTier,
          requestedRole: params.requestedRole,
          ...(realToken ? { accessToken: realToken } : {}),
          ...(useDevOverride ? { devOverride: true } : {}),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.pioneer) {
        throw new Error(data?.error || `HTTP_${res.status}: Role update rejected.`);
      }

      const persisted = data.pioneer;
      const nextState: PioneerState = {
        ...pioneer,
        uid: persisted.uid,
        username: persisted.username,
        publicKey: persisted.walletAddress ?? pioneer.publicKey,
        tier: persisted.tier as NodeTier,
        role: persisted.assignedChamber ?? params.requestedRole,
        status: (persisted.status as NodeStatus) || "ACTIVE",
        trustScore: persisted.trustScore ?? pioneer.trustScore ?? 100,
        accessToken: realToken,
        isAuthenticated: true,
        isHydrated: true,
      };

      login(nextState);
      return nextState;
    },
    [pioneer, login]
  );

  const logout = useCallback((): void => {
    if (typeof window !== "undefined") {
      localStorage.removeItem("pi_auth_user");
      localStorage.removeItem("mesh_session_active");
      localStorage.removeItem("mesh_genesis_cleared");
      localStorage.removeItem("mesh_passkey_id");
      localStorage.removeItem("mesh_master_ts");
      localStorage.removeItem("mesh_pioneer_uid");
      localStorage.removeItem("mesh_pioneer_id");
      localStorage.removeItem("pi_access_token");
      localStorage.removeItem("BZR_PIONEER_UID");
      localStorage.removeItem("BZR_PIONEER_USER");
      void fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      }).catch(() => {});
      void fetch("/api/passport/demo", { method: "DELETE", credentials: "include" }).catch(() => {});
    }
    setPioneer({ ...FALLBACK_PIONEER, isHydrated: true });
  }, []);

  const executeStakePayment = useCallback(
    async (amount: number): Promise<void> => {
      try {
        if (pioneer.status === "FROZEN" || pioneer.status === "SUSPENDED") {
          throw new Error(
            `MESH-SCAN: Pioneer account status is ${pioneer.status}. Staking is blocked.`
          );
        }

        const walletProvider =
          typeof window !== "undefined"
            ? (window as any).freighterApi || (window as any).stellar || (window as any).piWallet
            : null;
        const isPiBrowser =
          typeof window !== "undefined" &&
          (Boolean((window as any).Pi) ||
            (typeof navigator !== "undefined" &&
              navigator.userAgent.includes("PiBrowser")));

        if (!walletProvider || typeof walletProvider.signTransaction !== "function") {
          throw new Error(
            isPiBrowser
              ? "Direct Soroban wallet signing (Freighter/Stellar adapter) is unavailable inside Pi Browser. Use a compatible Stellar wallet browser or wait for native Pi Payment staking support."
              : "No browser wallet signTransaction adapter detected. Connect a compatible wallet or route signing through a relayer."
          );
        }

        const runtimeSnapshot = await fetchRuntimeSorobanSnapshot();
        const runtimeIsMainnet =
          runtimeSnapshot?.piSandbox === false ||
          Boolean(
            runtimeSnapshot?.network &&
              runtimeSnapshot.network.toUpperCase().includes("MAINNET")
          );
        const clientIsMainnet =
          runtimeIsMainnet ||
          process.env.NEXT_PUBLIC_PI_SANDBOX === "false" ||
          (typeof window !== "undefined" && isMainnetListingHost(window.location.hostname));
        const clientEnv = {
          NEXT_PUBLIC_PI_SANDBOX: clientIsMainnet ? "false" : "true",
          NEXT_PUBLIC_PI_RPC_URL: process.env.NEXT_PUBLIC_PI_RPC_URL,
          NEXT_PUBLIC_PI_TESTNET_RPC: process.env.NEXT_PUBLIC_PI_TESTNET_RPC,
          NEXT_PUBLIC_PI_MAINNET_RPC_URL: process.env.NEXT_PUBLIC_PI_MAINNET_RPC_URL,
          NEXT_PUBLIC_PI_NETWORK_PASSPHRASE: process.env.NEXT_PUBLIC_PI_NETWORK_PASSPHRASE,
          NEXT_PUBLIC_PI_MAINNET_PASSPHRASE: process.env.NEXT_PUBLIC_PI_MAINNET_PASSPHRASE,
          NEXT_PUBLIC_STAKE_CONTRACT_ID: process.env.NEXT_PUBLIC_STAKE_CONTRACT_ID,
          NEXT_PUBLIC_STAKE_MAINNET_CONTRACT_ID:
            process.env.NEXT_PUBLIC_STAKE_MAINNET_CONTRACT_ID,
          NEXT_PUBLIC_MESH_VAULTS_CONTRACT_ID: process.env.NEXT_PUBLIC_MESH_VAULTS_CONTRACT_ID,
          NEXT_PUBLIC_BAZAAR_VAULT_CONTRACT_ID: process.env.NEXT_PUBLIC_BAZAAR_VAULT_CONTRACT_ID,
          NEXT_PUBLIC_BAZAAR_VAULT_MAINNET_CONTRACT_ID:
            process.env.NEXT_PUBLIC_BAZAAR_VAULT_MAINNET_CONTRACT_ID,
          NEXT_PUBLIC_PI_TOKEN_CONTRACT: process.env.NEXT_PUBLIC_PI_TOKEN_CONTRACT,
          NEXT_PUBLIC_PI_MAINNET_TOKEN_CONTRACT:
            process.env.NEXT_PUBLIC_PI_MAINNET_TOKEN_CONTRACT,
        };

        // Dedicated staking vault contract: kept isolated from buyer escrow vault (CAP-84 base comparison)
        const rawTargetContractId =
          (runtimeSnapshot?.stakeContractId || "").trim() ||
          resolveStakeContractId(clientEnv);
        const rawBuyerEscrowContractId =
          (runtimeSnapshot?.vaultContractId || "").trim() ||
          resolveVaultContractId(clientEnv);
        const targetContractId = resolveBaseContractAddress(rawTargetContractId);
        const buyerEscrowContractId = resolveBaseContractAddress(rawBuyerEscrowContractId);
        if (
          buyerEscrowContractId &&
          targetContractId &&
          targetContractId === buyerEscrowContractId
        ) {
          throw new Error(
            "MESH-SCAN: Staking contract must be isolated from buyer escrow vault contract. Configure NEXT_PUBLIC_STAKE_CONTRACT_ID."
          );
        }

        const targetMethod = (
          process.env.NEXT_PUBLIC_STAKE_METHOD || "lock_funds"
        ).trim();

        const rawTokenContractId =
          (runtimeSnapshot?.tokenContractId || "").trim() ||
          resolveTokenContractId(clientEnv);
        const tokenContractId = resolveBaseContractAddress(rawTokenContractId);

        const rawUserPublicKey = (
          pioneer?.publicKey ||
          process.env.NEXT_PUBLIC_TESTNET_WALLET ||
          process.env.NEXT_PUBLIC_PI_ADMIN_PUBLIC_KEY ||
          ""
        ).trim();
        const userPublicKey = resolveBaseAccountAddress(rawUserPublicKey);

        const rawRecipientPublicKey = (
          process.env.NEXT_PUBLIC_STAKE_RECIPIENT ||
          process.env.NEXT_PUBLIC_PI_ADMIN_PUBLIC_KEY ||
          rawUserPublicKey
        ).trim();
        const parsedRecipient = parseSorobanAddress(rawRecipientPublicKey);

        if (!targetContractId) {
          throw new Error(
            "MESH-SCAN: Target stake contract ID is missing or invalid (expected C... or CAP-84 W... StrKey)."
          );
        }
        if (!userPublicKey) {
          throw new Error(
            "MESH-SCAN: Pioneer wallet key is missing or invalid (expected G... or M... account StrKey)."
          );
        }
        if (!parsedRecipient.valid) {
          throw new Error(
            "MESH-SCAN: Stake recipient address is invalid (expected G..., M..., C..., or W... StrKey)."
          );
        }
        if (targetMethod !== "transfer" && !tokenContractId) {
          throw new Error(
            "MESH-SCAN: Token contract ID is missing or invalid (expected C... or CAP-84 W... StrKey)."
          );
        }
        if (!Number.isFinite(amount) || amount <= 0) {
          throw new Error("MESH-SCAN: Stake amount must be greater than zero.");
        }

        const stroopsAmount = BigInt(Math.round(amount * 10_000_000));
        if (stroopsAmount <= 0n) {
          throw new Error(
            "MESH-SCAN: Stake amount is too small after stroop conversion (must be >= 0.0000001)."
          );
        }

        const rpcUrl =
          (runtimeSnapshot?.sorobanRpcUrl || "").trim() ||
          resolveSorobanRpcUrl(clientEnv);
        const networkPassphrase =
          (runtimeSnapshot?.networkPassphrase || "").trim() ||
          resolveNetworkPassphrase(clientEnv);

        const server = new StellarSdk.rpc.Server(rpcUrl, {
          allowHttp: rpcUrl.startsWith("http://"),
        });

        const account = await server.getAccount(userPublicKey);
        const contract = new StellarSdk.Contract(targetContractId);

        let invokeOperation: StellarSdk.xdr.Operation;

        if (targetMethod === "transfer") {
          invokeOperation = contract.call(
            "transfer",
            StellarSdk.Address.fromString(userPublicKey).toScVal(),
            StellarSdk.Address.fromString(parsedRecipient.baseAddress).toScVal(),
            StellarSdk.nativeToScVal(stroopsAmount, { type: "i128" })
          );
        } else {
          const escrowId = `STAKE_${Date.now().toString().slice(-8)}`;
          const durationSecs = BigInt(7 * 24 * 60 * 60);
          const isMuxedRecipient =
            parsedRecipient.kind === "MUXED_CONTRACT" ||
            parsedRecipient.kind === "MUXED_ACCOUNT";

          invokeOperation = contract.call(
            isMuxedRecipient ? "lock_funds_muxed" : "lock_funds",
            StellarSdk.xdr.ScVal.scvSymbol(escrowId),
            StellarSdk.Address.fromString(tokenContractId!).toScVal(),
            StellarSdk.Address.fromString(userPublicKey).toScVal(),
            StellarSdk.Address.fromString(
              isMuxedRecipient ? parsedRecipient.address : parsedRecipient.baseAddress
            ).toScVal(),
            StellarSdk.nativeToScVal(stroopsAmount, { type: "i128" }),
            StellarSdk.nativeToScVal(durationSecs, { type: "u64" })
          );
        }

        const tx = new StellarSdk.TransactionBuilder(account, {
          fee: "100000",
          networkPassphrase,
        })
          .addOperation(invokeOperation)
          .setTimeout(30)
          .build();

        const simulatedTx = await server.simulateTransaction(tx);

        if (StellarSdk.rpc.Api.isSimulationError(simulatedTx)) {
          throw new Error(`Simulation failed: ${simulatedTx.error}`);
        }

        const assembledTx = StellarSdk.rpc.assembleTransaction(tx, simulatedTx).build();

        const signResult = await walletProvider.signTransaction(assembledTx.toXDR(), {
          networkPassphrase,
        });

        if (signResult?.error) {
          throw new Error(`Signature rejected: ${signResult.error}`);
        }

        const signedXdr =
          typeof signResult === "string"
            ? signResult
            : signResult?.signedTxXdr || signResult?.xdr || signResult?.txXdr;

        if (!signedXdr || typeof signedXdr !== "string") {
          throw new Error("Signed transaction XDR missing.");
        }

        const signedTx = StellarSdk.TransactionBuilder.fromXDR(signedXdr, networkPassphrase);
        assertSignedTxMatchesPrepared(assembledTx, signedTx);

        const sendRes = await server.sendTransaction(signedTx);
        if (sendRes.status === "ERROR") {
          throw new Error(
            `Transaction submission rejected: ${JSON.stringify(sendRes.errorResult)}`
          );
        }

        let txStatus = await server.getTransaction(sendRes.hash);
        let attempts = 0;
        const maxAttempts = 20;

        while (
          txStatus.status === StellarSdk.rpc.Api.GetTransactionStatus.NOT_FOUND &&
          attempts < maxAttempts
        ) {
          attempts++;
          await new Promise((resolve) => setTimeout(resolve, 1500));
          txStatus = await server.getTransaction(sendRes.hash);
        }

        if (txStatus.status !== StellarSdk.rpc.Api.GetTransactionStatus.SUCCESS) {
          throw new Error(
            `Transaction ${sendRes.hash} did not succeed (status: ${txStatus.status}).`
          );
        }

        setPioneer((prev) => {
          const newState: PioneerState = {
            ...prev,
            trustScore: Math.min((prev.trustScore || 50) + 10, 100),
          };
          persistPioneerUiHint(newState);
          return newState;
        });
      } catch (error) {
        console.error("[MESH-AUTH] executeStakePayment error:", error);
        throw error;
      }
    },
    [pioneer?.publicKey, pioneer?.status]
  );

  const contextValue = useMemo(() => {
    const isDemo = Boolean(pioneer.isDemo);
    const normalizedRole = (pioneer.role || "").trim().toUpperCase();
    const hasActiveRole = Boolean(
      !isDemo &&
        pioneer.isAuthenticated &&
        normalizedRole &&
        normalizedRole !== "NONE" &&
        normalizedRole !== "GUEST"
    );
    const founder =
      !isDemo &&
      (isFounderSubject({ role: pioneer.role }) ||
        isFounderSubject({ role: pioneer.tier }));
    void normalizeTierLevel(pioneer.tier);

    return {
      pioneer,
      setPioneer,
      login,
      logout,
      syncSessionFromServer,
      switchFounderRole,
      executeStakePayment,
      isHydrated: pioneer.isHydrated,
      accessToken: pioneer.accessToken,
      hasActiveRole,
      isFounder: founder,
      isDemo,
    };
  }, [
    pioneer,
    login,
    logout,
    syncSessionFromServer,
    switchFounderRole,
    executeStakePayment,
  ]);

  return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextType => useContext(AuthContext) ?? FALLBACK_AUTH;
export default useAuth;