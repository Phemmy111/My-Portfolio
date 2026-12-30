"use client";

import React, { useEffect, useState } from "react";
import { ArrowLeft, Store } from "lucide-react";

export default function BackToStoreAdminButton() {
  const [storeAdminUrl, setStoreAdminUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        const url = data?.user?.storeAdminUrl;
        if (typeof url === "string" && /^https?:\/\//i.test(url)) {
          setStoreAdminUrl(url);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!storeAdminUrl) return null;

  return (
    <a
      href={storeAdminUrl}
      className="fixed top-3 right-3 z-40 inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3.5 sm:py-2 rounded-full bg-neutral-900/95 text-white dark:bg-white/95 dark:text-neutral-900 text-[11px] sm:text-xs font-semibold shadow-md border border-black/10 hover:opacity-90 transition-opacity backdrop-blur-sm"
      title="Return to your Obey Store admin dashboard"
    >
      <ArrowLeft className="w-3.5 h-3.5" />
      <Store className="w-3.5 h-3.5" />
      <span className="hidden sm:inline">Back to Store Admin</span>
      <span className="sm:hidden">Store Admin</span>
    </a>
  );
}
