import { Metadata } from 'next';
import React from 'react';

// 🛡️ MESH METADATA OVERRIDE
export const metadata: Metadata = {
  title: 'Cryptographic Vault // Project Bazaar',
  description: 'Isolated Pi Network Authentication Matrix',
};

export default function VaultLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <section className="vault-perimeter-node w-full h-full relative">
      {children}
    </section>
  );
}