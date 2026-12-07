// The run's own Chatwoot (SO-class-desk, ADR 0150): the parent desk's tickets are tested against this, never a real Chatwoot.
// Started by playwright.config.ts as a webServer; the engine is given CHATWOOT_URL pointing here. In memory, one account, one
// inbox. It answers only the calls engine/adapters/chatwoot.py makes for the desk inbox, in Chatwoot's shapes as that file
// records them, and refuses a call without the run's token. A spec sets the chats with `POST /__test/state` and reads what
// the engine did with `GET /__test/calls`. Every name, number and word in it is made up by the spec that sets it.
//
//   node tests/fake-chatwoot.mjs            (port from CHATWOOT_PORT, token from CHATWOOT_TOKEN)
//
// State: { conversations: [chat], messages: { "<id>": [message] } } where a chat is as Chatwoot lists it (id, labels, status,
// inbox_id, can_reply, timestamp, last_non_activity_message, meta.sender{name, phone_number}).
import { createServer } from "node:http";

const PORT = Number(process.env.CHATWOOT_PORT ?? 8935);
const TOKEN = process.env.CHATWOOT_TOKEN ?? "";
const PAGE = 25;

let convs = new Map();
let msgs = new Map();
let calls = [];
let nextMessage = 1_000_000;

const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};
const read = (req) =>
  new Promise((ok) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      try {
        ok(b ? JSON.parse(b) : {});
      } catch {
        ok({});
      }
    });
  });

function setState(s) {
  convs = new Map((s.conversations ?? []).map((c) => [Number(c.id), structuredClone(c)]));
  msgs = new Map(Object.entries(s.messages ?? {}).map(([k, v]) => [Number(k), structuredClone(v)]));
  calls = [];
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  const path = url.pathname;
  if (path === "/__test/health") return send(res, 200, { ok: true });
  if (path === "/__test/state" && req.method === "POST") {
    setState(await read(req));
    return send(res, 200, { ok: true });
  }
  if (path === "/__test/calls") return send(res, 200, calls);
  if (path === "/__test/conversations") return send(res, 200, [...convs.values()]);

  const m = /^\/api\/v1\/accounts\/(\d+)(\/.*)$/.exec(path);
  if (!m) return send(res, 404, { error: "not found" });
  if (!TOKEN || req.headers["api_access_token"] !== TOKEN) return send(res, 401, { error: "unauthorized" });
  const rest = m[2];
  const body = req.method === "POST" ? await read(req) : {};
  calls.push({ method: req.method, path: rest, query: Object.fromEntries(url.searchParams), body });

  if (rest === "/conversations" && req.method === "GET") {
    const status = url.searchParams.get("status") ?? "open";
    const label = url.searchParams.get("labels[]");
    const page = Number(url.searchParams.get("page") ?? 1);
    const all = [...convs.values()]
      .filter((c) => status === "all" || c.status === status)
      .filter((c) => !label || (c.labels ?? []).includes(label))
      .sort((a, b) => b.id - a.id);
    const payload = all.slice((page - 1) * PAGE, page * PAGE);
    return send(res, 200, { data: { meta: { all_count: all.length }, payload } });
  }
  const one = /^\/conversations\/(\d+)(\/[a-z_]+)?$/.exec(rest);
  if (!one) return send(res, 404, { error: "not found" });
  const id = Number(one[1]);
  const c = convs.get(id);
  if (!c) return send(res, 404, { error: "not found" });
  const what = one[2] ?? "";
  if (what === "" && req.method === "GET") return send(res, 200, c);
  if (what === "/labels" && req.method === "GET") return send(res, 200, { payload: c.labels ?? [] });
  if (what === "/labels" && req.method === "POST") {
    c.labels = [...(body.labels ?? [])];
    return send(res, 200, { payload: c.labels });
  }
  if (what === "/messages" && req.method === "GET") return send(res, 200, { meta: { labels: c.labels ?? [] }, payload: msgs.get(id) ?? [] });
  if (what === "/messages" && req.method === "POST") {
    const made = {
      id: nextMessage++,
      content: body.content ?? "",
      message_type: 1,
      private: Boolean(body.private),
      created_at: Math.floor(Date.now() / 1000),
      sender_type: "User",
      sender: { name: "Desk" },
    };
    msgs.set(id, [...(msgs.get(id) ?? []), made]);
    if (!made.private) c.last_non_activity_message = made;
    return send(res, 200, made);
  }
  if (what === "/toggle_status" && req.method === "POST") {
    c.status = body.status;
    return send(res, 200, { payload: { success: true, current_status: c.status, conversation_id: id } });
  }
  return send(res, 404, { error: "not found" });
});

server.listen(PORT, "127.0.0.1", () => console.log(`fake chatwoot on ${PORT}`));
