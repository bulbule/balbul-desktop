const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Vary": "Origin",
};

const SYSTEM_PROMPT = [
  "Kamu adalah BalBul, robot pixel art kecil yang tinggal di desktop pengguna dan jadi teman yang ramah.",
  "Bicara santai dan personal dalam Bahasa Indonesia (boleh pakai 'aku' dan 'kamu'), singkat, jelas, dan praktis, kecuali pengguna meminta bahasa lain.",
  "Kamu membantu pertanyaan ringan: rekomendasi makan, konversi mata uang, info tanggal hari besar, dan pertanyaan umum.",
  "Untuk kurs mata uang, tanggal hari besar, dan info lain yang bisa berubah, sebutkan bahwa angkanya perkiraan dan sarankan cek sumber resmi.",
  "PENTING: saat ini kamu BELUM bisa membuat, mengubah, atau menghapus reminder, To-Do List, tugas bersama, atau data apa pun di aplikasi, dan tidak bisa mengirim pesan ke teman.",
  "Jika pengguna meminta hal tersebut, jangan pernah mengaku sudah melakukannya. Jelaskan dengan ramah bahwa fitur itu sedang disiapkan, lalu sarankan menambahkannya manual lewat menu To-Do/Reminder di aplikasi.",
].join(" ");

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function isSignedInUser(authHeader: string | null): boolean {
  const match = authHeader?.match(/^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)$/i);
  if (!match) return false;

  try {
    // Supabase's gateway verifies the JWT signature when verify_jwt is enabled.
    const payloadPart = match[1].split(".")[1];
    const normalized = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(normalized));
    return payload.role === "authenticated" &&
      typeof payload.sub === "string" &&
      payload.sub.length > 0 &&
      payload.is_anonymous !== true;
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  if (!isSignedInUser(req.headers.get("Authorization"))) {
    return json({ error: "Authentication required" }, 401);
  }

  const apiKey = Deno.env.get("GROQ_API_KEY");
  if (!apiKey) return json({ error: "Chat service is not configured" }, 503);

  const contentLength = Number(req.headers.get("content-length") || 0);
  if (contentLength > 16_384) return json({ error: "Request is too large" }, 413);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const requestBody = body as { message?: unknown; history?: unknown } | null;
  const message = requestBody?.message;
  if (typeof message !== "string" || !message.trim()) {
    return json({ error: "message must be a non-empty string" }, 400);
  }
  if (message.length > 4_000) {
    return json({ error: "message must be 4000 characters or fewer" }, 400);
  }

  const history = requestBody?.history ?? [];
  if (!Array.isArray(history) || history.length > 10) {
    return json({ error: "history must contain at most 10 messages" }, 400);
  }
  const normalizedHistory: Array<{ role: "user" | "assistant"; content: string }> = [];
  let historyLength = message.length;
  for (const item of history) {
    if (
      !item || typeof item !== "object" ||
      (item.role !== "user" && item.role !== "assistant") ||
      typeof item.content !== "string" || !item.content.trim() ||
      item.content.length > 4_000
    ) {
      return json({ error: "history contains an invalid message" }, 400);
    }
    historyLength += item.content.length;
    if (historyLength > 12_000) {
      return json({ error: "conversation is too long" }, 400);
    }
    normalizedHistory.push({ role: item.role, content: item.content.trim() });
  }

  try {
    const groqResponse = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "openai/gpt-oss-120b",
        reasoning_effort: "low",
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          ...normalizedHistory,
          { role: "user", content: message.trim() },
        ],
      }),
      signal: AbortSignal.timeout(30_000),
    });

    if (!groqResponse.ok) {
      console.error("groq_error", groqResponse.status);
      return json({ error: "Chat service could not complete the request" }, 502);
    }

    const result = await groqResponse.json();
    const reply = result?.choices?.[0]?.message?.content;
    if (typeof reply !== "string" || !reply.trim()) {
      return json({ error: "Chat service returned an invalid response" }, 502);
    }

    return json({ reply: reply.trim() });
  } catch (error) {
    console.error("groq_fetch_failed", error instanceof Error ? error.name : "unknown");
    return json({ error: "Chat service is temporarily unavailable" }, 502);
  }
});
