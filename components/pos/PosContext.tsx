// Location: components/pos/PosContext.tsx
"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export type PosStaffRole = "OWNER" | "MANAGER" | "CASHIER";

export interface PosStaffUser {
  staffId: string;
  staffRole: PosStaffRole;
  displayName: string;
  canVoid: boolean;
  canAdjustStock: boolean;
  maxDiscountBps: number;
  pioneerUid: string | null;
}

export interface PosShiftRecord {
  id: string;
  shiftNumber: string;
  terminalId: string;
  openedByStaffId: string;
  openedAt: string;
  openingCashMinor: number;
  closedByStaffId?: string | null;
  closedAt?: string | null;
  expectedCashMinor: number;
  countedCashMinor?: number | null;
  varianceMinor?: number | null;
  totalPiStroops: string;
  totalCashMinor: number;
  orderCount: number;
  status: "OPEN" | "CLOSED";
  openedBy?: { id: string; displayName: string; staffRole: string } | null;
}

export interface PosShiftSummary {
  paidOrders: number;
  voidedOrders: number;
  pendingOrders: number;
}

interface PosContextValue {
  staff: PosStaffUser | null;
  bootstrapped: boolean;
  loadingAuth: boolean;
  shift: PosShiftRecord | null;
  shiftSummary: PosShiftSummary | null;
  loadingShift: boolean;
  terminalId: string;
  setTerminalId: (id: string) => void;
  refreshAuth: () => Promise<void>;
  refreshShift: () => Promise<void>;
  logoutStaff: () => Promise<void>;
  setStaffSession: (staff: PosStaffUser) => void;
}

const PosContext = createContext<PosContextValue | undefined>(undefined);

export function PosProvider({ children }: { children: React.ReactNode }) {
  const [staff, setStaff] = useState<PosStaffUser | null>(null);
  const [bootstrapped, setBootstrapped] = useState<boolean>(true);
  const [loadingAuth, setLoadingAuth] = useState<boolean>(true);
  const [shift, setShift] = useState<PosShiftRecord | null>(null);
  const [shiftSummary, setShiftSummary] = useState<PosShiftSummary | null>(null);
  const [loadingShift, setLoadingShift] = useState<boolean>(false);
  const [terminalId, setTerminalId] = useState<string>("COUNTER-1");

  const refreshShift = useCallback(async () => {
    setLoadingShift(true);
    try {
      const res = await fetch(
        `/api/pos/shifts/current?terminalId=${encodeURIComponent(terminalId)}`,
        { cache: "no-store", credentials: "include" }
      );
      if (!res.ok) {
        setShift(null);
        setShiftSummary(null);
        return;
      }
      const data = await res.json().catch(() => null);
      setShift(data?.shift ?? null);
      setShiftSummary(data?.summary ?? null);
    } catch {
      setShift(null);
      setShiftSummary(null);
    } finally {
      setLoadingShift(false);
    }
  }, [terminalId]);

  const refreshAuth = useCallback(async () => {
    setLoadingAuth(true);
    try {
      const res = await fetch("/api/pos/auth/me", {
        cache: "no-store",
        credentials: "include",
      });
      const data = await res.json().catch(() => null);
      setBootstrapped(data?.bootstrapped !== false);
      if (data?.authenticated && data?.staff?.staffId) {
        setStaff(data.staff);
      } else {
        setStaff(null);
      }
    } catch {
      setStaff(null);
    } finally {
      setLoadingAuth(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  useEffect(() => {
    if (staff) {
      void refreshShift();
    } else {
      setShift(null);
      setShiftSummary(null);
    }
  }, [staff, refreshShift]);

  const logoutStaff = useCallback(async () => {
    try {
      await fetch("/api/pos/auth/logout", {
        method: "POST",
        credentials: "include",
      });
    } catch {
      // Ignore network hiccups on local lock
    }
    setStaff(null);
    setShift(null);
    setShiftSummary(null);
  }, []);

  const setStaffSession = useCallback((nextStaff: PosStaffUser) => {
    setBootstrapped(true);
    setStaff(nextStaff);
  }, []);

  const value = useMemo<PosContextValue>(
    () => ({
      staff,
      bootstrapped,
      loadingAuth,
      shift,
      shiftSummary,
      loadingShift,
      terminalId,
      setTerminalId,
      refreshAuth,
      refreshShift,
      logoutStaff,
      setStaffSession,
    }),
    [
      staff,
      bootstrapped,
      loadingAuth,
      shift,
      shiftSummary,
      loadingShift,
      terminalId,
      refreshAuth,
      refreshShift,
      logoutStaff,
      setStaffSession,
    ]
  );

  return <PosContext.Provider value={value}>{children}</PosContext.Provider>;
}

export function usePos(): PosContextValue {
  const ctx = useContext(PosContext);
  if (!ctx) {
    throw new Error("usePos must be used within a PosProvider");
  }
  return ctx;
}
