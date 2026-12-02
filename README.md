# AI Soal Formatter — Vercel deployment

## Deploy
1. Unggah seluruh isi folder ini ke repository GitHub baru.
2. Impor repository tersebut di Vercel.
3. Framework preset: Vite; build command `npm run build`; output directory `dist`.
4. Tambahkan Environment Variables di Vercel:
   - `GROQ_API_KEY`: API key Groq baru milik pengelola
   - `GROQ_MODEL`: `openai/gpt-oss-20b` (opsional)
5. Deploy dan buka domain `.vercel.app` yang diberikan.

## Keamanan
- ZIP ini tidak menyertakan file `.env` atau API key.
- Jangan commit `.env` ke GitHub. API key hanya disimpan di Environment Variables Vercel.
- Karena key sebelumnya pernah dibagikan, cabut/revoke key tersebut dan buat key baru sebelum deployment.

## Catatan
- Logo KMI dan PKPPS Hidayatullah Karimun telah dipasang otomatis pada kop soal.
- PDF berlapis teks, DOCX, TXT, dan gambar didukung; PDF hasil scan belum OCR otomatis pada versi ini.
- Periksa ulang hasil OCR, terutama tulisan Arab, sebelum dicetak.
- Teks yang dikirim ke AI diproses oleh penyedia AI eksternal.
