import { NextRequest, NextResponse } from "next/server";
import {
  dbCreateWorkspace,
  dbCreateWorkspaceRule,
  dbGetWorkspaceBySlug,
} from "@/lib/db";

function verifyIntegrationSecret(req: NextRequest): boolean {
  const configured = process.env.OBEY_INTEGRATION_SECRET?.trim();
  if (!configured) return false;
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  return token.length > 0 && token === configured;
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

    const cleanSlug = String(store.slug).toLowerCase().trim();
    const products: any[] = Array.isArray(body?.products) ? body.products : [];
    const categories: any[] = Array.isArray(body?.categories) ? body.categories : [];
    const agentName = String(body?.agentName || `${store.name} Assistant`).trim();
    const welcomeMessage = String(
      body?.welcomeMessage || `Hi! I'm the ${store.name} assistant. How can I help you today?`
    ).trim();

    let workspace = await dbGetWorkspaceBySlug(cleanSlug);
    if (!workspace) {
      workspace = await dbCreateWorkspace({
        slug: cleanSlug,
        business_name: String(store.name),
        owner_name: String(store.name),
        owner_email: store.email || undefined,
        owner_phone: store.whatsappNumber || undefined,
        assistant_name: agentName,
        greeting_message: welcomeMessage,
        website_url: store.url || undefined,
        business_description:
          store.tagline || `Official online store for ${store.name}.`,
      } as any);
    }

    // Build a concise knowledge rule so the agent immediately knows the store catalog & policies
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

    return NextResponse.json({
      workspaceSlug: workspace?.slug || cleanSlug,
      workspaceId: workspace?.id || `store_${cleanSlug}`,
      chatWidgetUrl: `${baseUrl}/workspace/${workspace?.slug || cleanSlug}`,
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
