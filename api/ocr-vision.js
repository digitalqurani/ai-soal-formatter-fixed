export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Metode tidak didukung." });
  }

  const { imageData, pageNumber = 1, totalPages = 1 } = req.body || {};

  if (typeof imageData !== "string" || !imageData.startsWith("data:image/")) {
    return res.status(400).json({ error: "Data gambar tidak valid." });
  }

  // Frontend membatasi gambar hingga kurang dari 4 MB.
  if (imageData.length > 4_000_000) {
    return res.status(413).json({
      error: "Gambar terlalu besar. Crop atau kompres foto lalu coba lagi."
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return res.status(503).json({
      error: "GEMINI_API_KEY belum diatur pada Environment Variables Vercel."
    });
  }

  const model = process.env.GEMINI_VISION_MODEL || "gemini-3.8-flash";

  const match = imageData.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);

  if (!match) {
    return res.status(400).json({
      error: "Format gambar harus berupa data URL base64."
    });
  }

  const mimeType = match[1];
  const base64Data = match[2];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 55_000);

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: "Anda adalah transkriptor OCR tulisan tangan Arab dan Indonesia. Tugas Anda menyalin yang benar-benar terlihat, bukan menjawab, menerjemahkan, mengoreksi, atau menyusun ulang isi."
              }
            ]
          },
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `Salin semua tulisan yang terlihat pada halaman ${pageNumber} dari ${totalPages}. Ini adalah naskah ujian dengan tulisan tangan Arab.

ATURAN WAJIB:
1. Transkripsikan teks Arab dengan aksara Arab, bukan transliterasi Latin.
2. Pertahankan kata, nomor soal, tanda baca, harakat yang terlihat, dan urutan soal.
3. Jangan menebak atau memperbaiki ejaan/kaidah. Untuk kata yang benar-benar tidak terbaca, tulis [غير واضح].
4. Jangan menerjemahkan atau menjawab soal.
5. Jangan tambahkan judul, pengantar, atau komentar yang tidak tampak di foto.
6. Tulis setiap soal pada baris terpisah.
7. Keluarkan hanya transkripsi.`
                },
                {
                  inlineData: {
                    mimeType,
                    data: base64Data
                  }
                }
              ]
            }
          ],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 1500
          }
        })
      }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error?.message || `Gemini OCR error HTTP ${response.status}`
      });
    }

    const parts = data.candidates?.[0]?.content?.parts || [];
    const text = parts
      .map((part) => part?.text || "")
      .join("")
      .trim();

    if (!text) {
      return res.status(502).json({
        error: "Gemini tidak mengembalikan transkripsi."
      });
    }

    return res.status(200).json({
      text,
      model: data.modelVersion || model
    });
  } catch (error) {
    return res.status(502).json({
      error:
        error.name === "AbortError"
          ? "Gemini OCR melewati batas waktu. Coba foto yang lebih kecil."
          : error.message || "Gemini OCR gagal."
    });
  } finally {
    clearTimeout(timeout);
  }
}