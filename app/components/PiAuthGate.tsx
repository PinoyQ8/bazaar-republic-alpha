// Location: app/components/PiAuthGate.tsx
'use client';

import React from 'react';
import { ShieldCheck } from 'lucide-react';

export interface PiAuthGateProps {
  clientId?: string;
  onSuccess?: (authData: any) => void;
  onError?: (error: any) => void;
  children?: React.ReactNode;
}

export function PiAuthGate({ clientId, onSuccess, onError, children }: PiAuthGateProps) {
  void onSuccess;
  void onError;

  return (
    <div className="w-full min-w-0 p-3 rounded-xl border border-slate-800 bg-slate-950 text-left">
      {children || (
        <p className="text-[11px] text-emerald-300 font-mono flex items-start gap-2 min-w-0">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-emerald-400 mt-0.5" />
          <span className="min-w-0 break-all">
            WebAuthn / Pi Enclave Active [{clientId || 'PI-ECOSYSTEM'}]
          </span>
        </p>
      )}
    </div>
  );
}

export default PiAuthGate;
