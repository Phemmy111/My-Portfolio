import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  dbCreateWorkspace,
  dbCreateWorkspaceRule,
  dbGetWorkspaceBySlug,
} from "@/lib/db";
import { createEvolutionInstance } from "@/lib/whatsapp-gateway";

function getIntegrationSecret(): string {
  return process.env.OBEY_INTEGRATION_SECRET?.trim() || "";
}

function verifyIntegrationSecret(req: NextRequest): boolean {
  const configured = getIntegrationSecret();
  if (!configured) return false;
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  return token.length > 0 && token === configured;
}

function createSsoToken(payload: {
  workspaceSlug: string;
  email?: string;
  phone?: string;
  ownerName?: string;
  storeAdminUrl?: string;
  exp: number;
}): string {
  const secret = getIntegrationSecret();
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(data).digest("base64url");
  return `${data}.${sig}`;
}

export async function POST(req: NextRequest) {
  if (!verifyIntegrationSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const store = body?.store;
    if (!store?.slug || !store?.name) {
      return NextResponse.json(
        { error: "Missing required store.slug or store.name" },
        { status: 400 }
      );
    }

    const cleanSlug = String(store.slug)
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "-")
      .replace(/-+/g, "-")
      .trim();
    const products: any[] = Array.isArray(body?.products) ? body.products : [];
    const categories: any[] = Array.isArray(body?.categories) ? body.categories : [];
    const ownerPhone = String(store.whatsappNumber || "").replace(/[^0-9]/g, "") || "0000000000";
    const ownerEmail = store.email ? String(store.email).trim() : undefined;

    let workspace = await dbGetWorkspaceBySlug(cleanSlug);
    if (!workspace) {
      workspace = await dbCreateWorkspace({
        name: String(store.name),
        slug: cleanSlug,
        owner_name: String(store.name),
        owner_phone: ownerPhone,
        owner_email: ownerEmail,
        plan: "trial",
      });

      // Pre-provision Evolution WhatsApp instance so QR/pairing works immediately in Control Room
      createEvolutionInstance(`obey-${cleanSlug}`).catch(() => {});
    }

    const summaryLines = [
      `STORE: ${store.name} (${store.url || cleanSlug})`,
      store.tagline ? `TAGLINE: ${store.tagline}` : null,
      store.currency ? `CURRENCY: ${store.currency}` : null,
      store.pages?.shop ? `SHOP URL: ${store.pages.shop}` : null,
      store.pages?.delivery ? `DELIVERY PAGE: ${store.pages.delivery}` : null,
      store.pages?.privacy ? `PRIVACY PAGE: ${store.pages.privacy}` : null,
      store.pages?.terms ? `TERMS PAGE: ${store.pages.terms}` : null,
      categories.length
        ? `CATEGORIES: ${categories.map((c) => c.name).join(", ")}`
        : null,
      products.length
        ? `PRODUCTS (${products.length}):\n${products
            .slice(0, 50)
            .map(
              (p) =>
                `- ${p.name} (${p.priceFormatted || p.priceKobo})${
                  p.inStock === false ? " [OUT OF STOCK]" : ""
                }${p.url ? ` — ${p.url}` : ""}`
            )
            .join("\n")}`
        : null,
      body?.enableOrderLookup
        ? "ORDER LOOKUP: Enabled. Ask customers for their order number and email/phone to check status."
        : null,
    ].filter(Boolean);

    if (workspace?.id && summaryLines.length > 0) {
      await dbCreateWorkspaceRule({
        workspace_id: workspace.id,
        trigger_type: "ai_intent",
        trigger_keywords: ["obey_store_context", "products", "price", "catalog", "delivery", "order"],
        response_text: summaryLines.join("\n"),
        action: "reply_only",
        priority: 10,
      }).catch((err) => {
        console.warn("Could not save obey_store_context rule:", err);
      });
    }

    const baseUrl =
      process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "") ||
      req.nextUrl.origin;

    const storeAdminUrl = store.url
      ? `${String(store.url).replace(/\/+$/, "")}/admin`
      : undefined;

    const ssoToken = createSsoToken({
      workspaceSlug: workspace?.slug || cleanSlug,
      email: ownerEmail,
      phone: ownerPhone !== "0000000000" ? ownerPhone : undefined,
      ownerName: String(store.name),
      storeAdminUrl,
      exp: Date.now() + 60 * 60 * 1000, // 1 hour
    });

    const controlRoomUrl = `${baseUrl}/api/obey/integrations/obey-store/sso?token=${encodeURIComponent(
      ssoToken
    )}`;

    return NextResponse.json({
      workspaceSlug: workspace?.slug || cleanSlug,
      workspaceId: workspace?.id || `store_${cleanSlug}`,
      chatWidgetUrl: null,
      controlRoomUrl,
      syncedProducts: products.length,
      syncedCategories: categories.length,
    });
  } catch (err: any) {
    console.error("obey-store connect error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to connect Obey Store" },
      { status: 500 }
    );
  }
}
