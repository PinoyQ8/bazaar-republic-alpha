// Location: hooks/useSortingHat.ts
"use client";

import { useCallback, useEffect, useState } from "react";
import {
  evaluatePioneerSortingHat,
  type SortingHatResult,
} from "@/lib/governance/sortingHat";
import {
  TOTAL_ACADEMY_PHASES,
  type AcademyModuleKey,
} from "@/lib/governance/academyCurriculum";

export interface SortingHatApiData extends SortingHatResult {
  username?: string;
  trustScore?: number;
  completedModules?: number;
  completedModuleKeys?: AcademyModuleKey[];
  totalPhases?: number;
  stakedPi?: number;
  uptimeShield?: number;
  storedTier?: string;
  storedChamber?: string;
}

export function useSortingHat(uid?: string | null) {
  const cleanUid = (uid || "").trim();

  const [data, setData] = useState<SortingHatApiData>(() => ({
    ...evaluatePioneerSortingHat({
      uid: cleanUid || "anonymous_visitor",
      isAuthenticated: Boolean(cleanUid),
      isFrozen: false,
      completedModules: 0,
      trustScore: 0,
      stakedPi: 0,
      uptimeShield: 0,
      hasActiveTelemetry: false,
      isGenesisCohort: false,
    }),
    completedModules: 0,
    completedModuleKeys: [],
    totalPhases: TOTAL_ACADEMY_PHASES,
  }));
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!cleanUid) {
      setData({
        ...evaluatePioneerSortingHat({
          uid: "anonymous_visitor",
          isAuthenticated: false,
          isFrozen: false,
          completedModules: 0,
          trustScore: 0,
          stakedPi: 0,
          uptimeShield: 0,
          hasActiveTelemetry: false,
          isGenesisCohort: false,
        }),
        completedModules: 0,
        completedModuleKeys: [],
        totalPhases: TOTAL_ACADEMY_PHASES,
      });
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/sorting-hat?uid=${encodeURIComponent(cleanUid)}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok || !json?.success || !json?.evaluation) {
        throw new Error(json?.error || "Unable to fetch Sorting Hat evaluation");
      }
      setData(json.evaluation);
    } catch (err: any) {
      setError(err?.message || "Sorting Hat check failed");
    } finally {
      setLoading(false);
    }
  }, [cleanUid]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return {
    sorting: data,
    loading,
    error,
    refresh,
  };
}