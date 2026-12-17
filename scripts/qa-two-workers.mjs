// "Running the worker twice must never process the same order twice", checked live.
// Start the app and TWO `npm run worker` processes, then: npm run qa:two-workers
// Creates 12 orders at once and checks every order was claimed exactly once, and by which worker.
const BASE = process.env.QA_BASE_URL ?? "http://localhost:3000";
const post = (path, body, cookie, key) =>
  fetch(BASE + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: BASE,
      ...(cookie ? { cookie } : {}),
      ...(key ? { "idempotency-key": key } : {}),
    },
    body: JSON.stringify(body),
  });
const login = async (email) =>
  (await post("/api/auth/login", { email, password: "Password123!" })).headers
    .get("set-cookie")
    .split(";")[0];

const alice = await login("alice@acme.test");
const admin = await login("admin@mailbox.test");
await new Promise((r) => setTimeout(r, 4000)); // let the second worker boot

const ids = await Promise.all(
  Array.from({ length: 12 }, async (_, i) => {
    const r = await post(
      "/api/orders",
      {
        domain: `two-workers-${i}.example.com`,
        provider: i % 2 ? "google" : "microsoft",
        mailboxCount: 3,
      },
      alice,
      crypto.randomUUID(),
    );
    return (await r.json()).order.id;
  }),
);

const final = new Map();
const t0 = Date.now();
while (final.size < ids.length && Date.now() - t0 < 180_000) {
  for (const id of ids) {
    if (final.has(id)) continue;
    const o = (
      await (await fetch(`${BASE}/api/orders/${id}`, { headers: { cookie: admin } })).json()
    ).order;
    if (o.status === "ACTIVE" || o.status === "FAILED") final.set(id, o);
  }
  await new Promise((r) => setTimeout(r, 1500));
}

const workers = new Map();
let bad = 0;
for (const o of final.values()) {
  const claims = o.audit.filter((a) => a.from === "PENDING" && a.to === "PROVISIONING");
  if (claims.length !== 1) bad++;
  const w = claims[0]?.actor ?? "?";
  workers.set(w, (workers.get(w) ?? 0) + 1);
}
console.log(`finished ${final.size}/${ids.length} orders; orders with ≠1 claim: ${bad}`);
console.log("claims per worker:", Object.fromEntries(workers));
process.exit(final.size === ids.length && bad === 0 && workers.size >= 2 ? 0 : 1);
