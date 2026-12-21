import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const event = body?.event;
    const session = body?.session;
    const payload = body?.payload;
    const from = payload?.from;
    const msgId = payload?.id;

    console.log(
      `[WAHA Test] event=${event} session=${session} from=${from} id=${msgId} raw=${JSON.stringify(body).slice(0, 1000)}`
    );

    if (from === "status@broadcast" && msgId && session) {
      const wahaUrl = process.env.WAHA_API_URL || "https://waha-test-r767.onrender.com";
      const wahaKey = process.env.WAHA_API_KEY || "test-waha-key-2026";

      const seenRes = await fetch(`${wahaUrl}/api/sendSeen`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Api-Key": wahaKey,
        },
        body: JSON.stringify({
          session,
          chatId: "status@broadcast",
          messageId: msgId,
          participant: payload?.participant || payload?._data?.Info?.Sender || undefined,
        }),
      });

      const seenText = await seenRes.text();
      console.log(`[WAHA Test] sendSeen status=${seenRes.status} body=${seenText}`);
    }

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error("[WAHA Test] Error:", err);
    return NextResponse.json({ ok: false, error: err?.message }, { status: 500 });
  }
}
