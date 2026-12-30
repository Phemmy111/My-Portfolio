import { NextRequest, NextResponse } from "next/server";
import {
  sql,
  dbGetWorkspaceBySlug,
  dbUpdateWorkspaceWhatsAppStatus,
} from "@/lib/db";
import {
  createEvolutionInstance,
  deleteEvolutionInstance,
  getEvolutionInstanceQR,
  getEvolutionConnectionState,
  setEvolutionInstanceWebhook,
  getEvolutionPairingCode,
  logoutEvolutionInstance,
  setEvolutionInstanceSettings,
} from "@/lib/whatsapp-gateway";

export const maxDuration = 45;
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const ws = await dbGetWorkspaceBySlug(slug);
    if (!ws) {
      return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
    }

    const isMainObey = ws.slug === "femi-adeleke" || ws.slug === "default";
    const instanceName = ws.whatsapp_instance_name || (isMainObey ? (process.env.EVOLUTION_INSTANCE_NAME || "obey") : `obey-${ws.slug}`);

    // 1. Check current connection state
    const stateData = await getEvolutionConnectionState(instanceName);
    const currentState = stateData?.instance?.state || "close";

    let connectedNumber = "";
    let profileName = "";
    let profilePicUrl = "";

    if (sql) {
      try {
        const [instRow] = await sql`
          SELECT "ownerJid", "profileName", "profilePicUrl"
          FROM evolution."Instance"
          WHERE LOWER(name) = ${instanceName.toLowerCase()} OR id = ${instanceName}
          LIMIT 1
        `;
        if (instRow?.ownerJid) {
          connectedNumber = instRow.ownerJid.replace(/@s\.whatsapp\.net|@lid/g, "").replace(/\D/g, "");
          profileName = instRow.profileName || "";
          profilePicUrl = instRow.profilePicUrl || "";
        }
      } catch (err) {
        console.warn("Could not query evolution instance owner:", err);
      }
    }

    // 2. If connected, update DB, activate blue ticks & online presence, and return status
    if (currentState === "open") {
      await dbUpdateWorkspaceWhatsAppStatus(ws.id, instanceName, "connected");
      setEvolutionInstanceSettings(instanceName).catch(() => {});
      return NextResponse.json({
        status: "connected",
        instanceName,
        connectedNumber,
        profileName,
        profilePicUrl,
        state: currentState,
      });
    }

    // 3. Passive status check - do NOT invoke connect/QR to avoid aborting active pairing codes
    const needQr = req.nextUrl.searchParams.get("qr") === "true";
    const qrData = needQr ? await getEvolutionInstanceQR(instanceName) : null;

    const computedStatus = currentState === "open" ? "connected" : (currentState === "connecting" ? "connecting" : "disconnected");

    return NextResponse.json({
      status: computedStatus,
      instanceName,
      connectedNumber,
      profileName,
      profilePicUrl,
      state: currentState,
      qrcode: qrData?.base64 || qrData?.qrcode?.base64 || null,
      pairingCode: qrData?.pairingCode || null,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || "Failed to fetch WhatsApp connection state" },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const ws = await dbGetWorkspaceBySlug(slug);
    if (!ws) {
      return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
    }

    const body = await req.json().catch(() => ({}));
    const action = body.action || "qr";
    const isMainObey = ws.slug === "femi-adeleke" || ws.slug === "default";
    const instanceName = ws.whatsapp_instance_name || (isMainObey ? (process.env.EVOLUTION_INSTANCE_NAME || "obey") : `obey-${ws.slug}`);
    const origin = req.headers.get("origin") || process.env.NEXT_PUBLIC_APP_URL || "https://obeyai.vercel.app";
    const webhookUrl = `${origin}/api/obey/whatsapp/webhook/${instanceName}`;

    // DISCONNECT / UNLINK FLOW
    if (action === "disconnect") {
      await logoutEvolutionInstance(instanceName);
      await dbUpdateWorkspaceWhatsAppStatus(ws.id, instanceName, "disconnected");
      return NextResponse.json({
        success: true,
        status: "disconnected",
        instanceName,
      });
    }

    // PLAN B: Pairing Code flow (no QR code / single mobile phone)
    if (action === "pairing_code") {
      const phoneNumber = body.phoneNumber || "";
      const cleaned = phoneNumber.replace(/\D/g, "");
      if (!cleaned || cleaned.length < 9) {
        return NextResponse.json(
          { error: "A valid Bot WhatsApp phone number with country code is required." },
          { status: 400 }
        );
      }

      // Request 8-digit Baileys pairing code from Evolution API
      const pairRes = await getEvolutionPairingCode(instanceName, cleaned);
      setEvolutionInstanceSettings(instanceName).catch(() => {});
      if (!pairRes.success || !pairRes.pairingCode) {
        return NextResponse.json(
          { error: pairRes.error || "Failed to generate 8-digit pairing code" },
          { status: 500 }
        );
      }

      await dbUpdateWorkspaceWhatsAppStatus(ws.id, instanceName, "connecting");

      return NextResponse.json({
        success: true,
        instanceName,
        pairingCode: pairRes.pairingCode,
        state: "connecting",
      });
    }

    // PLAN A: QR Code flow
    // 1. Create or ensure instance exists (Evolution may return QR immediately on create)
    const createRes = await createEvolutionInstance(instanceName).catch(() => null);
    let qrcode: string | null =
      createRes?.qrcode?.base64 || createRes?.base64 || null;
    let pairingCode: string | null =
      createRes?.qrcode?.pairingCode || createRes?.pairingCode || null;

    // 2. Set webhook for this instance
    await setEvolutionInstanceWebhook(instanceName, webhookUrl).catch(() => {});
    setEvolutionInstanceSettings(instanceName).catch(() => {});

    // 3. Fetch QR code (with one short retry while Evolution finishes booting the instance)
    let qrData: any = null;
    if (!qrcode) {
      qrData = await getEvolutionInstanceQR(instanceName).catch(() => null);
      qrcode = qrData?.base64 || qrData?.qrcode?.base64 || null;
      pairingCode = pairingCode || qrData?.pairingCode || null;
    }

    // 4. If instance already existed in a stuck/empty state (403 "already in use" + count: 0), recreate it
    let recreated: any = null;
    const alreadyInUse =
      createRes?.status === 403 ||
      /already in use/i.test(JSON.stringify(createRes || ""));
    if (!qrcode && alreadyInUse && !isMainObey) {
      await logoutEvolutionInstance(instanceName).catch(() => {});
      await deleteEvolutionInstance(instanceName).catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 1500));
      recreated = await createEvolutionInstance(instanceName).catch(() => null);
      qrcode = recreated?.qrcode?.base64 || recreated?.base64 || null;
      pairingCode =
        pairingCode || recreated?.qrcode?.pairingCode || recreated?.pairingCode || null;
      await setEvolutionInstanceWebhook(instanceName, webhookUrl).catch(() => {});
      setEvolutionInstanceSettings(instanceName).catch(() => {});
      if (!qrcode) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        qrData = await getEvolutionInstanceQR(instanceName).catch(() => null);
        qrcode = qrData?.base64 || qrData?.qrcode?.base64 || null;
        pairingCode = pairingCode || qrData?.pairingCode || null;
      }
    }

    if (!qrcode) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      qrData = await getEvolutionInstanceQR(instanceName).catch(() => null);
      qrcode = qrData?.base64 || qrData?.qrcode?.base64 || null;
      pairingCode = pairingCode || qrData?.pairingCode || null;
    }

    await dbUpdateWorkspaceWhatsAppStatus(ws.id, instanceName, "connecting");

    const debugSummary =
      !qrcode && !pairingCode
        ? ` [instance=${instanceName} create=${JSON.stringify(createRes)?.slice(0, 120)} recreate=${JSON.stringify(recreated)?.slice(0, 120)} connect=${JSON.stringify(qrData)?.slice(0, 120)}]`
        : "";

    return NextResponse.json({
      success: Boolean(qrcode || pairingCode),
      instanceName,
      qrcode,
      pairingCode,
      error:
        !qrcode && !pairingCode
          ? `WhatsApp gateway did not return a QR code yet.${debugSummary}`
          : undefined,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || "Failed to initialize WhatsApp instance" },
      { status: 500 }
    );
  }
}
