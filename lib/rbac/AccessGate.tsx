// Location: lib/rbac/AccessGate.tsx
'use client';

import React from 'react';
import Link from 'next/link';
import { ShieldAlert, Terminal, Lock } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import {
  isFounderSubject,
  normalizeTierLevel,
  type GovernanceTierLevel,
} from '@/app/lib/governance/tierRbac';

export type AccessGateRequiredRole =
  | 'ECO_DEVELOPER'
  | 'DEFI_ARBITRAGEUR'
  | 'MESH_VALIDATOR'
  | 'GENESIS_ELDER'
  | 'BAZAAR_FOUNDER';

interface AccessGateProps {
  requiredRole: AccessGateRequiredRole;
  requiredModule?: string;
  children: React.ReactNode;
}

const ROLE_REQUIRED_TIER: Record<AccessGateRequiredRole, GovernanceTierLevel> = {
  ECO_DEVELOPER: 2,
  DEFI_ARBITRAGEUR: 3,
  MESH_VALIDATOR: 4,
  GENESIS_ELDER: 5,
  BAZAAR_FOUNDER: 5,
};

export default function AccessGate({
  requiredRole,
  requiredModule = '01',
  children,
}: AccessGateProps) {
  const { pioneer, isFounder } = useAuth();

  const statusUpper = String(pioneer?.status || '').toUpperCase();
  const isQuarantined =
    statusUpper === 'SUSPENDED' ||
    statusUpper === 'FROZEN' ||
    statusUpper === 'QUARANTINED' ||
    (pioneer as { quarantineStatus?: string } | undefined)?.quarantineStatus ===
      'QUARANTINED' ||
    Boolean((pioneer as { isFrozen?: boolean } | undefined)?.isFrozen);

  const founder =
    isFounder ||
    isFounderSubject({
      tier: pioneer?.tier,
      role: pioneer?.role,
    });
  const currentTier = normalizeTierLevel(pioneer?.tier ?? 1);
  const requiredTier = ROLE_REQUIRED_TIER[requiredRole];

  const isFounderSegregatedFromJury =
    requiredRole === 'GENESIS_ELDER' && founder;

  const isAuthorized = Boolean(
    pioneer?.isAuthenticated &&
      !isQuarantined &&
      (requiredRole === 'BAZAAR_FOUNDER'
        ? founder
        : requiredRole === 'GENESIS_ELDER'
        ? !founder && currentTier >= 5
        : founder || currentTier >= requiredTier)
  );

  if (!isAuthorized) {
    return (
      <div className="w-full p-4 rounded-2xl border border-amber-800/70 bg-slate-900 text-amber-200 font-mono flex flex-col gap-3 my-2">
        <div className="flex items-center gap-2 text-amber-300 text-xs font-semibold uppercase tracking-wider">
          {isQuarantined ? (
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
          ) : (
            <Lock className="w-4 h-4 shrink-0" />
          )}
          <span>
            {isQuarantined
              ? 'Account Safety Lock / Quarantine'
              : isFounderSegregatedFromJury
              ? 'Constitutional Separation (Chamber 1)'
              : 'Clearance Required'}
          </span>
        </div>

        <p className="text-xs text-slate-300 font-sans leading-relaxed">
          {isQuarantined
            ? 'Your account is currently paused or quarantined. Lift stasis or complete remedial steps to restore access.'
            : isFounderSegregatedFromJury
            ? 'BAZAAR_FOUNDER (Chamber 1) is constitutionally segregated from 5-Elder VRF jury actions. Use the Founder Console for Chamber 1 oversight or switch to GENESIS on Testnet.'
            : `This action requires [${requiredRole}] (Tier ${requiredTier}) certification.`}
        </p>

        <Link
          href={
            isQuarantined
              ? '/recovery'
              : isFounderSegregatedFromJury
              ? '/founder'
              : `/academy/module-${requiredModule}`
          }
          className="mt-1 w-full min-h-[44px] py-2.5 px-3 bg-amber-950/60 hover:bg-amber-900/60 border border-amber-700/70 rounded-xl text-center text-xs font-semibold text-amber-200 uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
        >
          <Terminal className="w-3.5 h-3.5 shrink-0" />
          <span>
            {isQuarantined
              ? 'Open Account Recovery'
              : isFounderSegregatedFromJury
              ? 'Open Founder Console'
              : `Complete Module ${requiredModule}`}
          </span>
        </Link>
      </div>
    );
  }

  return <>{children}</>;
}
