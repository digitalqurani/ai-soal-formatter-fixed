export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Metode tidak didukung." });
  const { imageData, pageNumber = 1, totalPages = 1 } = req.body || {};
  if (typeof imageData !== "string" || !imageData.startsWith("data:image/")) {
    return res.status(400).json({ error: "Data gambar tidak valid." });
  }
  // Vercel function request bodies are limited; frontend compresses to <4 MB.
  if (imageData.length > 4_000_000) return res.status(413).json({ error: "Gambar terlalu besar. Crop atau kompres foto lalu coba lagi." });
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "GROQ_API_KEY belum diatur pada Environment Variables Vercel." });
  const model = process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 55_000);
  try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST", signal: controller.signal,
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model, temperature: 0, max_tokens: 5000,
        messages: [
          { role: "system", content: "Anda adalah transkriptor OCR tulisan tangan Arab dan Indonesia. Tugas Anda menyalin yang benar-benar terlihat, bukan menjawab, menerjemahkan, mengoreksi, atau menyusun ulang isi." },
          { role: "user", content: [
            { type: "text", text: `Salin semua tulisan yang terlihat pada halaman ${pageNumber} dari ${totalPages}. Ini adalah naskah ujian dengan tulisan tangan Arab. ATURAN WAJIB: (1) Transkripsikan teks Arab dengan aksara Arab, bukan transliterasi Latin. (2) Pertahankan kata, nomor soal, tanda baca, harakat yang terlihat, dan urutan soal. (3) Jangan menebak atau memperbaiki ejaan/kaidah; untuk kata yang benar-benar tidak terbaca tulis [غير واضح]. (4) Jangan menerjemahkan atau menjawab soal. (5) Jangan tambahkan judul/pengantar/komentar yang tidak tampak di foto. (6) Tulis setiap soal pada baris terpisah. Keluarkan hanya transkripsi.` },
            { type: "image_url", image_url: { url: imageData } }
          ] }
        ]
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return res.status(response.status).json({ error: data?.error?.message || `Groq OCR error HTTP ${response.status}` });
    const content = data.choices?.[0]?.message?.content;
    const text = (typeof content === "string" ? content : Array.isArray(content) ? content.map(p => p?.text || "").join("") : "").trim();
    if (!text) return res.status(502).json({ error: "OCR Vision tidak mengembalikan transkripsi." });
    return res.status(200).json({ text, model: data.model || model });
  } catch (error) {
    return res.status(502).json({ error: error.name === "AbortError" ? "OCR Vision melewati batas waktu. Coba foto yang lebih kecil." : (error.message || "OCR Vision gagal.") });
  } finally { clearTimeout(timeout); }
}
