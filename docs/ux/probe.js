// UX probe v2.3 (ADR 0213): measures a rendered page against the 12 measured principles of the interface spec (docs/ux/GOAL.md).
// Reads the DOM and computed styles; no clicks, no form posts. It only opens the first closed <details> to measure page length, then closes it.
window.__uxProbe = function (w, route) {
  const d = w.document, VH = w.innerHeight, VW = w.innerWidth;
  const main = d.querySelector('main') || d.body;
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = w.getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const all = (sel, root = main) => [...root.querySelectorAll(sel)].filter(vis);
  const txt = (e) => (e.innerText || '').replace(/\s+/g, ' ').trim();
  const R = { route, url: w.location.pathname + w.location.search, h1: '', fails: {} , m: {} };
  const fail = (p, why) => { (R.fails[p] = R.fails[p] || []).push(why); };
  // P1 explains itself
  const h1s = all('h1'); R.h1 = h1s[0] ? txt(h1s[0]) : '';
  R.m.h1 = h1s.length; if (h1s.length !== 1) fail(1, `${h1s.length} h1`);
  const purpose = h1s[0] && (h1s[0].parentElement.querySelector('p') || h1s[0].nextElementSibling);
  R.m.purposeWords = purpose ? txt(purpose).split(' ').length : 0;
  if (!purpose || !R.m.purposeWords) fail(1, 'no purpose line'); else if (R.m.purposeWords > 20) fail(1, `purpose ${R.m.purposeWords} words`);
  const actionBg = w.getComputedStyle(d.documentElement).getPropertyValue('--action').trim();
  const toRgb = (hex) => { const c = d.createElement('i'); c.style.color = hex; d.body.appendChild(c); const v = w.getComputedStyle(c).color; c.remove(); return v; };
  const actionRgb = actionBg ? toRgb(actionBg) : '';
  const prim = all('button, a').filter((b) => w.getComputedStyle(b).backgroundColor === actionRgb && txt(b).length > 1);
  R.m.primaries = prim.length; if (prim.length > 1) fail(1, `${prim.length} primary buttons: ${prim.slice(0, 4).map(txt).join(' / ')}`);
  // P2 typed actions
  const VERB = /^(\+\s*)?(upload|check|sign|approve|send|print|make|pay|take|save register|record|mark|generate|read and sign|write)\b/i;
  const verbs = all('button, a[role=button], a.b-btn, a[class*=btn]').filter((b) => VERB.test(txt(b)));
  const untyped = verbs.filter((b) => !b.closest('[data-action]'));
  R.m.schoolActions = verbs.length; R.m.untypedActions = untyped.length;
  if (untyped.length) fail(2, `${untyped.length} untyped: ${[...new Set(untyped.map(txt))].slice(0, 5).join(' / ')}`);
  // P3 real grids
  const cardRuns = [];
  all('*').forEach((p) => { const k = [...p.children].filter(vis); if (k.length < 4 || p.closest('nav, table, thead, tbody, select, ul[role=listbox], svg, header')) return;
    const sig = (e) => e.tagName + '|' + e.className; const s0 = sig(k[0]); const same = k.filter((c) => sig(c) === s0 && c.querySelector('a, button') && c.getBoundingClientRect().height > 48);
    if (same.length >= 4 && same.length >= k.length * 0.8) cardRuns.push(same.length); });
  R.m.cardRuns = cardRuns.length; R.m.cardsInRuns = cardRuns.reduce((a, b) => a + b, 0);
  if (cardRuns.length) fail(3, `${cardRuns.length} repeated card lists (${R.m.cardsInRuns} cards) not drawn as tables`);
  // a phone list (DataTable's table.list below 768 px, or in a narrow side panel) draws each row as a card: it is checked by card rules, not grid rules
  const isCards = (t) => w.getComputedStyle(t).display !== 'table';
  const allTables = all('table'); const cardTables = allTables.filter(isCards); const tables = allTables.filter((t) => !isCards(t));
  R.m.tables = allTables.length; R.m.cardTables = cardTables.length; let unbordered = 0, numLeft = 0, badRow = 0, noSticky = 0, greyEmpty = 0;
  tables.forEach((t) => { const tds = [...t.querySelectorAll('td')].slice(0, 60);
    tds.forEach((c) => { const s = w.getComputedStyle(c); const has = (el, x) => !!el && parseFloat(w.getComputedStyle(el)['border' + x + 'Width']) > 0;
      // a side is drawn if the cell, its neighbour or the table's frame draws it: what the eye sees, not which element owns the line
      const row = c.parentElement, i = [...row.children].indexOf(c), frame = (x) => has(t, x) || has(t.parentElement, x);
      const above = row.previousElementSibling || (row.parentElement.previousElementSibling && row.parentElement.previousElementSibling.lastElementChild);
      const below = row.nextElementSibling;
      const sides = [has(c, 'Top') || (above ? has(above.children[i], 'Bottom') : frame('Top')),
        has(c, 'Right') || (c.nextElementSibling ? has(c.nextElementSibling, 'Left') : frame('Right')),
        has(c, 'Bottom') || (below ? has(below.children[i], 'Top') : frame('Bottom')),
        has(c, 'Left') || (c.previousElementSibling ? has(c.previousElementSibling, 'Right') : frame('Left'))].filter(Boolean).length; if (sides < 4) unbordered++;
      const t2 = txt(c); if (/^[₹\-−]?\s?[\d,.]+\s?%?$/.test(t2) && s.textAlign !== 'right' && s.textAlign !== 'end' && !t.hasAttribute('data-calendar')) numLeft++;
      const bg = s.backgroundColor; if (!t2 && !c.querySelector('input,button,a,svg') && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'rgb(255, 255, 255)') greyEmpty++; });
    [...t.querySelectorAll('tbody tr')].slice(0, 20).forEach((r) => { const h = r.getBoundingClientRect().height; if (h > 44 && !r.querySelector('td:nth-child(1) br, td div div')) badRow++; });
    const th = t.querySelector('th'); if (th && t.querySelectorAll('tbody tr').length > 12 && !/sticky/.test(w.getComputedStyle(th).position + w.getComputedStyle(th.parentElement).position + w.getComputedStyle(t.tHead || th).position)) noSticky++; });
  const cut = tables.filter((t) => { let e = t.parentElement; while (e && e !== main) { if (e.scrollWidth > e.clientWidth + 2 && /auto|scroll|hidden/.test(w.getComputedStyle(e).overflowX)) return true; e = e.parentElement; } return false; }).length; R.m.tablesCut = cut; if (cut) fail(3, `${cut} tables cut off sideways (columns hidden)`);
  // a table is a grid only if its content keeps to its columns (Nimish, 10 Dec, live Assessments: "this isn't even a table"): a group row's
  // numbers sit in their columns, not in a line of text across several; no value is cut off in its cell; a short value (a date, a kind) never wraps
  let groupOff = 0, cutText = 0, wrapped = 0;
  // the lines its words take: text only (an icon beside the words is not a second line), tops within half a line counted as one
  const lines = (el) => { const tw = d.createTreeWalker(el, 4); const tops = []; let n; while ((n = tw.nextNode())) { if (!n.textContent.trim()) continue; const rg = d.createRange(); rg.selectNodeContents(n); for (const r of rg.getClientRects()) if (r.width > 0) tops.push(r.top); }
    tops.sort((a, b) => a - b); let k = 0, last = -1e9; for (const y of tops) { if (y - last > 8) k++; last = y; } return k; };
  tables.forEach((t) => [...t.querySelectorAll('tbody tr')].filter(vis).slice(0, 40).forEach((r) => [...r.children].filter(vis).forEach((c) => {
    const text = txt(c);
    if ((c.colSpan || 1) >= 3 && (text.match(/\d[\d,]*/g) || []).length >= 2) groupOff++;
    if ([c, ...c.querySelectorAll('*')].some((e) => e.scrollWidth > e.clientWidth + 1 && /hidden|clip/.test(w.getComputedStyle(e).overflowX) && txt(e))) cutText++;
    if ((c.colSpan || 1) === 1 && text && text.length <= 24 && !c.querySelector('br, input, select, textarea') && lines(c) > 1) wrapped++;
  })));
  Object.assign(R.m, { groupRowsOffGrid: groupOff, cellsCut: cutText, shortValuesWrapped: wrapped });
  if (groupOff) fail(3, `${groupOff} group rows with numbers across columns, not in them`);
  if (cutText) fail(3, `${cutText} cells with their words cut off`);
  if (wrapped) fail(3, `${wrapped} short values wrapped onto two lines`);
  // card rules: nothing cut off sideways, every tap target a thumb's size, values standing on the card's columns (the same few left edges in every card)
  let cardCut = 0, cardSmall = 0, cardOffGrid = 0;
  cardTables.forEach((t) => { const box = (t.closest('.data-table') || t.parentElement).getBoundingClientRect(); const edges = new Set();
    [...t.querySelectorAll('tbody tr:not(.under)')].filter(vis).slice(0, 20).forEach((r) => { const rr = r.getBoundingClientRect();
      if (rr.right > Math.min(box.right, VW) + 1 || [...r.children].some((c) => vis(c) && c.scrollWidth > c.clientWidth + 2)) cardCut++;
      [...r.querySelectorAll('a, button, select, [role=button]')].filter(vis).forEach((e) => { if (e.getBoundingClientRect().height < 44) cardSmall++; });
      [...r.querySelectorAll('input[type=checkbox], input[type=radio]')].filter(vis).forEach((e) => { const q = (e.closest('label') || e).getBoundingClientRect(); if (q.height < 24 || q.width < 24) cardSmall++; });
      [...r.children].filter((c) => vis(c) && c !== r.firstElementChild && !c.matches('.state, .act, .pick') && txt(c)).forEach((c) => edges.add(Math.round(c.getBoundingClientRect().left - rr.left))); });
    if (edges.size > 2) cardOffGrid++; });
  Object.assign(R.m, { cardsCut: cardCut, cardSmallTargets: cardSmall, cardTablesOffGrid: cardOffGrid });
  if (cardCut) fail(3, `${cardCut} phone cards cut off sideways`); if (cardSmall) fail(3, `${cardSmall} targets in phone cards under 44 px`);
  if (cardOffGrid) fail(3, `${cardOffGrid} phone card lists with values off the card's columns`);
  // a number, a date or a heading reads on one line; a value never spills out of its cell (Nimish 10 Dec: wrapped dates and amounts on live)
  const lines = (c) => { const rg = d.createRange(); rg.selectNodeContents(c); const tops = new Set(); [...rg.getClientRects()].forEach((q) => { if (q.width > 1) tops.add(Math.round(q.top / 4)); }); return tops.size; };
  const NUMDATE = /^([₹\-−+]?\s?[\d,.]+\s?(%|h|m|min|days?|kg|pcs)?|(\d{1,2}\s)?(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(\s\d{1,4})?(\s\d{4})?|\d{1,2}[\/-]\d{1,2}([\/-]\d{2,4})?|\d{1,2}:\d{2}(\s?[ap]m)?|(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s\d{1,2}(\s\w+)?)$/i;
  let wrapped = 0, spilled = 0, freeRows = 0, roomy = 0; const wrapEg = [];
  tables.forEach((t) => {
    const heads = [...t.querySelectorAll('thead th')].filter(vis); const cols = heads.length || (t.rows[0] ? t.rows[0].cells.length : 0);
    [...heads, ...[...t.querySelectorAll('tbody td')].filter(vis).slice(0, 400)].forEach((c) => { const tx = txt(c);
      if (!tx || c.querySelector('br, div, p, ul, svg, progress, meter')) return;
      if ((c.tagName === 'TH' || NUMDATE.test(tx)) && lines(c) > 1) { wrapped++; if (wrapEg.length < 3) wrapEg.push(tx.slice(0, 24)); }
      if (c.scrollWidth > c.clientWidth + 1 && w.getComputedStyle(c).overflowX === 'visible') spilled++; });
    // a group or summary row keeps its values in the table's columns, never as one sentence across the table
    [...t.querySelectorAll('tbody tr:not(.under)')].filter(vis).forEach((r) => { const wide = [...r.cells].find((c) => c.colSpan >= Math.max(3, cols * 0.6));
      if (wide && (txt(wide).match(/\d+/g) || []).length >= 2 && !wide.querySelector('table')) freeRows++; });
    // a table whose words wrap while the page leaves room beside it: give the columns the room
    const tr = t.getBoundingClientRect(), box = (t.closest('section, article, main') || main).getBoundingClientRect();
    const textWraps = [...t.querySelectorAll('tbody td')].filter(vis).slice(0, 200).filter((c) => !c.querySelector('br, div, p, ul') && txt(c) && lines(c) > 1).length;
    if (box.right - tr.right > Math.max(160, box.width * 0.2) && textWraps >= 3) roomy++; });
  // one list per view (Nimish 10 Dec): summaries are filter tags with counts over ONE full table of the thing, never more lists stacked wherever there is room
  const lists = allTables.filter((t) => t.querySelectorAll('tbody tr:not(.under)').length >= 5 && !t.closest('[role=dialog], .b-dpanel, details:not([open])'));
  R.m.listTables = lists.length; if (lists.length > 1) fail(6, `${lists.length} list tables on one view (summaries become filter tags over one full table)`);
  Object.assign(R.m, { wrappedCells: wrapped, spilledCells: spilled, freeTextRows: freeRows, crampedTables: roomy });
  if (wrapped) fail(3, `${wrapped} number, date or header cells wrap (${wrapEg.join(' / ')})`); if (spilled) fail(3, `${spilled} cells spill out of their column`);
  if (freeRows) fail(3, `${freeRows} group/summary rows hold values as text across the table, not in its columns`);
  if (roomy) fail(3, `${roomy} tables wrap their words while leaving empty space beside them`);
  Object.assign(R.m, { unborderedCells: unbordered, numbersLeft: numLeft, tallRows: badRow, tablesNoSticky: noSticky, greyEmptyCells: greyEmpty });
  if (unbordered) fail(3, `${unbordered} cells without a full border`); if (numLeft) fail(3, `${numLeft} numbers not right-aligned`);
  if (badRow) fail(3, `${badRow} rows taller than 44 px`); if (noSticky) fail(3, `${noSticky} long tables without a sticky header`);
  // P4 bulk
  // a list of the things themselves: the first data cell of the rows names a child, family, paper or staff member (a family's fee ledger names a child on a charge row and is not one, B5)
  const ENTITY = 'a[data-entity=child], a[data-entity=family], a[data-entity=staff], a[href*="/growth/"], a[href*="/fees/"], a[href*="/assessments/"]';
  const firstCell = (r) => [...r.children].find((c) => c.tagName === 'TD' && !c.classList.contains('pick'));
  const manyTables = allTables.filter((t) => { const rows = [...t.querySelectorAll('tbody tr:not(.under)')]; if (rows.length < 6) return false;
    const named = rows.slice(0, 12).filter((r) => { const c = firstCell(r); return c && c.querySelector(ENTITY); }).length; return named >= Math.min(rows.length, 12) / 2; });
  const noBulk = manyTables.filter((t) => !t.querySelector('input[type=checkbox]'));
  R.m.manyTables = manyTables.length; if (noBulk.length) fail(4, `${noBulk.length} lists of children/families/papers without select-many`);
  // P5 boxes sized to content
  const boxes = all('section, article, div').filter((b) => { const s = w.getComputedStyle(b); const r = b.getBoundingClientRect();
    const framed = parseFloat(s.borderTopWidth) > 0 || (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== w.getComputedStyle(b.parentElement).backgroundColor);
    return framed && (r.width > 200 && r.height > 120) && r.height < VH * 3 && !b.querySelector('table') && b !== main; });
  let sparse = [];
  boxes.forEach((b) => { const r = b.getBoundingClientRect(); let ink = 0;
    const area = (q) => Math.max(0, Math.min(q.right, r.right) - Math.max(q.left, r.left)) * Math.max(0, Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top));
    // ink = every line of text as laid out (text nodes, not their parents' boxes) + controls, pictures and filled shapes
    const tw = d.createTreeWalker(b, NodeFilter.SHOW_TEXT); let n; while ((n = tw.nextNode())) { if (!n.textContent.trim()) continue; const rg = d.createRange(); rg.selectNodeContents(n); [...rg.getClientRects()].forEach((q) => { ink += area(q); }); }
    [...b.querySelectorAll('button, input, select, svg, img, canvas, progress, meter')].filter(vis).forEach((e) => { if (!e.parentElement.closest('button') || e.tagName === 'BUTTON') ink += e.tagName === 'BUTTON' ? 0 : area(e.getBoundingClientRect()); });
    [...b.querySelectorAll('button')].filter(vis).forEach((e) => { ink += area(e.getBoundingClientRect()) * 0.5; });
    [...b.querySelectorAll('*')].filter((e) => vis(e) && e.children.length === 0 && !txt(e) && w.getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)').forEach((e) => { ink += area(e.getBoundingClientRect()); });
    const ratio = ink / (r.width * r.height);
    // what the eye calls an oversized box: lots of empty space below or beside the content, or almost no ink at all
    const kids = [...b.querySelectorAll('*')].filter(vis).map((e) => e.getBoundingClientRect()); const cs = w.getComputedStyle(b);
    const pad = (x) => parseFloat(cs['padding' + x]) || 0; const inH = r.height - pad('Top') - pad('Bottom'), inW = r.width - pad('Left') - pad('Right');
    const usedH = kids.length ? Math.max(...kids.map((q) => q.bottom)) - Math.min(...kids.map((q) => q.top)) : 0;
    const usedW = kids.length ? Math.max(...kids.map((q) => q.right)) - Math.min(...kids.map((q) => q.left)) : 0;
    if (ratio < 0.12 || usedH / inH < 0.7 || (inW > 400 && usedW / inW < 0.45)) sparse.push(`${Math.round(ratio * 100)}% ink, ${Math.round(100 * usedH / inH)}% height used, ${Math.round(100 * usedW / inW)}% width used`); });
  const strips = all('*').filter((p) => { const k = [...p.children].filter(vis); if (k.length < 3 || k.length > 6) return false; const ws = k.map((c) => Math.round(c.getBoundingClientRect().width));
    // a strip sits side by side: cells stacked down the page (phone cards, a weekday list) are not one (B3)
    const tops = k.map((c) => c.getBoundingClientRect().top); const row = Math.max(...tops) - Math.min(...tops) <= 4;
    const eq = row && Math.max(...ws) - Math.min(...ws) <= 4 && ws[0] > 160; return eq && k.every((c) => txt(c).split(' ').length <= 8 && /\d/.test(txt(c))) && p.getBoundingClientRect().width > VW * 0.6; });
  R.m.sparseBoxes = sparse.length; R.m.equalStrips = strips.length;
  if (sparse.length) fail(5, `${sparse.length} oversized boxes (${sparse[0]})`); if (strips.length) fail(5, `${strips.length} full-width strips of equal cells`);
  // P6 rich with structure
  const H = d.documentElement.scrollHeight; R.m.screens = +(H / VH).toFixed(1);
  const breaks = all('h2, h3, [role=tab], details > summary').map((e) => e.getBoundingClientRect().top + w.scrollY).sort((a, b) => a - b);
  // a list that labels itself (phone cards, or a table whose header stays on screen) is structure, so its length is not an unbroken stretch
  const sticky = (t) => { const th = t.querySelector('th'); return !!th && /sticky/.test(w.getComputedStyle(th).position + w.getComputedStyle(th.parentElement).position + w.getComputedStyle(t.tHead || th).position); };
  const spans = allTables.filter((t) => isCards(t) || sticky(t)).map((t) => { const r = t.getBoundingClientRect(); return [r.top + w.scrollY, r.bottom + w.scrollY]; });
  const bare = (a, b) => spans.reduce((x, [s0, s1]) => x - Math.max(0, Math.min(b, s1) - Math.max(a, s0)), b - a);
  let gap = 0, last = 0; [...breaks, H].forEach((y) => { gap = Math.max(gap, bare(last, y)); last = y; }); R.m.longestUnbrokenScreens = +(gap / VH).toFixed(1);
  if (gap > VH * 1.5) fail(6, `${R.m.longestUnbrokenScreens} screens without a heading or tab`);
  // a page is at most 2.5 screens on a laptop and 4 on a phone, measured with its first group opened (opening a group is how a page grows),
  // with no exemption for lists: a long list is filtered by its tags, never scrolled (Nimish 10 Dec: "rules around length of scroll")
  const fold = main.querySelector('details:not([open])'); if (fold) fold.open = true;
  const tall = d.documentElement.scrollHeight / VH; if (fold) fold.open = false;
  R.m.screensOpened = +tall.toFixed(1); const cap = VW >= 768 ? 2.5 : 4;
  if (tall > cap) fail(6, `page is ${R.m.screensOpened} screens long (cap ${cap})`);
  const links = all('a'); const bands = {}; links.forEach((a) => { const b = Math.floor((a.getBoundingClientRect().top + w.scrollY) / VH); bands[b] = (bands[b] || 0) + 1; });
  R.m.links = links.length; R.m.maxLinksPerScreen = Math.max(0, ...Object.values(bands)); if (R.m.maxLinksPerScreen > 40) fail(6, `${R.m.maxLinksPerScreen} links in one screen`);
  // P7 wayfinding
  const crumb = d.querySelector('[data-crumbs], nav[aria-label="Where you are"], [data-trail]'); R.m.crumb = !!crumb;
  // the lit menu link the eye sees (the bottom bar on a phone, where the rail is hidden), named by its accessible name: a hidden link's text runs its words together
  const curs = [...d.querySelectorAll('[aria-current=page]')].filter((e) => !main.contains(e) || main === d.body); const cur = curs.find(vis) || curs[0];
  const curName = cur ? (cur.getAttribute('aria-label') || txt(cur) || cur.textContent.replace(/\s+/g, ' ').trim()) : ''; R.m.menuLabel = curName;
  if (!crumb && route.split('/').filter(Boolean).length > 1) fail(7, 'no breadcrumb');
  if (cur && R.h1 && curName.toLowerCase() !== R.h1.toLowerCase() && route.split('/').filter(Boolean).length === 1) fail(7, `menu "${curName}" vs title "${R.h1}"`);
  // P10 explained in place
  const TERMS = /\b(secure|practising|rubric|home assessment|class paper|sign off|answers to judge|skill set|objective|exchange|claim|place|fee band|booking window|part of a paper)\b/i;
  const tips = all('[data-tip], [aria-describedby], abbr[title], .info, [title]').length; R.m.tips = tips; R.m.termsShown = TERMS.test(txt(main));
  if (R.m.termsShown && !tips) fail(10, 'school terms shown, no tips');
  // P11 colour
  const fills = new Set(); all('*').filter((e) => !e.closest('[data-action], [hidden]')).forEach((e) => { const bg = w.getComputedStyle(e).backgroundColor; if (bg && bg !== 'rgba(0, 0, 0, 0)' && !/^rgb\((25[0-5]|24\d), (25[0-5]|24\d), (25[0-5]|24\d)\)$/.test(bg)) fills.add(bg); });
  R.m.fillColours = fills.size; if (fills.size > 12) fail(11, `${fills.size} different fill colours`);
  const tinted = all('tbody tr').filter((r) => { const bg = w.getComputedStyle(r).backgroundColor; return bg !== 'rgba(0, 0, 0, 0)' && bg !== 'rgb(255, 255, 255)'; }).length; R.m.tintedRows = tinted; if (tinted) fail(11, `${tinted} tinted rows`);
  // P12 words
  const T = txt(main); const plural = T.match(/\b1 (parents|children|papers|classes|families|answers|days|lessons|topics|questions|notes|skills)\b/g) || [];
  // NaN is matched by case and as a word: "consonant" holds "nan" (B6)
  const banned = [...(T.match(/payment gateway|taxonomy|\brung\b|\bundefined\b|\bnull\b|\[object/gi) || []), ...(T.match(/\bNaN\b/g) || [])];
  const glued = T.match(/\d₹/g) || [];
  if (plural.length) fail(12, `plural: ${[...new Set(plural)].join(', ')}`); if (banned.length) fail(12, `internal words: ${[...new Set(banned)].join(', ')}`); if (glued.length) fail(12, `count glued to ₹ (${glued.length})`);
  // text cut at a box's edge (clipped or ellipsed) hides words: a box is as wide as its words, or its words wrap
  const clipped = all('*').filter((e) => { if (!e.childNodes.length || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return false;
    const s = w.getComputedStyle(e); return /hidden|clip/.test(s.overflowX + s.overflow) && e.scrollWidth > e.clientWidth + 1 && !e.closest('.sr-only, [aria-hidden=true]'); });
  R.m.clippedText = clipped.length; if (clipped.length) fail(13, `${clipped.length} texts cut off at a box edge (${clipped.slice(0, 2).map((e) => txt(e).slice(0, 20)).join(' / ')})`);
  // P13 targets + sideways scroll
  const small = all('a, button, input, select, [role=button], [role=tab]').filter((e) => { const r = e.getBoundingClientRect(); return (r.width < 24 || r.height < 24) && !e.closest('p, td, th') && !(e.tagName === 'A' && w.getComputedStyle(e).display === 'inline') ; });
  R.m.smallTargets = small.length; if (small.length) fail(13, `${small.length} targets under 24 px`);
  R.m.sideways = d.documentElement.scrollWidth > VW + 1; if (R.m.sideways) fail(13, 'page scrolls sideways');
  // P9 speed (this load)
  const nav = w.performance.getEntriesByType('navigation')[0]; if (nav) { R.m.serverMs = Math.round(nav.responseStart - nav.requestStart); R.m.loadMs = Math.round(nav.loadEventEnd || nav.duration); }
  R.passed = 14 - Object.keys(R.fails).length - 2; // P8, P14 not measured on live (scripted walk / CI)
  return R;
};
// Runner: load each route in a same-origin iframe of the given width, probe it, keep results in sessionStorage.
window.__uxRun = async function (routes, width = 1440, wait = 2500) {
  const out = JSON.parse(sessionStorage.getItem('ux' + width) || '[]');
  for (const r of routes) {
    const f = document.createElement('iframe'); f.style.cssText = `position:fixed;left:0;top:0;width:${width}px;height:900px;z-index:99999;background:#fff;border:0`;
    document.body.appendChild(f); const t0 = performance.now(); f.src = r;
    await new Promise((ok) => { f.onload = ok; setTimeout(ok, 30000); });
    await new Promise((ok) => setTimeout(ok, wait));
    try { const res = window.__uxProbe(f.contentWindow, r); res.wallMs = Math.round(performance.now() - t0 - wait); res.width = width;
      res.hrefs = [...new Set([...f.contentDocument.querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute('href').split('?')[0]))].slice(0, 400);
      out.push(res); } catch (e) { out.push({ route: r, error: String(e).slice(0, 200), width }); }
    f.remove();
  }
  sessionStorage.setItem('ux' + width, JSON.stringify(out));
  return out.slice(-routes.length).map((x) => `${x.route} ${x.error ? 'ERR ' + x.error : x.passed + '/12 ' + Object.keys(x.fails).join(',') + ' ' + (x.wallMs) + 'ms'}`).join('\n');
};
'probe loaded';
