// JTS: brief downloaden als PDF of Word (.docx), volledig op het apparaat. Er gaat niets naar een server.
(function (root) {
  const clean = (s) => String(s || "").trim();
  const slug = (s) => clean(s).normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

  // Brief opbouwen: alleen aanhef, tekst en afsluiting (groet, naam, telefoon). Geen kop, datum, onderwerp of e-mail.
  function letterParts({ profile, job, text, lang }) {
    const en = lang === "en";
    const name = clean(profile.name), phone = clean(profile.phone), email = clean(profile.email).toLowerCase();
    let lines = String(text || "").replace(/\r/g, "").trim().split("\n").map((l) => l.replace(/\s+$/, ""));
    // E-mailadres eruit: als eigen regel of als deel van een contactregel ("mail | telefoon").
    // Alleen in de afsluiting (het laatste blok na de laatste lege regel); in de lopende tekst blijft alles staan.
    const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]*\w/g;
    const closing = (() => { for (let i = lines.length - 1; i >= 0; i--) if (!clean(lines[i])) return i; return -1; })();
    lines = lines.map((l, i) => (i > closing && l.match(EMAIL) ? l.replace(EMAIL, "").replace(/^[\s|·,;-]+|[\s|·,;-]+$/g, "").replace(/\s*[|·]\s*[|·]\s*/g, " | ") : l))
      .filter((l, i, all) => clean(l) || (i > 0 && clean(all[i - 1])));   // regels die alleen het e-mailadres waren, vallen weg
    while (lines.length && !clean(lines[lines.length - 1])) lines.pop();
    // Telefoon direct onder de naam in de afsluiting (alleen als het nummer in je profiel staat).
    const digits = (x) => x.replace(/\D/g, "");
    const phoneAt = phone ? lines.findIndex((l) => digits(l) && digits(l) === digits(phone)) : -1;
    if (phoneAt >= 0) lines.splice(phoneAt, 1);
    if (phone) {
      let at = -1;
      for (let i = lines.length - 1; i >= Math.max(0, lines.length - 4); i--) if (name && clean(lines[i]).toLowerCase().includes(name.toLowerCase())) { at = i; break; }
      if (at >= 0) lines.splice(at + 1, 0, phone); else lines.push(phone);
    }
    const paragraphs = lines.join("\n").split(/\n\s*\n/).map((p) => p.split("\n").map(clean).filter(Boolean)).filter((p) => p.length);
    const kind = en ? "Cover-letter" : "Motivatiebrief";
    return {
      name, paragraphs,
      title: `${en ? "Cover letter" : "Motivatiebrief"} ${name}${job.company ? ` - ${clean(job.company)}` : ""}`.trim(),
      subject: `${clean(job.title)}${job.company ? ` - ${clean(job.company)}` : ""}`,
      filename: [kind, slug(name), slug(clean(job.company).replace(/\b(b\.?\s?v|n\.?\s?v)\.?\s*$/i, ""))].filter(Boolean).join("-"),
      lang: en ? "en" : "nl",
    };
  }

  // ---------- PDF (jsPDF, lokaal meegeleverd in vendor/) ----------
  let jspdfLoading = null;
  function loadJsPdf() {
    if (root.jspdf) return Promise.resolve(root.jspdf);
    if (!jspdfLoading) jspdfLoading = new Promise((ok, fail) => {
      const s = document.createElement("script");
      s.src = "vendor/jspdf.umd.min.js";
      s.onload = () => (root.jspdf ? ok(root.jspdf) : fail(new Error("jsPDF niet geladen")));
      s.onerror = () => { jspdfLoading = null; fail(new Error("Kon de PDF-maker niet laden. Ben je offline?")); };
      document.head.appendChild(s);
    });
    return jspdfLoading;
  }
  // Helvetica in jsPDF kent alleen WinAnsi-tekens: vervang wat daarbuiten valt.
  const pdfSafe = (s) => String(s).replace(/[‘’‚]/g, "'").replace(/[“”„]/g, '"').replace(/[–—]/g, "-").replace(/…/g, "...")
    .replace(/[^\x00-\xff€]/g, "");

  async function makePdf(parts) {
    const { jsPDF } = await loadJsPdf();
    const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    doc.setProperties({ title: parts.title, author: parts.name, subject: parts.subject, creator: "JTS" });
    const L = 25, W = 210 - 2 * L, lh = (pt) => pt * 0.3528 * 1.45;   // regelhoogte in mm
    let y = 30;
    const write = (txt, size, style = "normal", color = [34, 42, 48], gap = 0) => {
      doc.setFont("helvetica", style); doc.setFontSize(size); doc.setTextColor(...color);
      for (const line of doc.splitTextToSize(pdfSafe(txt), W)) {
        if (y > 297 - 22) { doc.addPage(); y = 25; }
        doc.text(line, L, y); y += lh(size);
      }
      y += gap;
    };
    for (const p of parts.paragraphs) {
      p.forEach((line) => write(line, 10.5));
      y += 3.2;
    }
    return doc.output("blob");
  }

  // ---------- Word (.docx): minimale OOXML, ingepakt met een eigen zip-schrijver (zonder compressie) ----------
  const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  function docxDocument(parts) {
    const run = (t, { b = false, sz = 21, color } = {}) =>
      `<w:r><w:rPr>${b ? "<w:b/>" : ""}${color ? `<w:color w:val="${color}"/>` : ""}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${xml(t)}</w:t></w:r>`;
    const para = (runs, after = 0) => `<w:p><w:pPr><w:spacing w:after="${after}" w:line="300" w:lineRule="auto"/></w:pPr>${runs}</w:p>`;
    const body = [
      ...parts.paragraphs.map((p) => para(p.map((line, i) => (i ? "<w:r><w:br/></w:r>" : "") + run(line)).join(""), 220)),
    ].join("");
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  }
  function docxFiles(parts) {
    const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    return {
      "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
      "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
      "word/_rels/document.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
      "word/styles.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial"/><w:color w:val="222A30"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="${parts.lang === "en" ? "en-GB" : "nl-NL"}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`,
      "docProps/core.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(parts.title)}</dc:title><dc:creator>${xml(parts.name)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`,
      "word/document.xml": docxDocument(parts),
    };
  }
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files) {
    const enc = new TextEncoder(), chunks = [], central = [];
    let offset = 0;
    const u16 = (v) => [v & 255, (v >>> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    for (const [name, content] of Object.entries(files)) {
      const nameB = enc.encode(name), data = enc.encode(content), crc = crc32(data);
      // datum/tijd 1-1-2026 00:00 (DOS-formaat)
      const head = [...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(((2026 - 1980) << 9) | (1 << 5) | 1), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nameB.length), ...u16(0)];
      const local = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...head]);
      chunks.push(local, nameB, data);
      central.push(new Uint8Array([0x50, 0x4b, 0x01, 0x02, ...u16(20), ...head, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), nameB);
      offset += local.length + nameB.length + data.length;
    }
    const size = central.reduce((n, c) => n + c.length, 0), count = Object.keys(files).length;
    const end = new Uint8Array([0x50, 0x4b, 0x05, 0x06, ...u16(0), ...u16(0), ...u16(count), ...u16(count), ...u32(size), ...u32(offset), ...u16(0)]);
    return new Blob([...chunks, ...central, end], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  }
  const makeDocx = (parts) => zip(docxFiles(parts));

  // ---------- opslaan: deelmenu op telefoons (Bewaar in Bestanden), anders gewone download ----------
  async function saveFile(blob, filename, mime) {
    const file = new File([blob], filename, { type: mime });
    const touch = matchMedia("(pointer: coarse)").matches;
    if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: filename }); return "shared"; }
      catch (e) { if (e && e.name === "AbortError") return "cancelled"; }
    }
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), { href: url, download: filename });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return "downloaded";
  }

  async function downloadLetter(kind, opts) {
    const parts = letterParts(opts);
    if (kind === "pdf") return saveFile(await makePdf(parts), parts.filename + ".pdf", "application/pdf");
    return saveFile(makeDocx(parts), parts.filename + ".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  }

  const api = { letterParts, makePdf, makeDocx, docxFiles, zip, crc32, downloadLetter };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.JTSDownload = api;
})(typeof window !== "undefined" ? window : globalThis);
