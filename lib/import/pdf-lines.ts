import { readFileSync } from "node:fs";

/**
 * PDF'i satır satır hücrelere ayırır: aynı yükseklikteki metin parçaları bir satır,
 * aralarında belirgin boşluk olan parçalar ayrı hücre olur. Sayfa sırası korunur.
 */
export async function pdfLines(file: string): Promise<string[][]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(file)), useSystemFonts: false, isEvalSupported: false, verbosity: 0 /* yalnız hatalar: yazı tipi uyarıları kayıt dosyasını doldurmasın */ }).promise;
  const out: string[][] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    type Item = { str: string; x: number; y: number; w: number };
    const items: Item[] = [];
    for (const it of tc.items) {
      if (!("str" in it) || !it.str.trim()) continue;
      items.push({ str: it.str.trim(), x: it.transform[4], y: it.transform[5], w: it.width });
    }
    // Yukarıdan aşağı, satır içinde soldan sağa
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const rows: Item[][] = [];
    for (const it of items) {
      const row = rows.find((r) => Math.abs(r[0].y - it.y) < 2.5);
      if (row) row.push(it);
      else rows.push([it]);
    }
    rows.sort((a, b) => b[0].y - a[0].y);
    for (const r of rows) {
      r.sort((a, b) => a.x - b.x);
      const cells: string[] = [];
      let end = -Infinity;
      for (const it of r) {
        if (cells.length && it.x - end < 3) cells[cells.length - 1] += (it.x - end > 0.8 ? " " : "") + it.str;
        else cells.push(it.str);
        end = it.x + it.w;
      }
      out.push(cells);
    }
    page.cleanup();
  }
  await doc.destroy();
  return out;
}
