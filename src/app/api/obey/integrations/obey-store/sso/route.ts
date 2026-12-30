import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { setAuthSession } from "@/lib/auth-session";
import { dbGetWorkspaceBySlug } from "@/lib/db";

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") || "";
  const secret = process.env.OBEY_INTEGRATION_SECRET?.trim() || "";

  if (!token || !secret) {
    return NextResponse.redirect(new URL("/control-room", req.nextUrl.origin));
  }

  try {
    const [data, sig] = token.split(".");
    if (!data || !sig) {
      return NextResponse.redirect(new URL("/control-room", req.nextUrl.origin));
    }

    const expected = crypto.createHmac("sha256", secret).update(data).digest("base64url");
    if (
      sig.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
    ) {
      return NextResponse.redirect(new URL("/control-room", req.nextUrl.origin));
    }

    const payload = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
    if (!payload?.workspaceSlug || !payload?.exp || Date.now() > payload.exp) {
      return NextResponse.redirect(new URL("/control-room", req.nextUrl.origin));
    }

    // Security guard: never allow SSO into flagship workspace
    if (payload.workspaceSlug === "femi-adeleke") {
      return NextResponse.redirect(new URL("/control-room", req.nextUrl.origin));
    }

    const workspace = await dbGetWorkspaceBySlug(payload.workspaceSlug);
    await setAuthSession({
      workspaceSlug: payload.workspaceSlug,
      email: payload.email || workspace?.owner_email || undefined,
      phone: payload.phone || workspace?.owner_phone || undefined,
      ownerName: payload.ownerName || workspace?.owner_name || undefined,
      plan: workspace?.plan || "trial",
      storeAdminUrl: payload.storeAdminUrl || undefined,
      createdAt: Date.now(),
    });

    return NextResponse.redirect(new URL("/control-room", req.nextUrl.origin));
  } catch (err) {
    console.error("obey-store SSO error:", err);
    return NextResponse.redirect(new URL("/control-room", req.nextUrl.origin));
  }
}
