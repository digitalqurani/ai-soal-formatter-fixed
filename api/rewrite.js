export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Metode tidak didukung." });
  const { text, instruction = "" } = req.body || {};
  if (typeof text !== "string" || !text.trim()) return res.status(400).json({ error: "Teks sumber masih kosong." });
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "GROQ_API_KEY belum diatur pada Environment Variables Vercel." });
  try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.GROQ_MODEL || "openai/gpt-oss-20b", temperature: 0.1, max_tokens: 6000,
        messages: [
          { role: "system", content: "Anda penyalin dan perapih naskah ujian. Pertahankan semua teks Arab persis seperti sumber, jangan mengubah, menerjemahkan, menambah, menjawab, atau menebak. Jika ada bagian meragukan, beri [PERIKSA DARI FOTO]. Hanya rapikan jarak, paragraf, dan format. Keluarkan hanya hasil." },
          { role: "user", content: `Instruksi: ${instruction || "Rapikan naskah tanpa mengubah isi."}\n\nNASKAH SUMBER:\n${text}` }
        ]
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return res.status(response.status).json({ error: data?.error?.message || "Permintaan AI gagal." });
    const result = data.choices?.[0]?.message?.content;
    if (typeof result !== "string" || !result.trim()) return res.status(502).json({ error: "AI tidak mengembalikan teks." });
    return res.status(200).json({ result, model: data.model || process.env.GROQ_MODEL || "openai/gpt-oss-20b" });
  } catch (error) { return res.status(502).json({ error: error.message || "Kesalahan layanan AI." }); }
}
