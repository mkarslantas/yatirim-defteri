import { maskPieces, maskText } from "./gizlilik";

/**
 * Ekrandaki tutarları maskeleyen tarayıcı tarafı. Sayfalar sayıları her zamanki gibi çizer; bu modül
 * metin düğümlerini (grafik eksenleri, ipuçları, Claude yorumları, bildirim metinleri dahil) gizli kipte
 * `****` ile değiştirir, kapatınca asıllarını geri koyar. Böylece tek tek her sayfaya dokunmak gerekmez
 * ve yeni eklenen ekranlar da kendiliğinden gizlenir.
 *
 * - `data-acik` olan alanın içi gizlenmez (kayan bant: piyasa fiyatları kişisel değil).
 * - `data-gizle` olan alanın içindeki her sayı gizlenir (birimi yazmayan adet sütunları).
 * - Form alanlarına (input/textarea) dokunulmaz: düzenlerken gerçek değer gerekir.
 *
 * React bir metni güncellerse MutationObserver yeni değeri yakalar ve ekrana çizilmeden önce (mikro görevde)
 * maskeler; bu yüzden gizli kipte rakam bir an bile görünmez.
 */

const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "NOSCRIPT", "TEMPLATE"]);
const ATTRS = ["title", "aria-label"];

type Saved = { orig: string; masked: string };
const texts = new Map<Text, Saved>();
const attrs = new Map<Element, Map<string, Saved>>();
let observer: MutationObserver | null = null;

function skipped(el: Element | null): { skip: boolean; all: boolean } {
  let all = false;
  for (let e = el; e; e = e.parentElement) {
    if (SKIP.has(e.tagName) || e.hasAttribute("data-acik") || (e as HTMLElement).isContentEditable) return { skip: true, all };
    if (e.hasAttribute("data-gizle")) all = true;
  }
  return { skip: false, all };
}

/** Düğümün gerçek metni: daha önce maskelediysek ve React değiştirmediyse saklanan asıl. */
function original(t: Text): string {
  const s = texts.get(t);
  if (s && t.data === s.masked) return s.orig;
  if (s) texts.delete(t);
  return t.data;
}

/** Bir öğenin doğrudan metin çocuklarını, araya öğe girmeyen gruplar hâlinde maskeler. */
function processElement(el: Element) {
  const { skip, all } = skipped(el);
  if (skip) return;
  let run: Text[] = [];
  const flush = () => {
    if (!run.length) return;
    const origs = run.map(original);
    const masked = maskPieces(origs, all);
    run.forEach((t, i) => {
      if (masked[i] !== origs[i]) {
        if (t.data !== masked[i]) t.data = masked[i];
        texts.set(t, { orig: origs[i], masked: masked[i] });
      } else if (texts.has(t)) {
        if (t.data !== origs[i]) t.data = origs[i];
        texts.delete(t);
      }
    });
    run = [];
  };
  for (const c of Array.from(el.childNodes)) {
    if (c.nodeType === Node.TEXT_NODE) run.push(c as Text);
    else if (c.nodeType === Node.ELEMENT_NODE) flush();
    // yorum düğümleri (React'in sunucu çıktısında metinler arasına koyduğu <!-- -->) grubu bölmez
  }
  flush();
  for (const name of ATTRS) {
    const v = el.getAttribute(name);
    if (v == null) continue;
    const saved = attrs.get(el)?.get(name);
    const orig = saved && v === saved.masked ? saved.orig : v;
    const m = maskText(orig, all);
    if (m !== orig) {
      if (v !== m) el.setAttribute(name, m);
      if (!attrs.has(el)) attrs.set(el, new Map());
      attrs.get(el)!.set(name, { orig, masked: m });
    } else attrs.get(el)?.delete(name);
  }
}

function processTree(root: Element) {
  processElement(root);
  root.querySelectorAll("*").forEach(processElement);
}

function prune() {
  for (const t of texts.keys()) if (!t.isConnected) texts.delete(t);
  for (const e of attrs.keys()) if (!e.isConnected) attrs.delete(e);
}

export function isMasking() {
  return observer != null;
}

export function startMasking() {
  if (observer || typeof document === "undefined") return;
  const body = document.body;
  observer = new MutationObserver((records) => {
    const els = new Set<Element>();
    for (const r of records) {
      if (r.type === "characterData") {
        if (r.target.parentElement) els.add(r.target.parentElement);
      } else if (r.type === "attributes") els.add(r.target as Element);
      else {
        if (r.target.nodeType === Node.ELEMENT_NODE) els.add(r.target as Element);
        r.addedNodes.forEach((n) => {
          if (n.nodeType === Node.ELEMENT_NODE) {
            els.add(n as Element);
            (n as Element).querySelectorAll("*").forEach((e) => els.add(e));
          }
        });
      }
    }
    els.forEach(processElement);
    observer?.takeRecords(); // kendi yaptığımız değişiklikleri yeniden işleme
    if (texts.size > 5000) prune();
  });
  processTree(body);
  observer.observe(body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRS,
  });
  document.documentElement.setAttribute("data-maskeli", "");
}

export function stopMasking() {
  observer?.disconnect();
  observer = null;
  for (const [t, s] of texts) if (t.isConnected && t.data === s.masked) t.data = s.orig;
  for (const [e, m] of attrs) for (const [name, s] of m) if (e.getAttribute(name) === s.masked) e.setAttribute(name, s.orig);
  texts.clear();
  attrs.clear();
  document.documentElement.removeAttribute("data-maskeli");
}
