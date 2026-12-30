// The polish check: what looks careless though nothing is broken: a column with room to spare beside a name broken in the
// middle, a heading off its column, a value said on every row. window.__polishCheck(win) returns { width, faults: [{ rule, where, text }] }.
// Plain browser JavaScript, no imports.
(function () {
  // The rules a pull request may not break: each was found on many pages on 29 Dec 2026, was fixed in the part they share, and is certain when it is
  // seen. The other rules are counted in the walk's log for a person to read: a wide column or a tall row can be right.
  const STOPS = new Set(["3", "2b", "4b", "5", "6", "21", "23", "33", "36", "53", "58"]);
  function check(win) {
    const doc = win.document;
    const main = doc.querySelector("main") || doc.body;
    const css = (el) => win.getComputedStyle(el);
    const faults = [];
    const seen = new Set();
    const vw = doc.documentElement.clientWidth;
    const words = (el) => (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
    const shown = (el) => el.getClientRects().length > 0 && (!el.checkVisibility || el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) && !(el.getBoundingClientRect().width <= 1);
    const add = (rule, el, text) => {
      const label = el.closest("[aria-label]");
      const where = `${label ? `«${label.getAttribute("aria-label").slice(0, 40)}» ` : ""}${el.tagName.toLowerCase()}${el.classList.length ? "." + [...el.classList].slice(0, 2).join(".") : ""}`;
      const key = `${rule}|${where}|${text}`;
      if (seen.has(key)) return;
      seen.add(key);
      el.setAttribute("data-polish", rule);
      faults.push({ rule, where, text: String(text).slice(0, 110) });
    };
    const range = doc.createRange();
    const linesOf = (el) => {
      const tops = [];
      const w = doc.createTreeWalker(el, 4);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (!n.textContent.trim() || !n.parentElement || !shown(n.parentElement)) continue;
        range.selectNodeContents(n);
        for (const r of range.getClientRects()) if (r.width > 1) tops.push([r.top, r.bottom]);
      }
      tops.sort((a, b) => a[0] - b[0]);
      let n = 0, end = -Infinity;
      for (const [t, b] of tops) { if (t > end - 3) { n++; end = b; } else end = Math.max(end, b); }
      return n;
    };
    // the width the words and controls in a cell take, as drawn
    const inkOf = (cell) => {
      let l = Infinity, r = -Infinity;
      const w = doc.createTreeWalker(cell, 4);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (!n.textContent.trim() || !shown(n.parentElement)) continue;
        range.selectNodeContents(n);
        for (const q of range.getClientRects()) if (q.width > 1) { l = Math.min(l, q.left); r = Math.max(r, q.right); }
      }
      for (const e of cell.querySelectorAll("svg, img, button, input, select, textarea, .b-tag, .b-act, [data-tone]")) { const q = e.getBoundingClientRect(); if (q.width > 1) { l = Math.min(l, q.left); r = Math.max(r, q.right); } }
      return r > l ? r - l : 0;
    };

    // W: words broken in the middle, anywhere on the page
    const walk = doc.createTreeWalker(doc.body, 4);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement;
      const t = n.textContent;
      if (!t.trim() || !el || el.closest("script, style, svg, textarea, option, pre, code") || !shown(el)) continue;
      range.selectNodeContents(n);
      if (range.getClientRects().length < 2) continue;
      for (const m of t.matchAll(/[\p{L}\p{N}']{2,}/gu)) {
        range.setStart(n, m.index);
        range.setEnd(n, m.index + m[0].length);
        const tops = new Set([...range.getClientRects()].filter((q) => q.width > 1).map((q) => Math.round(q.top / 6)));
        if (tops.size > 1) { add("3 word broken", el, m[0]); break; }
      }
    }

    // T: tables
    for (const table of main.querySelectorAll("table")) {
      if (!shown(table) || css(table).display !== "table" || table.hasAttribute("data-calendar")) continue;
      const heads = table.tHead ? [...table.tHead.rows[table.tHead.rows.length - 1].cells] : [];
      const rows = [...table.tBodies].flatMap((b) => [...b.rows]).filter((r) => shown(r) && r.cells.length === heads.length);
      if (!heads.length || !rows.length) continue;
      const cols = heads.map((h, i) => {
        const cells = rows.map((r) => r.cells[i]);
        const pad = parseFloat(css(cells[0]).paddingLeft) + parseFloat(css(cells[0]).paddingRight);
        const ink = Math.max(inkOf(h), ...cells.map(inkOf));
        const lines = cells.map(linesOf);
        return { h, i, name: words(h) || "(no heading)", cells, width: h.getBoundingClientRect().width, spare: h.getBoundingClientRect().width - pad - ink, lines: Math.max(...lines), texts: cells.map(words) };
      });
      const tight = cols.filter((c) => c.lines > 1 && c.cells.some((x) => linesOf(x) > 1 && !x.querySelector("br, ul, ol, form, .b-under")));
      const loose = cols.filter((c) => c.spare > 90);
      for (const c of loose) if (tight.length) add("2 spare room beside a wrap", c.h, `${c.name} has ${Math.round(c.spare)}px spare while ${tight.map((x) => `${x.name} runs to ${x.lines} lines`).join(", ")}`);
      // (page check 197: Skill on four lines in 200 px while Topic held two words in 235)
      // (what a column needs around its words is some 12 px; the rest is added up over the columns, as one alone may be just under the line)
      const room = cols.filter((c) => c.spare > 24 && !c.h.matches(".pick"));
      if (room.length) for (const c of cols) {
        const give = room.filter((o) => o !== c).reduce((t, o) => t + o.spare - 12, 0);
        const long = give > 60 && c.cells.find((x) => [...x.querySelectorAll("*"), x].some((e) => shown(e) && [...e.childNodes].some((n) => {
          if (n.nodeType !== 3 || !n.textContent.trim()) return false;
          // words cut on purpose at two lines, whole on hover, stand on two
          if (/^\d/.test(css(e).webkitLineClamp)) return false;
          range.selectNodeContents(n);
          const at = [...range.getClientRects()].filter((q) => q.width > 1);
          const lines = new Set(at.map((q) => Math.round(q.top / 6))).size;
          const wide = at.reduce((t, q) => t + q.width, 0);
          return lines > 2 && Math.ceil(wide / (Math.max(...at.map((q) => q.width)) + give)) + 1 < lines;
        })));
        if (long) add("2b three lines beside spare room", c.h, `${c.name}: "${words(long).slice(0, 40)}", ${room.filter((o) => o !== c).map((o) => `${Math.round(o.spare)}px spare in ${o.name}`).join(", ")}`);
      }
      for (const c of loose) if (!tight.length && c.spare > 260) add("1 empty column width", c.h, `${c.name}: ${Math.round(c.spare)}px of ${Math.round(c.width)}px empty`);
      for (const c of cols) {
        if (c.lines > 3) add("16 tall cell", c.h, `${c.name}: ${c.lines} lines`);
        const person = c.cells.find((x) => x.querySelector("a[data-i], .b-who") && linesOf(x) > 1 && words(x).length < 34);
        if (person) add("4 name wraps", c.h, `${c.name}: ${words(person)}`);
        const full = c.texts.filter((t) => t && !/^[-–—]$/.test(t));
        if (rows.length >= 3 && full.length === rows.length && new Set(full).size === 1 && !c.cells[0].querySelector("button, input, select, a") && !c.cells[0].matches(".act, .pick")) add("9 same on every row", c.h, `${c.name}: ${full[0]}`);
        if (rows.length >= 4 && full.length === 0 && !c.cells.some((x) => x.querySelector("svg, img, input, button, select"))) add("10 empty column", c.h, c.name);
        if (!words(c.h) && !c.h.querySelector("input") && c.h.getAttribute("aria-label") == null) add("14 no heading", c.h, `column ${c.i + 1} (${c.texts[0].slice(0, 30)})`);
        const side = (el) => ({ start: "left", end: "right" })[css(el).textAlign] || css(el).textAlign;
        if (words(c.h) && side(c.h) !== side(c.cells[0]) && !c.cells[0].matches(".act, .pick")) add("21 heading off its column", c.h, `${c.name}: heading ${side(c.h)}, cells ${side(c.cells[0])}`);
        const nums = full.filter((t) => /^[₹\s\-−+]*[\d,]+(\.\d+)?\s*%?$/.test(t));
        if (full.length > 1 && nums.length === full.length && side(c.cells[0]) !== "right") add("20 numbers not on the right", c.h, `${c.name}: ${full[0]}`);
        if (/[:.]$/.test(words(c.h)) && !/\bNo\.$/.test(words(c.h))) add("14 heading punctuation", c.h, c.name);
        if (words(c.h).split(" ").length > 5) add("14 long heading", c.h, c.name);
        if (/^[a-z]/.test(words(c.h))) add("36 heading not capital", c.h, c.name);
      }
      // the table stops short of its page while its words stand on two lines (Nimish, 29 Dec 2026: a child's name broken in a table half a page wide)
      const frame = table.closest(".dt-fit");
      const beside = frame ? frame.parentElement.getBoundingClientRect().width - frame.getBoundingClientRect().width : 0;
      if (beside > 24) for (const c of cols) {
        const broken = c.cells.find((x) => x.getBoundingClientRect().width < 640 && [...x.querySelectorAll("*"), x].some((e) => shown(e) && [...e.childNodes].some((n) => {
          if (n.nodeType !== 3 || !n.textContent.trim() || n.textContent.includes("\n")) return false;
          range.selectNodeContents(n);
          return new Set([...range.getClientRects()].filter((q) => q.width > 1).map((q) => Math.round(q.top / 6))).size > 1;
        })));
        if (broken) add("4b wraps beside an empty page", c.h, `${c.name}: "${words(broken).slice(0, 40)}", ${Math.round(beside)}px free beside the table`);
      }
      const box = table.closest(".data-table") || table.parentElement;
      const right = Math.round(box.getBoundingClientRect().right - table.getBoundingClientRect().right);
      if (right > 8) add("27 table short of its card", table, `${right}px`);
      const hs = rows.map((r) => r.getBoundingClientRect().height).sort((a, b) => a - b);
      if (hs.length > 3 && hs[hs.length - 1] > 3 * hs[Math.floor(hs.length / 2)]) add("16 one row far taller", table, `${Math.round(hs[hs.length - 1])}px beside ${Math.round(hs[Math.floor(hs.length / 2)])}px`);
    }
    // stacked tables of the same columns that do not line up
    const kin = Map.groupBy([...main.querySelectorAll("table")].filter((t) => shown(t) && t.tHead && css(t).display === "table"), (t) => [...t.tHead.rows[0].cells].map(words).join("|"));
    for (const [, ts] of kin) for (let i = 1; i < ts.length; i++) {
      const a = [...ts[0].tHead.rows[0].cells], b = [...ts[i].tHead.rows[0].cells];
      const off = Math.max(...a.map((x, k) => Math.abs(x.getBoundingClientRect().left - b[k].getBoundingClientRect().left)));
      if (off > 2 && Math.abs(ts[0].getBoundingClientRect().left - ts[i].getBoundingClientRect().left) < 2) { add("23 sister tables out of line", ts[i], `${Math.round(off)}px`); break; }
    }

    // S: the page and its parts
    const h1 = [...doc.querySelectorAll("h1")].filter(shown);
    if (h1.length !== 1) add("33 one title", main, `${h1.length} titles`);
    const SIZES = new Set([12, 13, 14, 20, 24]);
    const odd = new Map(), fam = new Map();
    for (const el of main.querySelectorAll("*")) {
      if (!shown(el) || el.closest("svg, [data-print], .ar-page") || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const s = css(el);
      const px = Math.round(parseFloat(s.fontSize) * 10) / 10;
      if (!SIZES.has(px)) odd.set(px, odd.get(px) || el);
      const f = s.fontFamily.split(",")[0].replace(/["']/g, "");
      if (!/inter/i.test(f)) fam.set(f, fam.get(f) || el);
      if (s.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1 && !el.title && !el.closest("[title]")) add("7 cut short, no way to read it", el, words(el));
      const t = words(el);
      if (/\b(undefined|NaN|null|\[object)\b/.test(t) && t.length < 60) add("57 machine words", el, t);
      // "0 of 1 papers back" counts the papers, not the one: allowed
      if (/(?<!of )\b1 (children|families|papers|questions|days|tickets|lessons|rows|payments|classes|people|items|months)\b/.test(t) && t.length < 80) add("58 plural", el, t);
      if (/\b20\d\d-\d\d-\d\d\b/.test(t) && t.length < 80 && !el.matches("input")) add("53 raw date", el, t);
      if (/\b[a-z]+_[a-z]+\b/.test(t) && t.length < 60 && !/@|\//.test(t)) add("57 code on screen", el, t);
    }
    // a class by its code ("G1 Gurukul") and a date in another form than the school's ("8 Jan"), where the date is all the words say
    for (const el of doc.querySelectorAll("main *, [role=dialog] *")) {
      if (!shown(el) || el.closest("svg, script, style, textarea, [data-print], .ar-page") || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const t = words(el);
      if (/\bG\d{1,2} (Gurukul|Neev)\b/.test(t) && t.length < 80) add("6 class by its code", el, t);
      if (/^((Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,? )?\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)[a-z]*( \d{4})?$/.test(t)) add("5 date in another form", el, t);
    }
    for (const [px, el] of odd) add("32 size off the scale", el, `${px}px: ${words(el).slice(0, 40)}`);
    for (const [f, el] of fam) add("32 other typeface", el, `${f}: ${words(el).slice(0, 40)}`);
    // chips and buttons that break over two lines; a button's height beside its neighbour's
    const btn = [...main.querySelectorAll("button, a.b-act, a.chip, .b-tag, [data-chip], .status-chip, [data-state].pill")].filter(shown);
    for (const b of btn) if (words(b).length < 40 && linesOf(b) > 1 && b.getBoundingClientRect().height < 80 && !b.querySelector("div, small, p, strong")) add("43 button or tag on two lines", b, words(b));
    const rowsOf = Map.groupBy([...main.querySelectorAll("button, a.b-act, a[data-action], input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select")].filter((b) => shown(b) && !b.closest("table")), (b) => b.parentElement);
    for (const [p, bs] of rowsOf) {
      if (bs.length < 2) continue;
      const q = bs.map((b) => b.getBoundingClientRect());
      for (let i = 1; i < q.length; i++) if (Math.abs(q[i].top + q[i].height / 2 - q[i - 1].top - q[i - 1].height / 2) < 12 && (Math.abs(q[i].height - q[i - 1].height) > 1.5 || Math.abs(q[i].top - q[i - 1].top) > 1.5)) { add("25 neighbours of different height", p, `${words(bs[i - 1]) || bs[i - 1].tagName} ${Math.round(q[i - 1].height)}px, ${words(bs[i]) || bs[i].tagName} ${Math.round(q[i].height)}px`); break; }
    }
    // left edges a few pixels apart, among the page's own blocks
    const blocks = [...main.querySelectorAll("h1, h2, .card, [data-block], .data-table, section")].filter((e) => shown(e) && !e.closest("table, [role=dialog]") && e.getBoundingClientRect().width > 200);
    const lefts = Map.groupBy(blocks, (e) => Math.round(e.getBoundingClientRect().left));
    const keys = [...lefts.keys()].sort((a, b) => a - b);
    for (let i = 1; i < keys.length; i++) if (keys[i] - keys[i - 1] > 1 && keys[i] - keys[i - 1] < 9) add("24 left edges out of line", lefts.get(keys[i])[0], `${keys[i] - keys[i - 1]}px`);
    for (const g of doc.images) if (shown(g) && g.complete && !g.naturalWidth) add("70 broken picture", g, g.alt || "picture");
    // a heading said twice in a row
    const hh = [...main.querySelectorAll("h1, h2, h3")].filter(shown);
    for (let i = 1; i < hh.length; i++) if (words(hh[i]) && words(hh[i]) === words(hh[i - 1])) add("14 heading said twice", hh[i], words(hh[i]));
    // icons in one row of buttons of different sizes
    const primary = [...main.querySelectorAll("button, a")].filter((b) => shown(b) && !b.closest("table, [role=dialog]") && css(b).backgroundColor === "rgb(37, 57, 74)");
    if (primary.length > 1) add("47 more than one main button", primary[1], primary.map(words).slice(0, 4).join(" / "));
    return { width: vw, faults, breaks: faults.filter((f) => STOPS.has(f.rule.split(" ")[0])) };
  }
  (typeof window !== "undefined" ? window : globalThis).__polishCheck = check;
})();
