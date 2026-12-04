import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyle } from "@tiptap/extension-text-style";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import mammoth from "mammoth";
import "./style.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

function escapeHtml(value = "") {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function textToHtml(value = "") {
  return value
    .split(/\r?\n/)
    .map((line) => `<p>${line ? escapeHtml(line) : "<br>"}</p>`)
    .join("");
}

// Compress images before sending them to the serverless OCR endpoint.
async function imageToDataUrl(source) {
  const bitmap = await createImageBitmap(source);
  let longest = Math.max(bitmap.width, bitmap.height);
  let scale = Math.min(1, 1900 / longest);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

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
  if (dataUrl.length > 4_000_000) {
    throw new Error("Foto masih terlalu besar untuk OCR. Potong/crop halaman lalu unggah kembali.");
  }
  return dataUrl;
}

async function requestVisionOcr(imageData, pageNumber = 1, totalPages = 1) {
  const response = await fetch("/api/ocr-vision", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ imageData, pageNumber, totalPages }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `OCR Vision gagal (HTTP ${response.status}).`);
  if (!data.text?.trim()) throw new Error("OCR Vision tidak menghasilkan teks. Coba foto lebih terang dan tegak.");
  return data.text.trim();
}

const CustomTextStyle = TextStyle.extend({
  addAttributes() {
    return {
      fontFamily: {
        default: null,
        parseHTML: (element) => element.style.fontFamily || null,
        renderHTML: (attributes) =>
          attributes.fontFamily ? { style: `font-family: ${attributes.fontFamily}` } : {},
      },
      fontSize: {
        default: null,
        parseHTML: (element) => element.style.fontSize || null,
        renderHTML: (attributes) =>
          attributes.fontSize ? { style: `font-size: ${attributes.fontSize}` } : {},
      },
    };
  },
});

const editorExtensions = [
  StarterKit,
  CustomTextStyle,
  TextAlign.configure({ types: ["heading", "paragraph"] }),
];

function RichEditor({ label, value, onChange, placeholder, editorRef }) {
  const [fontFamily, setFontFamily] = useState("Amiri");
  const [fontSize, setFontSize] = useState("16pt");
  const editor = useEditor({
    extensions: editorExtensions,
    content: textToHtml(value || ""),
    editorProps: {
      attributes: {
        class: "rich-editor-content",
        dir: "auto",
        "aria-label": label,
      },
    },
    onUpdate: ({ editor: currentEditor }) => {
      onChange(currentEditor.getHTML());
    },
  });

  React.useEffect(() => {
    if (editorRef) editorRef.current = editor;
  }, [editor, editorRef]);

  React.useEffect(() => {
    if (editor && value !== editor.getHTML()) {
      // Only synchronize externally changed content (OCR/AI/clear), not normal typing.
      const currentText = editor.getText();
      const incomingText = value.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
      if (currentText.trim() !== incomingText) editor.commands.setContent(value || "");
    }
  }, [editor, value]);

  if (!editor) return <div className="rich-editor-loading">Memuat editor...</div>;

  const controls = [
    { label: "B", title: "Tebal", run: () => editor.chain().focus().toggleBold().run(), active: editor.isActive("bold") },
    { label: "I", title: "Miring", run: () => editor.chain().focus().toggleItalic().run(), active: editor.isActive("italic") },
    { label: "U", title: "Garis bawah", run: () => editor.chain().focus().toggleUnderline().run(), active: editor.isActive("underline") },
    { label: "• Daftar", title: "Daftar berpoin", run: () => editor.chain().focus().toggleBulletList().run(), active: editor.isActive("bulletList") },
    { label: "1. Daftar", title: "Daftar bernomor", run: () => editor.chain().focus().toggleOrderedList().run(), active: editor.isActive("orderedList") },
    { label: "Rata kiri", title: "Rata kiri", run: () => editor.chain().focus().setTextAlign("left").run(), active: editor.isActive({ textAlign: "left" }) },
    { label: "Tengah", title: "Rata tengah", run: () => editor.chain().focus().setTextAlign("center").run(), active: editor.isActive({ textAlign: "center" }) },
    { label: "Rata kanan / Arab", title: "Rata kanan untuk teks Arab", run: () => editor.chain().focus().setTextAlign("right").run(), active: editor.isActive({ textAlign: "right" }) },
  ];

  return (
    <div className="rich-editor">
      <div className="rich-editor-toolbar" role="toolbar" aria-label={`Format ${label}`}>
        <label className="format-select-label">
          Jenis huruf
          <select
            className="format-select"
            value={fontFamily}
            onChange={(event) => {
              const nextFont = event.target.value;
              setFontFamily(nextFont);
              editor.chain().focus().setMark("textStyle", { fontFamily: nextFont }).run();
            }}
            aria-label="Pilih jenis huruf"
          >
            <option value="Amiri">Amiri (Arab)</option>
            <option value="Noto Naskh Arabic">Noto Naskh Arabic</option>
            <option value="Arial">Arial</option>
            <option value="Times New Roman">Times New Roman</option>
            <option value="Georgia">Georgia</option>
          </select>
        </label>
        <label className="format-select-label">
          Ukuran
          <select
            className="format-select"
            value={fontSize}
            onChange={(event) => {
              const nextSize = event.target.value;
              setFontSize(nextSize);
              editor.chain().focus().setMark("textStyle", { fontSize: nextSize }).run();
            }}
            aria-label="Pilih ukuran font"
          >
            {["10pt", "11pt", "12pt", "14pt", "16pt", "18pt", "20pt", "22pt", "24pt"].map((size) => (
              <option key={size} value={size}>{size}</option>
            ))}
          </select>
        </label>
        {controls.map((control) => (
          <button
            key={control.title}
            type="button"
            title={control.title}
            aria-pressed={control.active}
            className={control.active ? "format-button is-active" : "format-button"}
            onClick={control.run}
          >
            {control.label}
          </button>
        ))}
        <button type="button" className="format-button" title="Hapus format" onClick={() => editor.chain().focus().clearNodes().unsetAllMarks().run()}>
          Hapus format
        </button>
      </div>
      <div className="rich-editor-body" data-placeholder={placeholder}>
        <EditorContent editor={editor} />
      </div>
    </div>
  );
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
  const sourceEditorRef = React.useRef(null);
  const draftEditorRef = React.useRef(null);

  async function readFile(file) {
    if (!file) return;
    setBusy(true);
    setStatus(`Membaca ${file.name}...`);
    try {
      let text = "";
      const ext = file.name.split(".").pop().toLowerCase();
      if (["txt", "md", "csv"].includes(ext)) {
        text = await file.text();
      } else if (ext === "docx") {
        const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
        text = result.value;
      } else if (ext === "pdf") {
        const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const content = await page.getTextContent();
          text += content.items.map((item) => item.str).join(" ") + "\n\n";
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
      sourceEditorRef.current?.commands.setContent(textToHtml(text));
      setDraft(textToHtml(text));
      draftEditorRef.current?.commands.setContent(textToHtml(text));
      setStatus(`Selesai membaca ${file.name}. Periksa hasilnya sebelum diproses.`);
    } catch (error) {
      setStatus(error.message || "Gagal membaca file.");
    } finally {
      setBusy(false);
    }
  }

  async function rewrite() {
    const sourceText = sourceEditorRef.current?.getText() || source;
    if (!sourceText.trim()) return setStatus("Masukkan teks atau unggah dokumen terlebih dahulu.");
    setBusy(true);
    setStatus("AI sedang merapikan teks...");
    try {
      const response = await fetch("/api/rewrite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: sourceText,
          instruction: "Tulis ulang secara akurat dan rapikan menjadi teks soal ujian. Jangan membuat atau mengubah isi soal.",
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Pemrosesan gagal.");
      const html = textToHtml(data.result || "");
      setDraft(html);
      draftEditorRef.current?.commands.setContent(html);
      setStatus("Selesai. Periksa dan edit teks sebelum mencetak.");
    } catch (error) {
      setStatus(error.message);
    } finally {
      setBusy(false);
    }
  }

  function printPage() {
    window.print();
  }

  function clearAll() {
    setSource("");
    setDraft("");
    setStatus("");
    sourceEditorRef.current?.commands.clearContent();
    draftEditorRef.current?.commands.clearContent();
  }

  return (
    <main className="app">
      <style>{`
        .rich-editor { border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; background: #fff; }
        .rich-editor-toolbar { display: flex; flex-wrap: wrap; gap: 6px; padding: 9px; background: #f8fafc; border-bottom: 1px solid #e2e8f0; }
        .format-button { border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 10px; background: #fff; color: #1e293b; cursor: pointer; font-size: 13px; }
        .format-button.is-active { background: #dbeafe; border-color: #60a5fa; }
        .format-select-label { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: #334155; }
        .format-select { max-width: 160px; border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 8px; background: white; color: #1e293b; font-size: 13px; }
        .rich-editor-body { padding: 12px; min-height: 190px; }
        .rich-editor-content { outline: none; min-height: 165px; line-height: 1.8; white-space: pre-wrap; overflow-wrap: anywhere; }
        .rich-editor-content p { margin: 0 0 8px; }
        .rich-editor-content p:last-child { margin-bottom: 0; }
        .rich-editor-content ul, .rich-editor-content ol { padding-inline-start: 28px; }
        .rich-editor-content [dir="rtl"], .rich-editor-content .arabic-line { font-family: Amiri, "Noto Naskh Arabic", serif; }
        .rich-editor-loading { padding: 14px; border: 1px solid #cbd5e1; border-radius: 8px; }
        .exam-content p { margin: 0 0 .65em; white-space: pre-wrap; }
        .exam-content ul, .exam-content ol { padding-inline-start: 28px; }
        @media print { .rich-editor-toolbar { display: none !important; } }
      `}</style>

      <header className="top">
        <div className="brand">AI <span>Soal Formatter</span></div>
        <p>Membaca, menulis ulang, mengedit, dan menyiapkan soal untuk dicetak.</p>
      </header>

      <section className="panel no-print">
        <h2>1. Masukkan dokumen</h2>
        <label className="upload">
          <input type="file" accept=".pdf,.docx,.txt,.md,.csv,image/*" onChange={(event) => readFile(event.target.files?.[0])} />
          <strong>＋ Unggah PDF, foto, Word, atau teks</strong>
          <small>Ukuran maksimum 12 MB per file. Bisa juga ketik atau tempel teks langsung di editor.</small>
        </label>
        <label className="field-label">Teks sumber</label>
        <RichEditor
          label="Teks sumber"
          value={source}
          onChange={setSource}
          editorRef={sourceEditorRef}
          placeholder="Tempel atau ketik teks soal di sini..."
        />
        <div className="actions">
          <button className="primary" disabled={busy || !source.trim()} onClick={rewrite}>
            {busy ? "Memproses..." : "Baca & Tulis Ulang dengan AI"}
          </button>
          <button className="light" onClick={clearAll}>Kosongkan</button>
        </div>
        {status && <p className="status" role="status">{status}</p>}
      </section>

      <section className="panel no-print">
        <h2>2. Periksa dan edit hasil</h2>
        <p className="hint">Edit langsung seperti di pengolah kata. Format teks akan dibawa ke lembar cetak.</p>
        <RichEditor
          label="Hasil AI"
          value={draft}
          onChange={setDraft}
          editorRef={draftEditorRef}
          placeholder="Hasil AI atau OCR akan tampil di sini. Anda dapat mengeditnya."
        />
      </section>

      <section className="panel no-print">
        <h2>3. Identitas lembar ujian</h2>
        <div className="form-grid">
          <label>Nama sekolah<input value={school} onChange={(event) => setSchool(event.target.value)} /></label>
          <label>Mata pelajaran<input value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Contoh: Nahwu" /></label>
          <label>Kelas / Program<input value={className} onChange={(event) => setClassName(event.target.value)} placeholder="Contoh: VII Wustho" /></label>
          <label>Jenis ujian<input value={exam} onChange={(event) => setExam(event.target.value)} /></label>
          <label>Tahun ajaran<input value={year} onChange={(event) => setYear(event.target.value)} /></label>
          <label>Waktu<input value={duration} onChange={(event) => setDuration(event.target.value)} /></label>
        </div>
        <div className="actions">
          <button className="primary" onClick={printPage} disabled={!draft.trim()}>Pratinjau & Cetak / Simpan PDF</button>
        </div>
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
        <div className="exam-content" dangerouslySetInnerHTML={{ __html: draft || "<p>Hasil soal yang telah diperiksa akan tampil di sini.</p>" }} />
      </article>
      <footer className="no-print">AI Soal Formatter • Periksa kembali hasil OCR, terutama tulisan Arab dan simbol.</footer>
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);
