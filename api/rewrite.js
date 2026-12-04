export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Metode tidak didukung." });
  }

  const { text, instruction = "" } = req.body || {};
  if (typeof text !== "string" || !text.trim()) {
    return res.status(400).json({ error: "Teks sumber masih kosong." });
  }

  const prompt = `Instruksi: ${instruction || "Rapikan naskah tanpa mengubah isi."}\n\nNASKAH SUMBER:\n${text}`;
  const systemPrompt = "Anda adalah penyalin dan perapih naskah ujian. Pertahankan semua teks Arab persis seperti sumber, jangan mengubah, menerjemahkan, menambah, menjawab, atau menebak. Jika ada bagian meragukan, beri [PERIKSA DARI FOTO]. Hanya rapikan jarak, paragraf, dan format. Keluarkan hanya hasil.";
  const errors = [];

  async function callChatCompletions({ provider, endpoint, apiKey, model, headers = {}, body }) {
    if (!apiKey) throw new Error(`${provider}: API key belum diatur di Environment Variables Vercel.`);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45_000);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        signal: controller.signal,
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error?.message || `${provider} gagal (HTTP ${response.status}).`);
      const result = data.choices?.[0]?.message?.content;
      if (typeof result !== "string" || !result.trim()) throw new Error(`${provider} tidak mengembalikan teks.`);
      return { result: result.trim(), model: data.model || model, provider };
    } finally {
      clearTimeout(timeout);
    }
  }

  const providers = [
    {
      provider: "Groq",
      apiKey: process.env.GROQ_API_KEY,
      model: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
    },
    {
      provider: "OpenAI",
      apiKey: process.env.OPENAI_API_KEY,
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      endpoint: "https://api.openai.com/v1/chat/completions",
    },
  ];

  for (const provider of providers) {
    try {
      const result = await callChatCompletions({
        ...provider,
        body: {
          model: provider.model,
          temperature: 0.1,
          max_tokens: 6000,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: prompt },
          ],
        },
      });
      return res.status(200).json({ ...result, fallback: provider.provider !== "Groq" });
    } catch (error) {
      errors.push(`${provider.provider}: ${error.message || "Gagal."}`);
    }
  }

  return res.status(502).json({ error: `Semua layanan perapian gagal. ${errors.join(" | ")}` });
}
