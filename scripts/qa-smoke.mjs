// End-to-end QA smoke test against a running app: `npm run dev` + `npm run worker`, seeded DB.
// Usage: npm run qa:smoke   (QA_BASE_URL overrides http://localhost:3000)
// It logs in as the seed users and creates a few "qa-*.example.com" orders in the dev database.
// Checks: auth, validation envelope, idempotency, tenant isolation, CSRF, headers, worker
// outcomes and single-claim audit trail, admin filters/pagination/retry, logout revocation.
const BASE = process.env.QA_BASE_URL ?? "http://localhost:3000";
const results = [];
const check = (id, name, ok, detail = "") => {
  results.push({ id, name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${id}  ${name}${detail ? "  — " + detail : ""}`);
};

async function call(path, { method = "GET", body, cookie, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    redirect: "manual",
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(method !== "GET" ? { origin: BASE } : {}),
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: res.status, json, headers: res.headers, text };
}

async function login(email, password = "Password123!") {
  const r = await call("/api/auth/login", { method: "POST", body: { email, password } });
  const set = r.headers.get("set-cookie") ?? "";
  return { ...r, cookie: set.split(";")[0] };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- Auth ---
const bad = await login("alice@acme.test", "wrong-password");
check(
  "A1",
  "wrong password → 401 INVALID_CREDENTIALS envelope",
  bad.status === 401 && bad.json?.error?.code === "INVALID_CREDENTIALS",
  `${bad.status} ${bad.json?.error?.code}`,
);
const unknown = await login("nobody@acme.test", "wrong-password");
check(
  "A2",
  "unknown email gives the same error as wrong password",
  unknown.status === 401 && unknown.json?.error?.code === bad.json?.error?.code,
);
const alice = await login("alice@acme.test");
check(
  "A3",
  "customer login → 200 + httpOnly SameSite cookie",
  alice.status === 200 &&
    /httponly/i.test(alice.headers.get("set-cookie") ?? "") &&
    /samesite=lax/i.test(alice.headers.get("set-cookie") ?? ""),
);
const bob = await login("bob@globex.test");
const admin = await login("admin@mailbox.test");
check("A4", "admin login → role ADMIN", admin.json?.user?.role === "ADMIN");
const anon = await call("/api/orders");
check(
  "A5",
  "no session → 401 envelope",
  anon.status === 401 && anon.json?.error?.code === "UNAUTHORIZED",
  `${anon.status} ${anon.json?.error?.code}`,
);
const page = await call("/orders");
check(
  "A6",
  "no session on a page → redirect to /login",
  [302, 303, 307, 308].includes(page.status) &&
    (page.headers.get("location") ?? "").includes("/login"),
  `${page.status} ${page.headers.get("location")}`,
);

// --- Validation ---
const key = () => `qa-${crypto.randomUUID()}`;
const v1 = await call("/api/orders", {
  method: "POST",
  cookie: alice.cookie,
  headers: { "idempotency-key": key() },
  body: { domain: "not a domain", provider: "google", mailboxCount: 0 },
});
check(
  "V1",
  "invalid domain + count 0 → 400 with field details",
  v1.status === 400 && v1.json?.error?.code === "VALIDATION_ERROR" && !!v1.json?.error?.details,
  JSON.stringify(v1.json?.error?.details ?? {}).slice(0, 120),
);
const v2 = await call("/api/orders", {
  method: "POST",
  cookie: alice.cookie,
  headers: { "idempotency-key": key() },
  body: { domain: "acme.io", provider: "yahoo", mailboxCount: 51 },
});
check("V2", "provider 'yahoo' + count 51 → 400", v2.status === 400);
const v3 = await call("/api/orders", {
  method: "POST",
  cookie: alice.cookie,
  body: { domain: "acme.io", provider: "google", mailboxCount: 2 },
});
check("V3", "missing Idempotency-Key → 400", v3.status === 400, v3.json?.error?.message);
const v4 = await call("/api/orders", {
  method: "POST",
  cookie: alice.cookie,
  headers: { "idempotency-key": key() },
  body: { domain: "acme.io", provider: "google", mailboxCount: 2, status: "ACTIVE" },
});
check("V4", "extra field (status) is rejected → 400", v4.status === 400);
const v5 = await call("/api/orders", {
  method: "POST",
  cookie: alice.cookie,
  headers: { "idempotency-key": key(), "content-type": "application/json" },
  body: undefined,
});
check(
  "V5",
  "empty body → 400 envelope, no stack trace",
  v5.status === 400 && !/at \w+ \(/.test(v5.text),
);

// --- Idempotency ---
const k = key();
const body = { domain: "qa-idem.example.com", provider: "google", mailboxCount: 2 };
const c1 = await call("/api/orders", {
  method: "POST",
  cookie: alice.cookie,
  headers: { "idempotency-key": k },
  body,
});
const c2 = await call("/api/orders", {
  method: "POST",
  cookie: alice.cookie,
  headers: { "idempotency-key": k },
  body,
});
check(
  "I1",
  "first create → 201",
  c1.status === 201,
  c1.json?.order?.id ?? JSON.stringify(c1.json).slice(0, 100),
);
check(
  "I2",
  "same key + same body → 200, same order, Idempotent-Replayed",
  c2.status === 200 &&
    c2.json?.order?.id === c1.json?.order?.id &&
    c2.headers.get("idempotent-replayed") === "true",
);
const c3 = await call("/api/orders", {
  method: "POST",
  cookie: alice.cookie,
  headers: { "idempotency-key": k },
  body: { ...body, mailboxCount: 3 },
});
check(
  "I3",
  "same key + different body → 409 IDEMPOTENCY_KEY_REUSED",
  c3.status === 409 && c3.json?.error?.code === "IDEMPOTENCY_KEY_REUSED",
  c3.json?.error?.code,
);
const k2 = key();
const burst = await Promise.all(
  Array.from({ length: 8 }, () =>
    call("/api/orders", {
      method: "POST",
      cookie: alice.cookie,
      headers: { "idempotency-key": k2 },
      body: { ...body, domain: "qa-burst.example.com" },
    }),
  ),
);
const ids = new Set(burst.map((r) => r.json?.order?.id));
check(
  "I4",
  "8 parallel identical POSTs → exactly 1 order",
  ids.size === 1 && burst.filter((r) => r.status === 201).length === 1,
  `statuses ${burst.map((r) => r.status).join(",")}`,
);
const adminCreate = await call("/api/orders", {
  method: "POST",
  cookie: admin.cookie,
  headers: { "idempotency-key": key() },
  body,
});
check(
  "I5",
  "admin cannot place customer orders → 403",
  adminCreate.status === 403,
  `${adminCreate.status}`,
);

// --- Isolation / authorization ---
const aliceOrderId = c1.json?.order?.id;
const bobReads = await call(`/api/orders/${aliceOrderId}`, { cookie: bob.cookie });
check(
  "S1",
  "Bob reads Alice's order → 404 (not 403)",
  bobReads.status === 404,
  `${bobReads.status}`,
);
const bobPage = await call(`/orders/${aliceOrderId}`, { cookie: bob.cookie });
check("S2", "Bob opens Alice's order page → 404", bobPage.status === 404, `${bobPage.status}`);
const bobList = await call("/api/orders?pageSize=50", { cookie: bob.cookie });
check(
  "S3",
  "Bob's list contains none of Alice's orders",
  bobList.status === 200 && !(bobList.json?.items ?? []).some((o) => o.id === aliceOrderId),
  `${bobList.json?.items?.length} items`,
);
const custAdminApi = await call("/api/admin/orders", { cookie: alice.cookie });
check("S4", "customer → admin API → 403", custAdminApi.status === 403, `${custAdminApi.status}`);
const custAdminPage = await call("/admin/orders", { cookie: alice.cookie });
check(
  "S5",
  "customer → /admin/orders page → 404",
  custAdminPage.status === 404,
  `${custAdminPage.status}`,
);
const custRetry = await call(`/api/admin/orders/${aliceOrderId}/retry`, {
  method: "POST",
  cookie: alice.cookie,
});
check("S6", "customer → retry API → 403", custRetry.status === 403, `${custRetry.status}`);
const forged = await call("/api/orders", {
  method: "POST",
  cookie: alice.cookie,
  headers: { origin: "https://evil.example", "idempotency-key": key() },
  body,
});
check(
  "S7",
  "forged Origin on POST → 403 CSRF_REJECTED",
  forged.status === 403 && forged.json?.error?.code === "CSRF_REJECTED",
  forged.json?.error?.code,
);
const garbage = await call("/api/orders/not-a-uuid", { cookie: alice.cookie });
check("S8", "malformed order id → 404", garbage.status === 404);
const detail = await call(`/api/orders/${aliceOrderId}`, { cookie: alice.cookie });
const leaked = ["requestHash", "lockedBy", "leaseExpiresAt", "passwordHash"].filter((f) =>
  detail.text.includes(f),
);
check("S9", "order DTO leaks no internal fields", leaked.length === 0, leaked.join(","));
const hdr = await call("/login");
check(
  "S10",
  "security headers on pages (CSP nonce, frame-ancestors, nosniff)",
  /nonce-/.test(hdr.headers.get("content-security-policy") ?? "") &&
    /frame-ancestors 'none'/.test(hdr.headers.get("content-security-policy") ?? "") &&
    hdr.headers.get("x-content-type-options") === "nosniff",
);

// --- Worker: wait for the new orders to finish ---
const waitFinal = async (id, cookie, timeoutMs = 90_000) => {
  const t0 = Date.now();
  let seen = new Set();
  while (Date.now() - t0 < timeoutMs) {
    const r = await call(`/api/orders/${id}`, { cookie });
    const s = r.json?.order?.status;
    seen.add(s);
    if (s === "ACTIVE" || s === "FAILED") return { order: r.json.order, seen: [...seen] };
    await sleep(1000);
  }
  return { order: undefined, seen: [...seen] };
};

// Several orders so we very likely get at least one ACTIVE and one FAILED (20% per mailbox).
const batch = [];
for (const [domain, provider, n] of [
  ["qa-one.example.com", "google", 1],
  ["qa-two.example.com", "microsoft", 2],
  ["qa-six.example.com", "google", 6],
  ["qa-ten.example.com", "microsoft", 10],
]) {
  const r = await call("/api/orders", {
    method: "POST",
    cookie: alice.cookie,
    headers: { "idempotency-key": key() },
    body: { domain, provider, mailboxCount: n },
  });
  batch.push(r.json.order.id);
}
const finals = await Promise.all([aliceOrderId, ...batch].map((id) => waitFinal(id, alice.cookie)));
check(
  "W1",
  "worker finishes every new order (ACTIVE or FAILED)",
  finals.every((f) => f.order),
  finals.map((f) => f.order?.status ?? "timeout").join(","),
);
for (const f of finals.filter((f) => f.order)) {
  const o = f.order;
  const consistent =
    o.status === "ACTIVE"
      ? o.mailboxes.every((m) => m.status === "ACTIVE")
      : o.mailboxes.some((m) => m.status === "FAILED");
  if (!consistent) check("W2", `order status matches mailboxes (${o.domain})`, false);
  const path = o.audit.map((a) => `${a.from ?? "∅"}→${a.to}`).join(" ");
  const claims = o.audit.filter((a) => a.from === "PENDING" && a.to === "PROVISIONING").length;
  if (claims !== 1) check("W3", `exactly one claim per attempt (${o.domain})`, false, path);
}
check(
  "W2",
  "order status is consistent with its mailboxes",
  !results.some((r) => r.id === "W2" && !r.ok),
);
check(
  "W3",
  "each order claimed exactly once (audit: one PENDING→PROVISIONING)",
  !results.some((r) => r.id === "W3" && !r.ok),
);
const anyActive = finals.find((f) => f.order?.status === "ACTIVE");
const anyFailed = finals.find((f) => f.order?.status === "FAILED");
check(
  "W4",
  "saw at least one ACTIVE and one FAILED order",
  !!anyActive && !!anyFailed,
  `active=${!!anyActive} failed=${!!anyFailed}`,
);
const custView = finals[0].order?.audit?.map((a) => a.actor) ?? [];
check(
  "W5",
  "customer sees friendly actor labels, no worker ids",
  custView.length > 0 && !custView.some((a) => /:\d+:/.test(JSON.stringify(a))),
  JSON.stringify(custView).slice(0, 120),
);

// --- Admin: filter, pagination, retry ---
const failedList = await call("/api/admin/orders?status=FAILED&pageSize=5", {
  cookie: admin.cookie,
});
check(
  "D1",
  "admin list filters by status",
  failedList.status === 200 && failedList.json.items.every((o) => o.status === "FAILED"),
  `${failedList.json?.total ?? failedList.json?.items?.length} failed`,
);
const msList = await call("/api/admin/orders?provider=microsoft&pageSize=5", {
  cookie: admin.cookie,
});
check(
  "D2",
  "admin list filters by provider",
  msList.status === 200 && msList.json.items.every((o) => o.provider === "MICROSOFT"),
);
const p1 = await call("/api/admin/orders?pageSize=5&page=1", { cookie: admin.cookie });
const p2 = await call("/api/admin/orders?pageSize=5&page=2", { cookie: admin.cookie });
check(
  "D3",
  "pagination returns disjoint pages",
  p1.json.items.length === 5 &&
    p2.json.items.length > 0 &&
    !p2.json.items.some((o) => p1.json.items.some((x) => x.id === o.id)),
);
const allAdmin = await call("/api/admin/orders?pageSize=50", { cookie: admin.cookie });
check(
  "D4",
  "admin sees orders from more than one customer",
  new Set(allAdmin.json.items.map((o) => o.customer?.email)).size >= 2,
);
if (anyActive) {
  const r = await call(`/api/admin/orders/${anyActive.order.id}/retry`, {
    method: "POST",
    cookie: admin.cookie,
  });
  check(
    "D5",
    "retry an ACTIVE order → 409 INVALID_TRANSITION",
    r.status === 409 && r.json?.error?.code === "INVALID_TRANSITION",
    r.json?.error?.code,
  );
}
if (anyFailed) {
  const before = anyFailed.order.mailboxes
    .filter((m) => m.status === "ACTIVE")
    .map((m) => m.externalId ?? m.address);
  const [r1, r2] = await Promise.all([
    call(`/api/admin/orders/${anyFailed.order.id}/retry`, { method: "POST", cookie: admin.cookie }),
    call(`/api/admin/orders/${anyFailed.order.id}/retry`, { method: "POST", cookie: admin.cookie }),
  ]);
  check(
    "D6",
    "two simultaneous retries → one 200, one 409",
    [r1.status, r2.status].sort().join() === "200,409",
    `${r1.status},${r2.status}`,
  );
  const after = await waitFinal(anyFailed.order.id, admin.cookie);
  const keptActive = after.order?.mailboxes
    .filter((m) => before.includes(m.externalId ?? m.address))
    .every((m) => m.status === "ACTIVE");
  check(
    "D7",
    "retried order finishes; previously ACTIVE mailboxes untouched",
    !!after.order && keptActive,
    after.order?.status,
  );
  const audit = after.order?.audit ?? [];
  const retryEntry = audit.find((a) => a.from === "FAILED" && a.to === "PENDING");
  check(
    "D8",
    "audit log records the retry with the admin as actor",
    !!retryEntry && retryEntry.actorKind === "admin",
    JSON.stringify(retryEntry?.actor),
  );
}

// --- Logout ---
const out = await call("/api/auth/logout", { method: "POST", cookie: bob.cookie });
const afterOut = await call("/api/orders", { cookie: bob.cookie });
check(
  "L1",
  "logout revokes the session server-side (old cookie → 401)",
  out.status < 300 && afterOut.status === 401,
  `${out.status} then ${afterOut.status}`,
);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
