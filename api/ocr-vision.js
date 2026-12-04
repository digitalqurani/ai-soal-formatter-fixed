export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Metode tidak didukung." });

  const { imageData, pageNumber = 1, totalPages = 1 } = req.body || {};
  if (typeof imageData !== "string" || !imageData.startsWith("data:image/")) {
    return res.status(400).json({ error: "Data gambar tidak valid." });
  }
  if (imageData.length > 4_000_000) {
    return res.status(413).json({ error: "Gambar terlalu besar. Crop atau kompres foto lalu coba lagi." });
  }

  const match = imageData.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return res.status(400).json({ error: "Format gambar harus berupa data URL base64." });
  const mimeType = match[1];
  const base64Data = match[2];
  const prompt = `Salin semua tulisan yang terlihat pada halaman ${pageNumber} dari ${totalPages}. Ini adalah naskah ujian dengan tulisan tangan Arab.\n\nATURAN:\n1. Salin teks Arab dengan aksara Arab, bukan transliterasi Latin.\n2. Pertahankan kata, nomor soal, tanda baca, harakat yang terlihat, dan urutan soal.\n3. Jangan menebak, memperbaiki ejaan, menerjemahkan, atau menjawab soal.\n4. Jika kata benar-benar tidak terbaca, tulis [غير واضح].\n5. Jangan tambahkan judul, pengantar, atau komentar yang tidak tampak di foto.\n6. Tulis setiap soal pada baris terpisah.\n7. Keluarkan hanya transkripsi.`;

  const geminiKey = process.env.GEMINI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  const geminiModel = process.env.GEMINI_VISION_MODEL || "gemini-3.8-flash";
  const groqModel = process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b";
  const openaiModel = process.env.OPENAI_VISION_MODEL || process.env.OPENAI_MODEL || "gpt-4o-mini";
  const errors = [];

  async function postJson(provider, endpoint, apiKey, body, extraHeaders = {}) {
    if (!apiKey) throw new Error(`${provider}: API key belum diatur di Environment Variables Vercel.`);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45_000);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json", ...extraHeaders(apiKey) },
        body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error?.message || `${provider} gagal (HTTP ${response.status}).`);
      return data;
    } finally {
      clearTimeout(timeout);
    }
  }

  async function callGemini() {
    const data = await postJson(
      "Gemini",
      `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent`,
      geminiKey,
      {
        systemInstruction: { parts: [{ text: "Anda adalah transkriptor OCR. Salin apa yang benar-benar terlihat. Jangan menebak atau mengubah isi." }] },
        contents: [{ role: "user", parts: [{ text: prompt }, { inlineData: { mimeType, data: base64Data } }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 1500 },
      },
      (key) => ({ "x-goog-api-key": key }),
    );
    const text = (data.candidates?.[0]?.content?.parts || []).map((part) => part?.text || "").join("").trim();
    if (!text) throw new Error("Gemini tidak mengembalikan transkripsi.");
    return { text, model: data.modelVersion || geminiModel, provider: "Gemini" };
  }

  async function callGroq() {
    const data = await postJson(
      "Groq",
      "https://api.groq.com/openai/v1/chat/completions",
      groqKey,
      {
        model: groqModel,
        temperature: 0,
        max_tokens: 1500,
        messages: [
          { role: "system", content: "Anda adalah transkriptor OCR tulisan tangan Arab dan Indonesia. Salin yang terlihat saja; jangan menjawab, menerjemahkan, menebak, atau memperbaiki isi." },
          { role: "user", content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: imageData } }] },
        ],
      },
      (key) => ({ Authorization: `Bearer ${key}` }),
    );
    const content = data.choices?.[0]?.message?.content;
    const text = (typeof content === "string" ? content : Array.isArray(content) ? content.map((part) => part?.text || "").join("") : "").trim();
    if (!text) throw new Error("Groq tidak mengembalikan transkripsi.");
    return { text, model: data.model || groqModel, provider: "Groq" };
  }

  async function callOpenAI() {
    const data = await postJson(
      "OpenAI",
      "https://api.openai.com/v1/chat/completions",
      openaiKey,
      {
        model: openaiModel,
        temperature: 0,
        max_tokens: 1500,
        messages: [
          { role: "system", content: "Anda adalah transkriptor OCR. Salin teks yang benar-benar terlihat, termasuk tulisan Arab. Jangan menebak, menerjemahkan, menjawab, atau memperbaiki isi. Jika tidak terbaca, tulis [غير واضح]. Keluarkan hanya transkripsi." },
          { role: "user", content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: imageData, detail: "high" } }] },
        ],
      },
      (key) => ({ Authorization: `Bearer ${key}` }),
    );
    const content = data.choices?.[0]?.message?.content;
    const text = (typeof content === "string" ? content : Array.isArray(content) ? content.map((part) => part?.text || "").join("") : "").trim();
    if (!text) throw new Error("OpenAI tidak mengembalikan transkripsi.");
    return { text, model: data.model || openaiModel, provider: "OpenAI" };
  }

  const providers = [callGemini, callGroq, callOpenAI];
  for (let i = 0; i < providers.length; i++) {
    try {
      const result = await providers[i]();
      return res.status(200).json({ ...result, fallback: i > 0 });
    } catch (error) {
      errors.push(error.message || "Layanan gagal.");
    }
  }

  return res.status(502).json({ error: `Semua layanan OCR gagal. ${errors.join(" | ")}` });
}
