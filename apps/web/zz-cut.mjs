import { createRequire } from "node:module"; const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
import fs from "fs";
const b = await chromium.launch(); const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
const ck = fs.readFileSync("/tmp/c","utf8").trim(); const [n,...v]=ck.split("=");
await c.addCookies([{ name:n, value:v.join("="), url:"http://localhost:3200" }]);
const p = await c.newPage(); await p.goto("http://localhost:3200"+process.argv[2]);
console.log(await p.evaluate(()=>[...document.querySelectorAll("table")].map(t=>{let e=t.parentElement;while(e&&e!==document.body){const s=getComputedStyle(e); if(/auto|scroll|hidden/.test(s.overflowX)&&e.scrollWidth>e.clientWidth+1) return (t.getAttribute("aria-label")||t.caption?.textContent||"")+" "+e.className+" "+e.scrollWidth+">"+e.clientWidth; e=e.parentElement;} return null}).filter(Boolean)));
await b.close();
