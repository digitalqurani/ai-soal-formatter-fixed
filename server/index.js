import express from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import dotenv from "dotenv";

dotenv.config();
const app = express();
const upload = multer({ dest: "uploads/", limits: { fileSize: 12 * 1024 * 1024 } });
app.use(express.json({ limit: "15mb" }));

app.post("/api/rewrite", async (req, res) => {
  try {
    const { text, instruction = "" } = req.body || {};
    if (!text?.trim()) return res.status(400).json({ error: "Teks sumber masih kosong." });
    if (!process.env.GROQ_API_KEY) {
      return res.status(503).json({ error: "API key belum diatur. Salin .env.example menjadi .env lalu isi GROQ_API_KEY." });
    }
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.GROQ_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
        temperature: 0.1,
        messages: [
          {
            role: "system",
            content: "Anda adalah penyalin dan perapih dokumen soal ujian. Tulis ulang teks sumber dengan rapi dan setia pada sumber. Jangan membuat soal baru, menjawab soal, mengubah makna, menambah informasi, atau mengarang bagian yang tidak terbaca. Pertahankan bahasa, teks Arab, nomor, pilihan jawaban, dan urutan. Jika ada bagian ambigu, tandai [PERIKSA BAGIAN INI]. Keluarkan hanya hasil teks."
          },
          { role: "user", content: `Instruksi tambahan: ${instruction || "Rapikan ejaan dan tata letak tanpa mengubah isi."}\n\nTEKS SUMBER:\n${text}` }
        ]
      })
    });
    const data = await response.json();
    if (!response.ok) return res.status(response.status).json({ error: data?.error?.message || "Permintaan AI gagal." });
    res.json({ result: data.choices?.[0]?.message?.content || "" });
  } catch (e) {
    res.status(500).json({ error: e.message || "Kesalahan server." });
  }
});

const dist = path.resolve("dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get("*", (_, res) => res.sendFile(path.join(dist, "index.html")));
}
const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`AI Soal Formatter server aktif di port ${port}`));