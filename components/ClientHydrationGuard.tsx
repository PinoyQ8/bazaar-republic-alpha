"use client";

export default function ClientHydrationGuard({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
