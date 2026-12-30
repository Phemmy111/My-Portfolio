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
      className="fixed bottom-4 left-4 z-50 inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 text-xs font-semibold shadow-lg border border-black/10 hover:opacity-90 transition-opacity"
      title="Return to your Obey Store admin dashboard"
    >
      <ArrowLeft className="w-3.5 h-3.5" />
      <Store className="w-3.5 h-3.5" />
      <span>Back to Store Admin</span>
    </a>
  );
}
