export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Metode tidak didukung." });
  }

  const { imageData, pageNumber = 1, totalPages = 1 } = req.body || {};

  if (typeof imageData !== "string" || !imageData.startsWith("data:image/")) {
    return res.status(400).json({ error: "Data gambar tidak valid." });
  }

  if (imageData.length > 4_000_000) {
    return res.status(413).json({
      error: "Gambar terlalu besar. Crop atau kompres foto lalu coba lagi."
    });
  }

  const match = imageData.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);

  if (!match) {
    return res.status(400).json({
      error: "Format gambar harus berupa data URL base64."
    });
  }

  const mimeType = match[1];
  const base64Data = match[2];

  const prompt = `Salin semua tulisan yang terlihat pada halaman ${pageNumber} dari ${totalPages}. Ini adalah naskah ujian dengan tulisan tangan Arab.

ATURAN:
1. Salin teks Arab dengan aksara Arab, bukan transliterasi Latin.
2. Pertahankan kata, nomor soal, tanda baca, harakat yang terlihat, dan urutan soal.
3. Jangan menebak, memperbaiki ejaan, menerjemahkan, atau menjawab soal.
4. Jika kata benar-benar tidak terbaca, tulis [غير واضح].
5. Jangan tambahkan judul, pengantar, atau komentar yang tidak tampak di foto.
6. Tulis setiap soal pada baris terpisah.
7. Keluarkan hanya transkripsi.`;

  const apiKeyGemini = process.env.GEMINI_API_KEY;
  const apiKeyGroq = process.env.GROQ_API_KEY;

  const geminiModel =
    process.env.GEMINI_VISION_MODEL || "gemini-3.8-flash";

  const groqModel =
    process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b";

  async function callGemini() {
    if (!apiKeyGemini) {
      throw new Error("GEMINI_API_KEY belum diatur di Vercel.");
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 22_000);

    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent`,
        {
          method: "POST",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKeyGemini
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [
                {
                  text: "Anda adalah transkriptor OCR. Salin apa yang benar-benar terlihat. Jangan menebak atau mengubah isi."
                }
              ]
            },
            contents: [
              {
                role: "user",
                parts: [
                  { text: prompt },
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
        const error = new Error(
          data?.error?.message || `Gemini error HTTP ${response.status}`
        );
        error.status = response.status;
        throw error;
      }

      const text = (data.candidates?.[0]?.content?.parts || [])
        .map((part) => part?.text || "")
        .join("")
        .trim();

      if (!text) {
        const error = new Error("Gemini tidak mengembalikan transkripsi.");
        error.status = 502;
        throw error;
      }

      return { text, model: data.modelVersion || geminiModel, provider: "Gemini" };
    } finally {
      clearTimeout(timeout);
    }
  }

  async function callGroq() {
    if (!apiKeyGroq) {
      throw new Error("GROQ_API_KEY belum diatur di Vercel.");
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 22_000);

    try {
      const response = await fetch(
        "https://api.groq.com/openai/v1/chat/completions",
        {
          method: "POST",
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${apiKeyGroq}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: groqModel,
            temperature: 0,
            max_tokens: 1200,
            messages: [
              {
                role: "system",
                content:
                  "Anda adalah transkriptor OCR tulisan tangan Arab dan Indonesia. Salin yang terlihat saja; jangan menjawab, menerjemahkan, menebak, atau memperbaiki isi."
              },
              {
                role: "user",
                content: [
                  { type: "text", text: prompt },
                  {
                    type: "image_url",
                    image_url: { url: imageData }
                  }
                ]
              }
            ]
          })
        }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          data?.error?.message || `Groq error HTTP ${response.status}`
        );
      }

      const content = data.choices?.[0]?.message?.content;
      const text = (
        typeof content === "string"
          ? content
          : Array.isArray(content)
            ? content.map((part) => part?.text || "").join("")
            : ""
      ).trim();

      if (!text) {
        throw new Error("Groq tidak mengembalikan transkripsi.");
      }

      return { text, model: data.model || groqModel, provider: "Groq" };
    } finally {
      clearTimeout(timeout);
    }
  }

  try {
    try {
      const result = await callGemini();
      return res.status(200).json(result);
    } catch (geminiError) {
      const status = geminiError.status;

      // Beralih ke Groq untuk gangguan sementara, kuota/rate limit,
      // atau kegagalan koneksi Gemini. Error autentikasi/permintaan
      // yang salah tidak otomatis dialihkan.
      const shouldFallback =
        !status ||
        status === 429 ||
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504;

      if (!shouldFallback) {
        return res.status(status).json({ error: geminiError.message });
      }

      if (!apiKeyGroq) {
        return res.status(503).json({
          error:
            "Gemini sedang tidak tersedia dan GROQ_API_KEY belum diatur sebagai cadangan."
        });
      }

      try {
        const result = await callGroq();
        return res.status(200).json({
          ...result,
          fallback: true
        });
      } catch (groqError) {
        return res.status(502).json({
          error:
            "Gemini dan Groq sama-sama gagal. Gemini: " +
            geminiError.message +
            " | Groq: " +
            groqError.message
        });
      }
    }
  } catch (error) {
    return res.status(502).json({
      error: error.message || "OCR gagal."
    });
  }
}