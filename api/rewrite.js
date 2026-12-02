export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Metode tidak didukung." });
  try {
    const { text, instruction = "" } = req.body || {};
    if (!text || !String(text).trim()) return res.status(400).json({ error: "Teks sumber masih kosong." });
    if (!process.env.GROQ_API_KEY) return res.status(503).json({ error: "GROQ_API_KEY belum diatur di Environment Variables Vercel." });
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
        temperature: 0.1,
        messages: [
          { role: "system", content: "Anda adalah penyalin dan perapih dokumen soal ujian. Tulis ulang teks sumber dengan rapi dan setia pada sumber. Jangan membuat soal baru, menjawab soal, mengubah makna, menambah informasi, atau mengarang bagian yang tidak terbaca. Pertahankan bahasa, teks Arab, nomor, pilihan jawaban, dan urutan. Jika ada bagian ambigu, tandai [PERIKSA BAGIAN INI]. Keluarkan hanya hasil teks." },
          { role: "user", content: `Instruksi tambahan: ${instruction || "Rapikan ejaan dan tata letak tanpa mengubah isi."}\n\nTEKS SUMBER:\n${text}` }
        ]
      })
    });
    const data = await response.json();
    if (!response.ok) return res.status(response.status).json({ error: data?.error?.message || "Permintaan AI gagal." });
    return res.status(200).json({ result: data.choices?.[0]?.message?.content || "" });
  } catch (error) {
    return res.status(500).json({ error: "Terjadi kesalahan saat memproses permintaan." });
  }
}
