import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import mammoth from "mammoth";
import "./style.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

// Compress images before sending them to the serverless OCR endpoint.
// Keep enough resolution for handwritten Arabic; do not aggressively threshold the ink.
async function imageToDataUrl(source) {
  const bitmap = await createImageBitmap(source);
  let longest = Math.max(bitmap.width, bitmap.height);
  let scale = Math.min(1, 1900 / longest);
  let canvas = document.createElement("canvas");
  let ctx = canvas.getContext("2d", { willReadFrequently: true });
  const render = () => {
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  };
  render();
  let dataUrl = canvas.toDataURL("image/jpeg", 0.84);
  if (dataUrl.length > 3_500_000) {
    scale = Math.min(scale, 1500 / longest);
    render();
    dataUrl = canvas.toDataURL("image/jpeg", 0.76);
  }
  bitmap.close?.();
  canvas.width = 0;
  canvas.height = 0;
  if (dataUrl.length > 4_000_000) throw new Error("Foto masih terlalu besar untuk OCR. Potong/crop halaman lalu unggah kembali.");
  return dataUrl;
}

async function requestVisionOcr(imageData, pageNumber = 1, totalPages = 1) {
  const response = await fetch("/api/ocr-vision", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ imageData, pageNumber, totalPages })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `OCR Vision gagal (HTTP ${response.status}).`);
  if (!data.text?.trim()) throw new Error("OCR Vision tidak menghasilkan teks. Coba foto lebih terang dan tegak.");
  return data.text.trim();
}

function App() {
  const [source, setSource] = useState("");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [school, setSchool] = useState("PKPPS HIDAYATULLAH KARIMUN");
  const [subject, setSubject] = useState("");
  const [className, setClassName] = useState("");
  const [exam, setExam] = useState("Ujian");
  const [year, setYear] = useState("2026/2027");
  const [duration, setDuration] = useState("90 menit");

  async function readFile(file) {
    if (!file) return;
    setBusy(true);
    setStatus(`Membaca ${file.name}...`);
    try {
      let text = "";
      const ext = file.name.split(".").pop().toLowerCase();
      if (["txt", "md", "csv"].includes(ext)) text = await file.text();
      else if (ext === "docx") {
        const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
        text = result.value;
      } else if (ext === "pdf") {
        const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const content = await page.getTextContent();
          text += content.items.map(item => item.str).join(" ") + "\n\n";
        }
        if (text.trim().length < 30) {
          setStatus("PDF tampaknya berupa scan. Menjalankan OCR Vision per halaman...");
          let scannedText = "";
          for (let i = 1; i <= pdf.numPages; i++) {
            setStatus(`OCR Vision PDF: halaman ${i}/${pdf.numPages}...`);
            const page = await pdf.getPage(i);
            const viewport = page.getViewport({ scale: 2 });
            const canvas = document.createElement("canvas");
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            await page.render({ canvasContext: ctx, viewport }).promise;
            const imageData = await imageToDataUrl(canvas);
            scannedText += `\n[HALAMAN ${i}]\n${await requestVisionOcr(imageData, i, pdf.numPages)}\n`;
            canvas.width = 0;
            canvas.height = 0;
          }
          text = scannedText.trim();
        }
      } else if (file.type.startsWith("image/")) {
        setStatus("Mengirim foto ke OCR Vision untuk menyalin tulisan tangan Arab. Mohon tunggu...");
        const imageData = await imageToDataUrl(file);
        text = await requestVisionOcr(imageData, 1, 1);
        setStatus("OCR Vision selesai. Periksa hasil transkripsi Arab di editor sumber sebelum dirapikan atau dicetak.");
      } else {
        throw new Error("Format belum didukung. Gunakan PDF, DOCX, TXT, JPG, atau PNG.");
      }
      setSource(text);
      setDraft(text);
      setStatus(`Selesai membaca ${file.name}. Periksa hasilnya sebelum diproses.`);
    } catch (e) {
      setStatus(e.message || "Gagal membaca file.");
    } finally { setBusy(false); }
  }

  async function rewrite() {
    if (!source.trim()) return setStatus("Masukkan teks atau unggah dokumen terlebih dahulu.");
    setBusy(true); setStatus("AI sedang merapikan teks...");
    try {
      const response = await fetch("/api/rewrite", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: source, instruction: "Tulis ulang secara akurat dan rapikan menjadi teks soal ujian. Jangan membuat atau mengubah isi soal." })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Pemrosesan gagal.");
      setDraft(data.result);
      setStatus("Selesai. Periksa dan edit teks sebelum mencetak.");
    } catch (e) { setStatus(e.message); }
    finally { setBusy(false); }
  }

  function printPage() { window.print(); }

  return <main className="app">
    <header className="top">
      <div className="brand">AI <span>Soal Formatter</span></div>
      <p>Membaca, menulis ulang, mengedit, dan menyiapkan soal untuk dicetak.</p>
    </header>

    <section className="panel no-print">
      <h2>1. Masukkan dokumen</h2>
      <label className="upload">
        <input type="file" accept=".pdf,.docx,.txt,.md,.csv,image/*" onChange={e => readFile(e.target.files?.[0])}/>
        <strong>＋ Unggah PDF, foto, Word, atau teks</strong>
        <small>Ukuran maksimum 12 MB per file. Bisa juga tempel teks langsung di kotak sumber.</small>
      </label>
      <label className="field-label" htmlFor="source">Teks sumber</label>
      <textarea id="source" value={source} onChange={e => setSource(e.target.value)} placeholder="Tempel teks soal di sini atau unggah dokumen..." />
      <div className="actions">
        <button className="primary" disabled={busy || !source.trim()} onClick={rewrite}>{busy ? "Memproses..." : "Baca & Tulis Ulang dengan AI"}</button>
        <button className="light" onClick={() => {setSource(""); setDraft(""); setStatus("");}}>Kosongkan</button>
      </div>
      {status && <p className="status" role="status">{status}</p>}
    </section>

    <section className="panel no-print">
      <h2>2. Periksa dan edit hasil</h2>
      <p className="hint">Perbaiki hasil pembacaan sebelum menyusun lembar ujian. Isi soal tidak akan dibuat ulang.</p>
      <textarea className="editor" value={draft} onChange={e => setDraft(e.target.value)} placeholder="Hasil AI akan tampil di sini. Anda dapat mengeditnya." />
    </section>

    <section className="panel no-print">
      <h2>3. Identitas lembar ujian</h2>
      <div className="form-grid">
        <label>Nama sekolah<input value={school} onChange={e => setSchool(e.target.value)} /></label>
        <label>Mata pelajaran<input value={subject} onChange={e => setSubject(e.target.value)} placeholder="Contoh: Nahwu" /></label>
        <label>Kelas / Program<input value={className} onChange={e => setClassName(e.target.value)} placeholder="Contoh: VII Wustho" /></label>
        <label>Jenis ujian<input value={exam} onChange={e => setExam(e.target.value)} /></label>
        <label>Tahun ajaran<input value={year} onChange={e => setYear(e.target.value)} /></label>
        <label>Waktu<input value={duration} onChange={e => setDuration(e.target.value)} /></label>
      </div>
      <div className="actions"><button className="primary" onClick={printPage} disabled={!draft.trim()}>Pratinjau & Cetak / Simpan PDF</button></div>
    </section>

    <article className="paper">
      <div className="exam-head">
        <div className="exam-heading">
          <img className="exam-logo" src="/logo-kmi.webp" alt="Logo KMI" />
          <div className="exam-title">
            <h1>{school || "NAMA SEKOLAH"}</h1>
            <h2>{exam || "UJIAN"}</h2>
          </div>
          <img className="exam-logo" src="/logo-pkpps-hidayatullah.webp" alt="Logo PKPPS Hidayatullah Karimun" />
        </div>
        <div className="exam-meta">
          <span>Mata Pelajaran: {subject || "........................"}</span>
          <span>Kelas: {className || "........................"}</span>
          <span>Tahun Ajaran: {year || "........................"}</span>
          <span>Waktu: {duration || "........................"}</span>
        </div>
      </div>
      <div className="student-line">Nama: ..............................................................  No. Peserta: ........................</div>
      <div className="exam-content">{(draft || "Hasil soal yang telah diperiksa akan tampil di sini.").split("\n").map((line, index) => {
        const hasArabic = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(line);
        return <p key={index} dir={hasArabic ? "rtl" : "auto"} className={hasArabic ? "arabic-line" : "text-line"}>{line || "\u00A0"}</p>;
      })}</div>
    </article>
    <footer className="no-print">AI Soal Formatter • Periksa kembali hasil OCR, terutama tulisan Arab dan simbol.</footer>
  </main>;
}

createRoot(document.getElementById("root")).render(<App />);