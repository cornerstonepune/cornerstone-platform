// Page audit against impeccable craft-floor + taste workspace + Apple-design foundations. Run inside a page's window.
window.__uiAudit = function (w) {
  const d = w.document, main = d.querySelector("main") || d.body, out = {};
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && w.getComputedStyle(e).visibility !== "hidden"; };
  const txt = (e) => (e.innerText || "").replace(/\s+/g, " ").trim();
  out.h1 = [...main.querySelectorAll("h1")].filter(vis).map(txt);
  out.purpose = !!main.querySelector("[data-purpose]");
  out.eyebrow = txt(main.querySelector('[data-testid="stage"]') || d.createElement("i"));
  out.primaries = [...main.querySelectorAll(".b-act-primary,.b-btn-main")].filter(vis).map(txt).slice(0, 6);
  // plain underlined links sitting in a row with buttons: mixed action vocabulary
  out.mixedActions = [...main.querySelectorAll("a")].filter((a) => vis(a) && w.getComputedStyle(a).textDecorationLine.includes("underline") && a.parentElement && a.parentElement.querySelector("button,.b-act,.b-btn")).map(txt).slice(0, 6);
  out.tiny = [...main.querySelectorAll("*")].filter((e) => e.childElementCount === 0 && vis(e) && txt(e) && parseFloat(w.getComputedStyle(e).fontSize) < 13).map(txt).slice(0, 5);
  out.caps = [...main.querySelectorAll("*")].filter((e) => e.childElementCount === 0 && vis(e) && txt(e).length > 2 && w.getComputedStyle(e).textTransform === "uppercase").map(txt).slice(0, 5);
  out.dashed = [...main.querySelectorAll("*")].filter((e) => vis(e) && w.getComputedStyle(e).borderTopStyle === "dashed").length;
  out.empties = [...main.querySelectorAll("p,div,li,td,span")].filter((e) => e.childElementCount === 0 && vis(e) && /^(no |nothing|none|empty|not yet)/i.test(txt(e))).map(txt).slice(0, 6);
  out.iconOnly = [...main.querySelectorAll("button,a")].filter((b) => vis(b) && !txt(b) && !b.getAttribute("aria-label") && !b.getAttribute("title")).length;
  out.overflowX = d.documentElement.scrollWidth > w.innerWidth + 1;
  const body = txt(main);
  out.paise = (body.match(/₹[\d,]+\.\d\d/g) || []).length;
  out.dates = { dmy: (body.match(/\b\d{1,2}-[A-Z][a-z]{2}-\d{4}\b/g) || []).length, iso: (body.match(/\b20\d\d-\d\d-\d\d\b/g) || []).length, words: (body.match(/\b\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g) || []).length };
  out.jargon = (body.match(/\b(null|undefined|NaN|grant|uuid|slug|enum|id:)\b/gi) || []).slice(0, 4);
  out.longLines = [...main.querySelectorAll("p")].filter((p) => vis(p) && p.getBoundingClientRect().width > 820 && txt(p).length > 140).length;
  out.height = Math.round(d.documentElement.scrollHeight / w.innerHeight * 10) / 10;
  out.err = /could not (load|be found)|something went wrong|error/i.test(out.h1.join(" ") + " " + body.slice(0, 200));
  return out;
};
