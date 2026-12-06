"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function LogInPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/scan");
  }, [router]);

  return null;
}