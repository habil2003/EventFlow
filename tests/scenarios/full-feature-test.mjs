// full-feature-test.mjs
// Comprehensive live E2E feature matrix for the manual test report. Drives the
// running dev server over HTTP + checks the real DB. Records PASS/FAIL per case
// and deletes every row it creates to return the DB to baseline.
// Run:  node tests/scenarios/full-feature-test.mjs   (dev server on :3000)

import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BASE = process.env.TARGET_URL || "http://localhost:3000";
const PASSWORD = "Full#Feature!2026";
const ADMIN_EMAIL = "habiltamang17@gmail.com";
const ADMIN_PASSWORD = "habil1234";
const SUFFIX = Date.now();

for (const line of readFileSync(join(REPO, ".env"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const require = createRequire(join(REPO, "_resolve.js"));
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const prisma = new PrismaClient();

const E = (p) => `full.${p.toLowerCase()}.${SUFFIX}@eventflow.test`;
const results = [];
let baseline = null;
const created = { users: [], events: [], tiers: [], tickets: [], txs: [], bookings: [], refunds: [] };

const COUNTED = ["User", "OrganizerProfile", "VendorProfile", "ServicePackage", "UserSocialEvent",
  "VendorBooking", "BookingAddOn", "PaymentTransaction", "Payout", "Refund",
  "TicketedEvent", "TicketTier", "TicketReservation", "TicketBooking", "Rating"];

function record(id, name, ok, detail) {
  results.push({ id, name, ok: !!ok, detail: detail ?? "" });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${id.padEnd(12)} ${name}  ${detail}`);
}

function cookiesFrom(res) {
  const headers = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  if (!headers.length && res.headers.get("set-cookie")) {
    for (const c of res.headers.get("set-cookie").split(/,(?=\s*[^;]+=)/)) headers.push(c);
  }
  const jar = {};
  for (const c of headers) {
    const [pair] = c.split(";");
    const eq = pair.indexOf("=");
    jar[pair.slice(0, eq).trim()] = pair.slice(eq + 1);
  }
  return jar;
}
const cookieHeader = (jar) => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ");

async function api(method, path, { body, jar } = {}) {
  const headers = { "content-type": "application/json" };
  if (jar && Object.keys(jar).length) headers.cookie = cookieHeader(jar);
  const res = await fetch(BASE + path, {
    method, headers, body: body ? JSON.stringify(body) : undefined, redirect: "manual",
  });
  let data = null;
  try { data = await res.json(); } catch {}
  const nc = cookiesFrom(res);
  if (jar && Object.keys(nc).length) Object.assign(jar, nc);
  return { status: res.status, data };
}

async function login(rawEmail, password = PASSWORD, jar = {}) {
  const c = await fetch(BASE + "/api/auth/csrf", { headers: { cookie: cookieHeader(jar) } });
  const { csrfToken } = await c.json();
  Object.assign(jar, cookiesFrom(c));
  const form = new URLSearchParams({ csrfToken, email: rawEmail, password, json: "true" });
  const res = await fetch(BASE + "/api/auth/callback/credentials", {
    method: "POST", redirect: "manual", headers: { cookie: cookieHeader(jar), "content-type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  Object.assign(jar, cookiesFrom(res));
  let body = null;
  try { body = await res.json(); } catch {}
  return { status: res.status, jar, body };
}

async function sessionRole(jar) {
  const s = await api("GET", "/api/auth/session", { jar });
  return s.data?.user?.role;
}

async function serverUp() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(BASE + "/", { signal: ctrl.signal });
    clearTimeout(t);
    return res.status === 200;
  } catch { return false; }
}

// Register a user; if emailVerified+approved given, promote in DB (labelled).
async function registerUser({ role, verified = false, approved = false, serviceType = "CATERING" }) {
  const payload = { name: `Full ${role}`, email: E(role), password: PASSWORD, role };
  if (role === "ORGANIZER") { payload.businessName = "Full Org LLC"; payload.businessType = "EVENT"; }
  if (role === "VENDOR") { payload.businessName = "Full Vendor Co"; payload.serviceType = serviceType; payload.location = "Kathmandu"; }
  const r = await api("POST", "/api/auth/register", { body: payload });
  const u = await prisma.user.findUnique({ where: { email: E(role) } });
  if (u) {
    created.users.push(u.id);
    if (verified) await prisma.user.update({ where: { id: u.id }, data: { emailVerified: new Date() } });
    if (approved) await prisma.user.update({ where: { id: u.id }, data: { status: "APPROVED" } });
  }
  return { status: r.status, user: u };
}

// Mint a HELD_IN_ESCROW ticket (event+tier+completed tx+ticket) in the DB and
// track every created row so cleanup restores baseline.
async function mintTicket(daysUntilEvent, price, userId) {
  const ev = await prisma.ticketedEvent.create({
    data: { organizerId: orgId, title: `R${daysUntilEvent}.${SUFFIX}`, description: "auto", eventDate: new Date(Date.now() + daysUntilEvent * 86400000), eventTime: "10:00", location: "Kathmandu", capacity: 10 },
  });
  created.events.push(ev.id);
  const tier = await prisma.ticketTier.create({ data: { eventId: ev.id, name: "GA", price, quantity: 5 } });
  created.tiers.push(tier.id);
  const txId = `FULL_TX_${randomBytes(6).toString("hex")}`;
  const tx = await prisma.paymentTransaction.create({
    data: { transactionId: txId, amount: price, amountInPaisa: price * 100, gateway: "KHALTI", paymentType: "TICKET_PURCHASE", status: "COMPLETED" },
  });
  created.txs.push(tx.id);
  const ticket = await prisma.ticketBooking.create({
    data: {
      userId, eventId: ev.id, tierId: tier.id, quantity: 1, totalAmount: price,
      ticketNumber: `TKT-FULL-${daysUntilEvent}-${SUFFIX}`, gateway: "KHALTI", transactionId: txId,
      qrCodeHash: randomBytes(32).toString("hex"), paymentStatus: "HELD_IN_ESCROW", paymentIntentId: tx.id,
    },
  });
  created.tickets.push(ticket.id);
  return { ev, tier, tx, ticket };
}

let orgId = null;

async function main() {
  if (!(await serverUp())) { console.log("SKIPPED — no server reachable."); return; }
  console.log(`Full-feature matrix base: ${BASE}\n`);

  baseline = {};
  for (const c of COUNTED) baseline[c] = await prisma[c].count();

  // ─── A. PUBLIC / DISCOVERY ───
  console.log("\n[A] PUBLIC / DISCOVERY");
  for (const [id, name, p] of [
    ["PUB-001", "GET /", "/"], ["PUB-002", "GET /events", "/events"], ["PUB-003", "GET /marketplace", "/marketplace"],
    ["PUB-004", "GET /about", "/about"], ["PUB-005", "GET /login", "/login"], ["PUB-006", "GET /signup", "/signup"],
  ]) {
    const r = await fetch(BASE + p, { redirect: "manual" });
    record(id, name, r.status === 200, `HTTP ${r.status}`);
  }
  for (const [id, name, p] of [
    ["PUB-010", "GET /api/public/stats", "/api/public/stats"], ["PUB-011", "GET /api/events", "/api/events"], ["PUB-012", "GET /api/vendors", "/api/vendors"],
  ]) {
    const r = await api("GET", p);
    record(id, name, r.status === 200, `HTTP ${r.status}`);
  }

  // ─── B. REGISTRATION MATRIX ───
  console.log("\n[B] REGISTRATION MATRIX");
  for (const role of ["USER", "ORGANIZER", "VENDOR"]) {
    const r = await registerUser({ role });
    record(`SIGN-0${role === "USER" ? 1 : role === "ORGANIZER" ? 2 : 3}`, `register ${role}`, r.status === 201, `HTTP ${r.status}`);
  }
  const dup = await api("POST", "/api/auth/register", { body: { name: "Dup", email: E("USER"), password: PASSWORD, role: "USER" } });
  record("SIGN-010", "duplicate email rejected", dup.status === 400, `HTTP ${dup.status}`);

  const badCases = [
    ["SIGN-004", "missing name", { email: E("x1"), password: PASSWORD, role: "USER" }],
    ["SIGN-005", "missing email", { name: "x", password: PASSWORD, role: "USER" }],
    ["SIGN-006", "missing password", { name: "x", email: E("x2"), role: "USER" }],
    ["SIGN-007", "missing role", { name: "x", email: E("x3"), password: PASSWORD }],
    ["SIGN-008", "empty payload", {}],
    ["SIGN-009", "invalid email format", { name: "x", email: "not-an-email", password: PASSWORD, role: "USER" }],
  ];
  for (const [id, name, body] of badCases) {
    const r = await api("POST", "/api/auth/register", { body });
    record(id, name, r.status === 400, `HTTP ${r.status} ${r.data?.error || ""}`.trim());
  }
  const adm = await api("POST", "/api/auth/register", { body: { name: "Hack", email: E("hackadmin"), password: PASSWORD, role: "ADMIN" } });
  record("SIGN-011", "role=ADMIN rejected (SEC-1)", adm.status === 400, `HTTP ${adm.status}`);
  const unk = await api("POST", "/api/auth/register", { body: { name: "Hack", email: E("unknown"), password: PASSWORD, role: "SUPERUSER" } });
  record("SIGN-012", "unknown role rejected", unk.status === 400, `HTTP ${unk.status}`);
  const orgNb = await api("POST", "/api/auth/register", { body: { name: "z", email: E("orgnb"), password: PASSWORD, role: "ORGANIZER" } });
  record("SIGN-013", "organizer missing business fields rejected", orgNb.status === 400, `HTTP ${orgNb.status}`);
  const venBad = await api("POST", "/api/auth/register", { body: { name: "z", email: E("venbad"), password: PASSWORD, role: "VENDOR", businessName: "b", location: "ktm", serviceType: "NOPE" } });
  record("SIGN-014", "vendor invalid serviceType rejected", venBad.status === 400, `HTTP ${venBad.status}`);

  // ─── C. EMAIL VERIFICATION MATRIX ───
  console.log("\n[C] EMAIL VERIFICATION");
  const verifyRole = async (role) => {
    const u = await prisma.user.findUnique({ where: { email: E(role) } });
    if (!u) return { status: null, user: null };
    const r = await api("POST", "/api/auth/verify-email", { body: { token: u.verificationToken } });
    return { status: r.status, user: await prisma.user.findUnique({ where: { email: E(role) } }) };
  };
  const vUser = await verifyRole("USER");
  record("VER-001", "verify USER → APPROVED", vUser.status === 200 && vUser.user?.status === "APPROVED", `HTTP ${vUser.status}; status=${vUser.user?.status}`);
  const vOrg = await verifyRole("ORGANIZER");
  record("VER-002", "verify ORGANIZER → PENDING", vOrg.status === 200 && vOrg.user?.status === "PENDING", `HTTP ${vOrg.status}; status=${vOrg.user?.status}`);
  const vVen = await verifyRole("VENDOR");
  record("VER-003", "verify VENDOR → PENDING", vVen.status === 200 && vVen.user?.status === "PENDING", `HTTP ${vVen.status}; status=${vVen.user?.status}`);
  const badTok = await api("POST", "/api/auth/verify-email", { body: { token: "bogus" } });
  record("VER-004", "invalid verification token rejected", [400, 404].includes(badTok.status), `HTTP ${badTok.status}`);
  const resend = await api("POST", "/api/auth/resend-verification", { body: { email: E("USER") } });
  record("VER-005", "resend verification for already-verified email rejected", resend.status === 400, `HTTP ${resend.status} (${resend.data?.error || ""})`);
  const regUnver = await api("POST", "/api/auth/register", { body: { name: "Unverified", email: E("unver"), password: PASSWORD, role: "USER" } });
  const unverU = await prisma.user.findUnique({ where: { email: E("unver") } });
  if (unverU) created.users.push(unverU.id);
  record("SIGN-015", "register unverified (for resend/login cases)", regUnver.status === 201, `HTTP ${regUnver.status}`);
  const resendUnv = await api("POST", "/api/auth/resend-verification", { body: { email: E("unver") } });
  record("VER-006", "resend verification for unverified email", resendUnv.status === 200, `HTTP ${resendUnv.status}`);

  // ─── D. LOGIN MATRIX ───
  console.log("\n[D] LOGIN MATRIX");
  const lUser = await login(E("USER"), PASSWORD);
  record("LOG-001", "login USER (verified+approved)", lUser.status === 200 && (await sessionRole(lUser.jar)) === "USER", `HTTP ${lUser.status}; role=${await sessionRole(lUser.jar)}`);
  const lWrong = await login(E("USER"), "WrongPass1!");
  record("LOG-002", "wrong password rejected", lWrong.status === 401, `HTTP ${lWrong.status}`);

  const regUnver2 = await api("POST", "/api/auth/register", { body: { name: "Unverified", email: E("unver"), password: PASSWORD, role: "USER" } });
  void regUnver2;
  const unverU2 = await prisma.user.findUnique({ where: { email: E("unver") } });
  if (unverU2) created.users.push(unverU2.id);
  const lUnver = await login(E("unver"), PASSWORD);
  record("LOG-003", "unverified email rejected", lUnver.status === 401, `HTTP ${lUnver.status}`);

  const regBlock = await api("POST", "/api/auth/register", { body: { name: "Blocked", email: E("blocked"), password: PASSWORD, role: "USER" } });
  const blockU = await prisma.user.findUnique({ where: { email: E("blocked") } });
  created.users.push(blockU.id);
  await prisma.user.update({ where: { id: blockU.id }, data: { emailVerified: new Date(), status: "BLOCKED" } });
  const lBlock = await login(E("blocked"), PASSWORD);
  record("LOG-004", "BLOCKED user rejected", lBlock.status === 401, `HTTP ${lBlock.status}`);

  const regPend = await api("POST", "/api/auth/register", { body: { name: "Pend", email: E("pendorg"), password: PASSWORD, role: "ORGANIZER", businessName: "B", businessType: "C" } });
  const pendU = await prisma.user.findUnique({ where: { email: E("pendorg") } });
  created.users.push(pendU.id);
  await prisma.user.update({ where: { id: pendU.id }, data: { emailVerified: new Date() } }); // verified but NOT approved
  const lPend = await login(E("pendorg"), PASSWORD);
  record("LOG-005", "PENDING (unapproved) user rejected", lPend.status === 401, `HTTP ${lPend.status}`);

  const lGhost = await login(E("ghost"), PASSWORD);
  record("LOG-006", "unknown email rejected", [401, 302].includes(lGhost.status), `HTTP ${lGhost.status}`);

  const lAdmin = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
  record("LOG-007", "ADMIN seeded login", lAdmin.status === 200 && (await sessionRole(lAdmin.jar)) === "ADMIN", `HTTP ${lAdmin.status}; role=${await sessionRole(lAdmin.jar)}`);
  const adminJar = lAdmin.jar;

  // ─── E. RBAC MATRIX ───
  console.log("\n[E] RBAC MATRIX");
  const usrJar = lUser.jar;
  for (const [id, name, p] of [
    ["RBAC-001", "anon /api/admin/stats", "/api/admin/stats"],
    ["RBAC-002", "USER /api/admin/stats", "/api/admin/stats"],
    ["RBAC-003", "USER /api/admin/refunds", "/api/admin/refunds"],
    ["RBAC-004", "USER /api/admin/transactions", "/api/admin/transactions"],
  ]) {
    const r = await api("GET", p, { jar: id === "RBAC-001" ? {} : usrJar });
    const want = id === "RBAC-001" ? 401 : id === "RBAC-002" ? 403 : 401;
    record(id, name, r.status === want, `HTTP ${r.status} (expected ${want})`);
  }
  const myTix = await api("GET", "/api/user/tickets", { jar: usrJar });
  record("RBAC-005", "USER /api/user/tickets", myTix.status === 200, `HTTP ${myTix.status}`);
  const anonTix = await api("GET", "/api/user/tickets");
  record("RBAC-006", "anon /api/user/tickets", anonTix.status === 401, `HTTP ${anonTix.status}`);
  const adminRefs = await api("GET", "/api/admin/refunds", { jar: adminJar });
  record("RBAC-007", "ADMIN /api/admin/refunds", adminRefs.status === 200, `HTTP ${adminRefs.status}`);
  const adminStats = await api("GET", "/api/admin/stats", { jar: adminJar });
  record("RBAC-008", "ADMIN /api/admin/stats", adminStats.status === 200, `HTTP ${adminStats.status}`);

  // ─── F. FORGOT / RESET PASSWORD ───
  console.log("\n[F] FORGOT / RESET PASSWORD");
  const frOk = await api("POST", "/api/auth/forgot-password", { body: { email: E("USER") } });
  record("FR-001", "forgot-password valid email", frOk.status === 200, `HTTP ${frOk.status}`);
  const frGhost = await api("POST", "/api/auth/forgot-password", { body: { email: "ghost@nope.test" } });
  record("FR-002", "forgot-password unknown email → generic success", frGhost.status === 200, `HTTP ${frGhost.status}`);
  const frMiss = await api("POST", "/api/auth/forgot-password", { body: {} });
  record("FR-003", "forgot-password missing email", frMiss.status === 400, `HTTP ${frMiss.status}`);
  const short = await api("POST", "/api/auth/reset-password", { body: { token: "x", password: "123" } });
  record("RES-001", "reset-password short password rejected", short.status === 400, `HTTP ${short.status}`);
  const badReset = await api("POST", "/api/auth/reset-password", { body: { token: "bogus", password: "NewPass1!" } });
  record("RES-002", "reset-password invalid token rejected", badReset.status === 400, `HTTP ${badReset.status}`);
  const fu = await prisma.user.findUnique({ where: { email: E("USER") } });
  await prisma.user.update({ where: { id: fu.id }, data: { resetPasswordToken: "reset-" + SUFFIX, resetPasswordExpires: new Date(Date.now() + 3600000) } });
  const goodReset = await api("POST", "/api/auth/reset-password", { body: { token: "reset-" + SUFFIX, password: "Reset#New!2027" } });
  record("RES-003", "reset-password valid token", goodReset.status === 200, `HTTP ${goodReset.status}`);
  const lOld = await login(E("USER"), PASSWORD);
  record("RES-004", "old password fails after reset", lOld.status === 401, `HTTP ${lOld.status}`);
  const lNew = await login(E("USER"), "Reset#New!2027");
  record("RES-005", "new password works after reset", lNew.status === 200, `HTTP ${lNew.status}`);

  // ─── G. PROFILE / CHANGE PASSWORD ───
  console.log("\n[G] PROFILE / CHANGE PASSWORD");
  const chg = await api("POST", "/api/user/change-password", { jar: lNew.jar, body: { currentPassword: "Reset#New!2027", newPassword: PASSWORD } });
  record("CHP-001", "change password (valid)", chg.status === 200, `HTTP ${chg.status}`);
  const chgBad = await api("POST", "/api/user/change-password", { jar: lNew.jar, body: { currentPassword: "wrong", newPassword: PASSWORD } });
  record("CHP-002", "change password (wrong current)", [400, 401].includes(chgBad.status), `HTTP ${chgBad.status}`);
  const prof = await api("GET", "/api/user/profile", { jar: lNew.jar });
  record("PROF-001", "user profile GET", prof.status === 200, `HTTP ${prof.status}`);

  // Re-login USER with restored password; promote ORG/VENDOR to APPROVED.
  const lUser2 = await login(E("USER"), PASSWORD);
  const usrJar2 = lUser2.jar;
  const usrUserId = (await prisma.user.findUnique({ where: { email: E("USER") } })).id;
  for (const role of ["ORGANIZER", "VENDOR"]) {
    const u = await prisma.user.findUnique({ where: { email: E(role) } });
    await prisma.user.update({ where: { id: u.id }, data: { status: "APPROVED" } });
  }
  const org = await prisma.user.findUnique({ where: { email: E("ORGANIZER") } });
  orgId = org.id;
  const orgJar = (await login(E("ORGANIZER"), PASSWORD)).jar;
  const vendorJar = (await login(E("VENDOR"), PASSWORD)).jar;

  // ─── H. TICKETS — PURCHASE GUARDS ───
  console.log("\n[H] TICKETS — PURCHASE GUARDS");
  const evR = await api("POST", "/api/organizer/events", {
    jar: orgJar,
    body: { title: `Full Live ${SUFFIX}`, description: "auto", eventDate: new Date(Date.now() + 40 * 86400000).toISOString(), eventTime: "10:00", location: "Kathmandu", capacity: 10, ticketTiers: [{ name: "GA", price: 1000, quantity: 5 }] },
  });
  record("EVT-100", "organizer creates event", evR.status === 201, `HTTP ${evR.status}`);
  const newEventId = evR.data?.eventId;
  if (newEventId) {
    created.events.push(newEventId);
    const tier = await prisma.ticketTier.findFirst({ where: { eventId: newEventId } });
    if (tier) created.tiers.push(tier.id);
    const pur = await api("POST", "/api/tickets/purchase", { jar: usrJar2, body: { eventId: newEventId, tierId: tier.id, quantity: 1, returnUrl: "/my-tickets" } });
    record("TIX-001", "ticket purchase (Khalti initiate)", pur.status === 200 && pur.data?.success, `HTTP ${pur.status}${pur.data?.pidx ? " (pidx)" : ""}`);
    if (pur.data?.paymentIntentId) created.txs.push(pur.data.paymentIntentId);
    const over = await api("POST", "/api/tickets/purchase", { jar: usrJar2, body: { eventId: newEventId, tierId: tier.id, quantity: 99, returnUrl: "/my-tickets" } });
    record("TIX-002", "purchase exceeding capacity blocked", over.status === 400, `HTTP ${over.status}`);
    const anonBuy = await api("POST", "/api/tickets/purchase", { body: { eventId: newEventId, tierId: tier.id, quantity: 1 } });
    record("TIX-003", "anonymous purchase blocked", anonBuy.status === 401, `HTTP ${anonBuy.status}`);
  }

  // ─── I. REFUND POLICY BOUNDARIES ───
  console.log("\n[I] REFUND POLICY BOUNDARIES");
  const cancel = (bookingId) => api("POST", "/api/user/cancel-booking", { jar: usrJar2, body: { bookingId, bookingType: "TICKET", reason: "manual test" } });

  const t12 = await mintTicket(12, 1000, usrUserId);
  const c12 = await cancel(t12.ticket.id);
  record("REF-101", "cancel ≥7d → 100% refund", c12.status === 200 && c12.data?.refund?.percentage === 100, `HTTP ${c12.status}; pct=${c12.data?.refund?.percentage}`);
  record("REF-102", "100% refund amount = paid − fee", c12.data?.refund?.amount === 1000, `amount=${c12.data?.refund?.amount}`);

  const t50 = await mintTicket(4, 800, usrUserId);
  const c50 = await cancel(t50.ticket.id);
  record("REF-103", "cancel 3–7d → 50% refund", c50.status === 200 && c50.data?.refund?.percentage === 50, `HTTP ${c50.status}; pct=${c50.data?.refund?.percentage}`);
  record("REF-104", "50% refund amount = 400", c50.data?.refund?.amount === 400, `amount=${c50.data?.refund?.amount}`);

  const t0 = await mintTicket(1, 500, usrUserId);
  const c0 = await cancel(t0.ticket.id);
  record("REF-105", "cancel <3d → 0% (no refund)", c0.status === 200 && c0.data?.refund?.percentage === 0 && c0.data?.refund?.amount === 0, `HTTP ${c0.status}; pct=${c0.data?.refund?.percentage}; amt=${c0.data?.refund?.amount}`);

  const tPast = await mintTicket(-1, 500, usrUserId);
  const cPast = await cancel(tPast.ticket.id);
  record("REF-106", "cancel past-event ticket blocked", cPast.status === 400, `HTTP ${cPast.status}`);

  const tChk = await mintTicket(10, 500, usrUserId);
  await prisma.ticketBooking.update({ where: { id: tChk.ticket.id }, data: { checkedIn: true } });
  const cChk = await cancel(tChk.ticket.id);
  record("REF-107", "cancel checked-in ticket blocked", cChk.status === 404, `HTTP ${cChk.status}`);

  const tRef = await mintTicket(20, 500, usrUserId);
  await prisma.ticketBooking.update({ where: { id: tRef.ticket.id }, data: { paymentStatus: "REFUNDED" } });
  const cRef = await cancel(tRef.ticket.id);
  record("REF-108", "cancel already-refunded ticket blocked", cRef.status === 404, `HTTP ${cRef.status}`);

  // ─── J. VENDOR BOOKING — DATE CONFLICT ───
  console.log("\n[J] VENDOR BOOKING — DATE CONFLICT");
  const vendorProf = await prisma.vendorProfile.findFirst({ where: { user: { email: E("VENDOR") } } });
  const pkg = await api("POST", "/api/vendor/packages", { jar: vendorJar, body: { name: `Pkg ${SUFFIX}`, price: 12000, description: "auto" } });
  record("VENDOR-01", "vendor creates package", pkg.status === 201, `HTTP ${pkg.status}`);
  const packageId = pkg.data?.packageId;
  if (packageId && vendorProf) {
    const d1 = new Date(Date.now() + 15 * 86400000).toISOString();
    const d2 = new Date(Date.now() + 17 * 86400000).toISOString();
    const b1 = await api("POST", "/api/vendor-bookings", { jar: usrJar2, body: { vendorId: vendorProf.id, packageId, eventTitle: "Wedding A", startDate: d1, endDate: d2, guestCount: 30 } });
    record("BK-01", "user books vendor package", b1.status === 201, `HTTP ${b1.status}; deposit=${b1.data?.depositAmount}`);
    if (b1.data?.bookingId) created.bookings.push(b1.data.bookingId);
    const b2 = await api("POST", "/api/vendor-bookings", { jar: usrJar2, body: { vendorId: vendorProf.id, packageId, eventTitle: "Wedding B", startDate: d1, endDate: d2, guestCount: 30 } });
    record("BK-02", "overlapping date conflict rejected", b2.status === 409, `HTTP ${b2.status}`);
    if (b2.data?.bookingId) created.bookings.push(b2.data.bookingId);
  }

  // ─── K. CHECK-IN GATES ───
  console.log("\n[K] CHECK-IN GATES");
  const tIn = await mintTicket(8, 700, usrUserId);
  const chk1 = await api("POST", "/api/organizer/checkin/manual", { jar: orgJar, body: { eventId: tIn.ev.id, email: E("USER") } });
  record("CHK-01", "manual check-in (valid escrow ticket)", chk1.status === 200 && chk1.data?.success, `HTTP ${chk1.status}; success=${chk1.data?.success}`);
  const chk2 = await api("POST", "/api/organizer/checkin/manual", { jar: orgJar, body: { eventId: tIn.ev.id, email: E("USER") } });
  record("CHK-02", "double check-in rejected", chk2.data?.success === false, `success=${chk2.data?.success}`);
  const chkRef = await api("POST", "/api/organizer/checkin/manual", { jar: orgJar, body: { eventId: tRef.ev.id, email: E("USER") } });
  record("CHK-03", "refunded ticket check-in blocked", chkRef.data?.success === false, `success=${chkRef.data?.success}`);
  const chkRole = await api("POST", "/api/organizer/checkin/manual", { jar: usrJar2, body: { eventId: tIn.ev.id, email: E("USER") } });
  record("CHK-04", "non-organizer check-in blocked", chkRole.status === 403, `HTTP ${chkRole.status}`);

  // ─── L. ADMIN READ + ENDPOINTS ───
  console.log("\n[L] ADMIN READ ENDPOINTS");
  for (const [name, p] of [
    ["admin/users", "/api/admin/users"], ["admin/events", "/api/admin/events"], ["admin/vendors", "/api/admin/vendors"],
    ["admin/transactions", "/api/admin/transactions"], ["admin/escrow", "/api/admin/escrow"], ["admin/payouts", "/api/admin/payouts"],
    ["admin/analytics", "/api/admin/analytics"], ["admin/commission-stats", "/api/admin/commission/stats"],
    ["admin/disputes", "/api/admin/disputes"], ["admin/service-types", "/api/service-types"],
  ]) {
    const r = await api("GET", p, { jar: adminJar });
    record(`ADM-${name.split("/").pop()}`, `ADMIN GET ${name}`, r.status === 200, `HTTP ${r.status}`);
  }

  const pass = results.filter((r) => r.ok).length;
  console.log(`\n=== SUMMARY: ${pass}/${results.length} PASSED ===`);
  if (pass !== results.length) process.exitCode = 1;
}

async function cleanup() {
  try {
    if (created.refunds.length) await prisma.refund.deleteMany({ where: { id: { in: created.refunds } } });
    if (created.bookings.length) {
      await prisma.refund.deleteMany({ where: { vendorBookingId: { in: created.bookings } } });
      await prisma.payout.deleteMany({ where: { bookingId: { in: created.bookings } } });
      await prisma.paymentTransaction.deleteMany({ where: { vendorBookingId: { in: created.bookings } } });
      await prisma.vendorBooking.deleteMany({ where: { id: { in: created.bookings } } });
    }
    if (created.tickets.length) {
      await prisma.refund.deleteMany({ where: { ticketBookingId: { in: created.tickets } } });
      await prisma.ticketBooking.deleteMany({ where: { id: { in: created.tickets } } });
    }
    if (created.txs.length) await prisma.paymentTransaction.deleteMany({ where: { id: { in: created.txs } } });
    if (created.tiers.length) await prisma.ticketTier.deleteMany({ where: { id: { in: created.tiers } } });
    if (created.events.length) {
      await prisma.ticketReservation.deleteMany({ where: { eventId: { in: created.events } } });
      await prisma.ticketedEvent.deleteMany({ where: { id: { in: created.events } } });
    }
    if (created.users.length) await prisma.user.deleteMany({ where: { id: { in: created.users } } });
    if (baseline) {
      let diff = 0;
      for (const c of COUNTED) {
        const after = await prisma[c].count();
        if (after !== baseline[c]) { diff++; console.log(`  DIFF ${c}: ${after} (baseline ${baseline[c]})`); }
      }
      console.log(diff === 0 ? "  ALL BASELINE RESTORED OK" : "  WARNING: baseline drift");
    }
  } catch (e) {
    console.error("cleanup error:", e);
    process.exitCode = 1;
  }
}

main()
  .catch((e) => { console.error("Matrix failed:", e); process.exitCode = 1; })
  .finally(async () => {
    await cleanup();
    await prisma.$disconnect();
  });
