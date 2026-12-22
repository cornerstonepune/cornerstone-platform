// The layout check (ADR 0251): what a person sees broken, measured from the page's geometry, not its words.
// window.__layoutCheck(win) returns { width, breaks: [{ kind, where, text }] }. Five kinds:
//   page-wide    the page scrolls sideways past the screen
//   table-wide   a table scrolls sideways inside its own box at laptop width (on a phone a table is cards)
//   spills       something sticks out past its table cell, its button or chip, or the screen's edge
//   clipped      text cut off by a box too small for it (an ellipsis is a choice, not a break)
//   overlap      two pieces of text or controls drawn on top of each other
//   wrapped      a number, date or column header broken over two lines
// Plain browser JavaScript, no imports: docs/ux/layout-sweep.mjs adds it to each page; it also runs pasted into a signed-in tab.
(function () {
  const SLACK = 1.5;
  function check(win) {
    const doc = win.document;
    const vw = doc.documentElement.clientWidth;
    const out = [];
    const seen = new Set();
    const css = (el) => win.getComputedStyle(el);
    const add = (kind, el, text) => {
      const where = describe(el);
      const key = `${kind}|${where}|${text}`;
      if (seen.has(key)) return;
      seen.add(key);
      if (el && el.setAttribute) el.setAttribute("data-layout-break", kind); // the sweep outlines it on its screenshot
      out.push({ kind, where, text: String(text).replace(/\s+/g, " ").trim().slice(0, 80) });
    };
    function describe(el) {
      const parts = [];
      for (let e = el, n = 0; e && e.nodeType === 1 && n < 4; e = e.parentElement, n++) {
        let s = e.tagName.toLowerCase();
        if (e.id) { parts.unshift(`${s}#${e.id}`); break; }
        const cls = [...e.classList].filter((c) => !/[:[\]/]/.test(c)).slice(0, 2);
        if (cls.length) s += "." + cls.join(".");
        if (s.startsWith("td") || s.startsWith("th")) {
          const table = e.closest("table");
          const head = table && table.tHead && table.tHead.rows[0] && table.tHead.rows[0].cells[e.cellIndex];
          if (head) s += `[${(head.textContent || "").trim().slice(0, 24) || "#" + e.cellIndex}]`;
        }
        parts.unshift(s);
      }
      const label = el.closest && el.closest("[aria-label]");
      return (label ? `«${label.getAttribute("aria-label").slice(0, 30)}» ` : "") + parts.join(" > ");
    }
    const shown = (el) => {
      if (!el.getClientRects().length) return false;
      // a closed <details>' content, content-visibility, opacity 0 and visibility hidden: drawn nowhere, though Chromium still gives it boxes
      if (el.checkVisibility && !el.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true })) return false;
      if (el.closest("details:not([open])") && !el.closest("summary") && el.closest("details:not([open])") !== el) {
        const d = el.closest("details:not([open])");
        if (![...d.children].some((c) => c.tagName === "SUMMARY" && c.contains(el))) return false;
      }
      for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
        const s = css(e);
        if (s.visibility === "hidden" || s.display === "none" || Number(s.opacity) === 0) return false;
        if (e.getAttribute("aria-hidden") === "true" && e !== el) break;
      }
      const r = el.getBoundingClientRect();
      return r.width > 2 || r.height > 2;
    };
    const screenReaderOnly = (el) => {
      for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
        const r = e.getBoundingClientRect();
        if (r.width <= 1 && r.height <= 1) return true;
        const s = css(e);
        if (s.clip && s.clip !== "auto" && s.position === "absolute") return true;
      }
      return false;
    };
    // the box an element is clipped to by its scrolling / hidden-overflow ancestors (what is really on the screen)
    // `self`: the element's own overflow clips too (a text's own box: line-clamp hides its third line inside the span itself)
    const clipOf = (el, self = false) => {
      let l = -Infinity, t = -Infinity, r = Infinity, b = Infinity;
      for (let e = self ? el : el.parentElement; e && e !== doc.body; e = e.parentElement) {
        const s = css(e);
        if (s.position === "fixed") break;
        if (s.overflowX !== "visible" || s.overflowY !== "visible") {
          const q = e.getBoundingClientRect();
          if (s.overflowX !== "visible") { l = Math.max(l, q.left); r = Math.min(r, q.right); }
          if (s.overflowY !== "visible") { t = Math.max(t, q.top); b = Math.min(b, q.bottom); }
        }
      }
      return { l, t, r, b };
    };
    const inFixed = (el) => { for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const p = css(e).position; if (p === "fixed" || p === "sticky") return true; } return false; };
    const textOf = (el) => (el.innerText || el.textContent || el.getAttribute("aria-label") || "").trim();

    // 1. the page scrolls sideways
    if (doc.documentElement.scrollWidth > vw + SLACK) {
      const culprits = [...doc.body.querySelectorAll("*")].filter((e) => {
        const r = e.getBoundingClientRect();
        if (r.right <= vw + SLACK || r.width === 0 || !shown(e)) return false;
        const c = clipOf(e);
        return c.r > vw + SLACK; // not inside a box that scrolls or hides it
      });
      // the outermost ones say where it starts
      const top = culprits.filter((e) => !culprits.includes(e.parentElement)).slice(0, 3);
      if (!top.length) add("page-wide", doc.documentElement, `page is ${doc.documentElement.scrollWidth}px on a ${vw}px screen`);
      for (const e of top) add("page-wide", e, `${Math.round(e.getBoundingClientRect().right - vw)}px past the screen: ${textOf(e).slice(0, 40)}`);
    }

    // 2. a table scrolls sideways in its box (laptop widths only: on a phone a list table is cards, and a wide grid may scroll)
    if (vw >= 1000) {
      for (const box of doc.querySelectorAll(".data-table, [data-table-box]")) {
        if (!shown(box)) continue;
        if (box.scrollWidth > box.clientWidth + SLACK) add("table-wide", box.querySelector("table") || box, `${box.scrollWidth - box.clientWidth}px wider than its box (${box.clientWidth}px)`);
      }
    }

    // 3. spills out of its cell / its own box, and 4. clipped
    const leaves = [...doc.body.querySelectorAll("*")].filter((e) => !/^(SCRIPT|STYLE|svg|path|g|circle|rect|line|polyline|polygon|text|tspan|defs|use|BR|OPTION|TEMPLATE|NOSCRIPT)$/.test(e.tagName) && !e.closest("svg"));
    for (const e of leaves) {
      if (!shown(e) || screenReaderOnly(e) || inFixed(e)) continue;
      const s = css(e);
      // content wider than its own box, cut or not
      const ownText = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (ownText && e.scrollWidth > e.clientWidth + SLACK && e.clientWidth > 0 && s.display !== "inline" && !/^(INPUT|TEXTAREA|SELECT|HTML|BODY)$/.test(e.tagName)) {
        const scrolls = s.overflowX === "auto" || s.overflowX === "scroll";
        if (!scrolls) {
          if (s.overflowX === "hidden" || s.overflowX === "clip") {
            if (s.textOverflow !== "ellipsis") add("clipped", e, textOf(e));
          } else add("spills", e, `${e.scrollWidth - e.clientWidth}px wider than its box: ${textOf(e)}`);
        }
      }
      // sticking out of its table cell
      if (e.tagName !== "TD" && e.tagName !== "TH") {
        const cell = e.closest("td, th");
        if (cell && !(e.closest("[role=dialog], dialog, [data-popover]") && !cell.contains(e.closest("[role=dialog], dialog, [data-popover]")))) {
          const p = s.position;
          if (p === "absolute" || p === "fixed") continue;
          const r = { ...e.getBoundingClientRect().toJSON() };
          const c = cell.getBoundingClientRect();
          // what a box inside the cell cuts off is not drawn, so it cannot stick out: a child's answer is cut out of its page's
          // photograph by a frame that hides the rest of the page (components Cut, .b-cut), and the page is far wider than the cell
          for (let a = e.parentElement; a && a !== cell; a = a.parentElement) {
            if (css(a).overflowX === "visible") continue;
            const q = a.getBoundingClientRect();
            r.left = Math.max(r.left, q.left);
            r.right = Math.min(r.right, q.right);
          }
          if (r.right - r.left > 0 && (r.right > c.right + SLACK || r.left < c.left - SLACK)) {
            // report the outermost element that leaves the cell, not every child of it
            const parentOut = e.parentElement !== cell && (() => { const q = e.parentElement.getBoundingClientRect(); return q.right > c.right + SLACK || q.left < c.left - SLACK; })();
            if (!parentOut) add("spills", e, `${Math.round(Math.max(r.right - c.right, c.left - r.left))}px out of its cell: ${textOf(e)}`);
          }
        }
      }
    }
    // a cell whose own text is cut by the cell
    for (const cell of doc.querySelectorAll("td, th")) {
      if (!shown(cell)) continue;
      const s = css(cell);
      if ((s.overflowX === "hidden" || s.overflowX === "clip") && cell.scrollWidth > cell.clientWidth + SLACK && s.textOverflow !== "ellipsis") add("clipped", cell, textOf(cell));
    }

    // a phone card's label (td::before, the column's name) wider than its half of the card: cut or broken mid-word
    const ruler = doc.createElement("canvas").getContext("2d");
    for (const cell of doc.querySelectorAll("td[data-label]")) {
      if (!shown(cell)) continue;
      const before = win.getComputedStyle(cell, "::before");
      if (!before.content || before.content === "none" || before.content === "normal" || before.display === "none") continue;
      const label = cell.getAttribute("data-label");
      if (!label) continue;
      ruler.font = before.font || `${before.fontWeight} ${before.fontSize} ${before.fontFamily}`;
      const cs = css(cell);
      const room = cell.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      if (ruler.measureText(label).width > room + SLACK) add("clipped", cell, `label «${label}» wider than its ${Math.round(room)}px`);
    }

    // 5. overlap: every line of text and every control, as drawn (clipped by its scrolling boxes), against every other
    const inks = [];
    const walker = doc.createTreeWalker(doc.body, 4 /* text */);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!n.textContent.trim() || !el || el.closest("svg, script, style, noscript, template, option, select, textarea")) continue;
      if (!shown(el) || screenReaderOnly(el) || inFixed(el)) continue;
      const range = doc.createRange();
      range.selectNodeContents(n);
      const c = clipOf(el, true);
      for (const q of range.getClientRects()) {
        const box = { l: Math.max(q.left, c.l), t: Math.max(q.top, c.t), r: Math.min(q.right, c.r), b: Math.min(q.bottom, c.b) };
        if (box.r - box.l < 2 || box.b - box.t < 2) continue;
        inks.push({ el, box, text: n.textContent.trim() });
      }
    }
    for (const el of doc.body.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea, img")) {
      if (!shown(el) || screenReaderOnly(el) || inFixed(el)) continue;
      const q = el.getBoundingClientRect();
      const c = clipOf(el);
      const box = { l: Math.max(q.left, c.l), t: Math.max(q.top, c.t), r: Math.min(q.right, c.r), b: Math.min(q.bottom, c.b) };
      if (box.r - box.l < 2 || box.b - box.t < 2) continue;
      inks.push({ el, box, text: el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.tagName.toLowerCase() });
    }
    // text lines carry some leading: shrink each box a little so two lines that merely touch are not an overlap
    const PAD = 2;
    const grid = new Map();
    const CELL = 120;
    inks.forEach((k, i) => {
      for (let x = Math.floor(k.box.l / CELL); x <= Math.floor(k.box.r / CELL); x++)
        for (let y = Math.floor(k.box.t / CELL); y <= Math.floor(k.box.b / CELL); y++) {
          const key = x + "," + y;
          (grid.get(key) || grid.set(key, []).get(key)).push(i);
        }
    });
    const done = new Set();
    let overlaps = 0;
    for (const list of grid.values()) {
      for (let a = 0; a < list.length; a++)
        for (let b = a + 1; b < list.length; b++) {
          const i = list[a], j = list[b];
          const pair = i < j ? i + ":" + j : j + ":" + i;
          if (done.has(pair)) continue;
          done.add(pair);
          const A = inks[i], B = inks[j];
          if (A.el === B.el || A.el.contains(B.el) || B.el.contains(A.el)) continue;
          const w = Math.min(A.box.r, B.box.r) - Math.max(A.box.l, B.box.l) - PAD;
          const h = Math.min(A.box.b, B.box.b) - Math.max(A.box.t, B.box.t) - PAD * 2;
          if (w > 1 && h > 1) {
            if (++overlaps > 40) break;
            add("overlap", A.el, `«${A.text.slice(0, 30)}» over «${B.text.slice(0, 30)}» (${describe(B.el)})`);
          }
        }
    }

    // 6. a number, date or header broken over two lines
    const NUM = /^(₹\s?)?[-−+]?[\d,]+(\.\d+)?\s?(%|L|cr|h|min|mins|days?|pm|am)?$|^\d{1,2}[-\s/](\d{1,2}|[A-Z][a-z]{2})([-\s/]\d{2,4})?$|^\d{1,2}:\d{2}(\s?[ap]m)?$|^\d{4}-\d{2}(-\d{2})?$/;
    // the lines a text node's words sit on (its leading and trailing spaces left out: a space can sit at the end of the line before)
    const lines = (n) => {
      const t = n.textContent, a = t.length - t.trimStart().length, b = t.trimEnd().length;
      const r = doc.createRange(); r.setStart(n, a); r.setEnd(n, b);
      const tops = new Set(); for (const q of r.getClientRects()) if (q.width > 1) tops.add(Math.round(q.top / 4)); return tops.size;
    };
    const walker2 = doc.createTreeWalker(doc.body, 4);
    for (let n = walker2.nextNode(); n; n = walker2.nextNode()) {
      const el = n.parentElement;
      const t = n.textContent.trim();
      if (!t || !el || !shown(el) || screenReaderOnly(el)) continue;
      const header = el.closest("th");
      if (!(NUM.test(t) || (header && t.length <= 40))) continue;
      if (lines(n) > 1) add("wrapped", el, t);
    }
    // the whole number of a numeric cell, split over text nodes ("₹" + "1,20,000"): its text lines only, never a bar beside it
    for (const cell of doc.querySelectorAll("td.num")) {
      if (!shown(cell)) continue;
      for (const line of cell.querySelectorAll(".num, strong")) {
        const t = (line.textContent || "").trim();
        if (!NUM.test(t) || line.children.length === 0) continue; // a single text node is checked above
        const tops = new Set();
        const w = doc.createTreeWalker(line, 4);
        for (let n = w.nextNode(); n; n = w.nextNode()) { const r = doc.createRange(); r.selectNodeContents(n); for (const q of r.getClientRects()) if (q.width > 1) tops.add(Math.round(q.top / 4)); }
        if (tops.size > 1) add("wrapped", line, t);
      }
    }
    return { width: vw, breaks: out };
  }
  (typeof window !== "undefined" ? window : globalThis).__layoutCheck = check;
})();
