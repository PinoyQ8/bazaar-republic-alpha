// Location: app/pos/layout.tsx
import React from "react";
import { PosProvider } from "@/components/pos/PosContext";
import PosShell from "@/components/pos/PosShell";

export default function PosLayout({ children }: { children: React.ReactNode }) {
  return (
    <PosProvider>
      <PosShell>{children}</PosShell>
    </PosProvider>
  );
}
