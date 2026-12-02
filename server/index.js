import express from "express";
import dotenv from "dotenv";
dotenv.config();
const app = express();
app.use(express.json({ limit: "5mb" }));
app.get("/api/health", (_, res) => res.json({ ok: true, service: "AI Soal Formatter" }));

async function groqChat(body, envModel) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error("GROQ_API_KEY belum diatur di .env.");
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, model: envModel })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error?.message || `Groq HTTP ${response.status}`);
  return data;
}

app.post("/api/ocr-vision", async (req, res) => {
  const { imageData } = req.body || {};
  if (typeof imageData !== "string" || !imageData.startsWith("data:image/")) return res.status(400).json({ error: "Data gambar tidak valid." });
  if (imageData.length > 4_000_000) return res.status(413).json({ error: "Gambar terlalu besar." });
  try {
    const model = process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b";
    const data = await groqChat({ temperature: 0, max_tokens: 5000, messages: [
      { role: "system", content: "Anda adalah transkriptor OCR tulisan tangan Arab dan Indonesia. Salin yang terlihat, jangan menjawab, menerjemahkan, mengoreksi, atau mengarang." },
      { role: "user", content: [
        { type: "text", text: "Transkripsikan semua tulisan tangan Arab/Indonesia dari gambar. Pertahankan aksara Arab, nomor, tanda baca dan urutan. Jangan transliterasi atau menerjemahkan. Jangan menebak; tulis [غير واضح] jika tidak terbaca. Setiap soal pada baris terpisah. Keluarkan hanya transkripsi." },
        { type: "image_url", image_url: { url: imageData } }
      ] }
    ] }, model);
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim()) return res.status(502).json({ error: "OCR Vision tidak mengembalikan teks." });
    return res.json({ text: text.trim(), model: data.model || model });
  } catch (error) { return res.status(502).json({ error: error.message || "OCR Vision gagal." }); }
});

app.post("/api/rewrite", async (req, res) => {
  const { text, instruction = "" } = req.body || {};
  if (typeof text !== "string" || !text.trim()) return res.status(400).json({ error: "Teks sumber masih kosong." });
  try {
    const model = process.env.GROQ_MODEL || "openai/gpt-oss-20b";
    const data = await groqChat({ temperature: 0.1, max_tokens: 6000, messages: [
      { role: "system", content: "Anda penyalin dan perapih naskah ujian. Pertahankan teks Arab persis seperti sumber; jangan mengubah, menerjemahkan, menambah, menjawab, atau menebak. Tandai bagian meragukan dengan [PERIKSA DARI FOTO]." },
      { role: "user", content: `Instruksi: ${instruction}\n\nNASKAH SUMBER:\n${text}` }
    ] }, model);
    return res.json({ result: data.choices?.[0]?.message?.content || "", model: data.model || model });
  } catch (error) { return res.status(502).json({ error: error.message || "Kesalahan layanan AI." }); }
});

const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`AI Soal Formatter server aktif di port ${port}`));
