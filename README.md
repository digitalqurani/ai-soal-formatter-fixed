# AI Soal Formatter — OCR Arab + Vercel

## Perbaikan pada paket ini
- Foto tulisan tangan diproses lewat OCR Vision (Groq Qwen vision), bukan Tesseract lokal sebagai hasil utama.
- OCR diminta menyalin aksara Arab apa adanya, tidak transliterasi/terjemahkan/menjawab; bagian tidak jelas ditandai.
- Foto dikompresi di browser sebelum dikirim ke API.
- PDF scan tanpa lapisan teks yang memadai diproses per halaman lewat OCR Vision.
- Kop pratinjau dan cetak memakai logo KMI dan PKPPS yang sudah disertakan.
- Setiap baris Arab diatur RTL dengan font Arab yang sesuai.
- API key hanya dibaca dari Environment Variables, tidak disimpan di frontend.

## Deploy ke Vercel
1. Unggah isi folder ini ke repository GitHub (jangan ikutkan `.env` atau `node_modules`).
2. Import repository di Vercel; Framework preset Vite, Build Command `npm run build`, Output Directory `dist`.
3. Vercel Project Settings → Environment Variables, tambahkan `GROQ_API_KEY` dan isi dengan API key baru.
4. Tambahkan `GROQ_MODEL` = `openai/gpt-oss-20b` dan `GROQ_VISION_MODEL` = `qwen/qwen3.8-27b`.
5. Redeploy. API routes tersedia di `/api/rewrite` dan `/api/ocr-vision`.

## Jalankan lokal
1. `npm install`
2. Salin `.env.example` menjadi `.env`, isi `GROQ_API_KEY`
3. `npm run dev`

## Catatan mutu
Tulisan tangan Arab yang buram, miring, tertutup, atau beresolusi rendah tetap dapat salah dibaca. Hasil OCR adalah transkripsi awal, bukan teks terverifikasi. Guru wajib membandingkan dengan foto dan mengedit bagian yang salah sebelum mencetak.
