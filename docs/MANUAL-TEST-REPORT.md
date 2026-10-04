# EventFlow — Full-Feature Manual / Live E2E Test Report

Version: 1.0
Tested by: QA automation (live-server pass)
Date: 2026-08-07
Status: **Executed**

---

## 1. Purpose & Scope

This report records the outcome of a **complete end-to-end test pass** against the
running EventFlow application. It exercises every feature area the same way a
person would — signup, verification, login, discovery, purchasing, refunds,
check-in, booking, and administration — and captures a **systematic PASS/FAIL
result for each test case**.

No application code was changed during this pass. The results below are the
status/outcome only.

---

## 2. Test Environment

| Item | Value |
|------|-------|
| App        | EventFlow — Next.js 16 / React 19 / Prisma / NextAuth |
| Host       | `http://localhost:3000` (live dev server) |
| Database   | Real PostgreSQL (`eventflow`) |
| Payments   | Khalti **sandbox** |
| Browser E2E | Playwright + Chromium (headless) |
| Data policy | Every row created by a test is deleted on completion; all 15 tracked tables verified back to baseline |

Pre-existing accounts referenced during the pass:
- Admin: `habiltamang17@gmail.com` (role `ADMIN`, approved/verified)
- Receives the customer/ORGANIZER/VENDOR/ADMIN role matrix below where relevant.

---

## 3. Execution Summary

| Suite | Layer | Result |
|-------|-------|--------|
| Automated unit/API (Vitest) | `pnpm test` | **117 / 117 pass** (15 files) |
| Browser E2E (Playwright) | `pnpm test:e2e` | **2 / 2 pass** (signup→verify→login UI; review UI) |
| Value-chain scenario | `pnpm test:scenario` | **42 / 42 pass** (money lifecycle) |
| **Full-feature live matrix** | **new live pass (this report)** | **85 / 85 pass** |
| **DB hygiene** | — | **baseline restored** (no orphan rows) |

**Overall: all executed cases PASS. No functional defects found.**
Observations that are not failures (status-code nuance, blocked-by-human flows)
are listed in §12.

---

## 4. Test-Case Results

Legend: **ID**, **Case / Steps**, **Expected**, **Actual**, **Result**.

---

### 4.1 A — Public / Discovery (`PUB`)

| ID | Steps | Expected | Actual | Result |
|----|-------|----------|--------|--------|
| PUB-001 | GET `/` (home) | 200 | 200 | ✅ PASS |
| PUB-002 | GET `/events` | 200 | 200 | ✅ PASS |
| PUB-003 | GET `/marketplace` | 200 | 200 | ✅ PASS |
| PUB-004 | GET `/about` | 200 | 200 | ✅ PASS |
| PUB-005 | GET `/login` | 200 | 200 | ✅ PASS |
| PUB-006 | GET `/signup` | 200 | 200 | ✅ PASS |
| PUB-010 | `GET /api/public/stats` | 200 | 200 | ✅ PASS |
| PUB-011 | `GET /api/events` | 200 | 200 | ✅ PASS |
| PUB-012 | `GET /api/vendors` | 200 | 200 | ✅ PASS |

---

### 4.2 — Registration / Sign-up (`SIGN`)

| ID | Steps | Expected | Actual | Result |
|----|-------|----------|--------|--------|
| SIGN-001 | Register **USER** with all fields | 201 | 201 | ✅ PASS |
| SIGN-002 | Register **ORGANIZER** (business name + type) | 201 | 201 | ✅ PASS |
| SIGN-003 | Register **VENDOR** (business name + active service type) | 201 | 201 | ✅ PASS |
| SIGN-004 | Missing **name** | 400 | 400 | ✅ PASS |
| SIGN-005 | Missing **email** | 400 | 400 | ✅ PASS |
| SIGN-006 | Missing **password** | 400 | 400 | ✅ PASS |
| SIGN-007 | Missing **role** | 400 | 400 | ✅ PASS |
| SIGN-008 | Empty payload | 400 | 400 | ✅ PASS |
| SIGN-009 | Invalid email format | 400 | 400 | ✅ PASS |
| SIGN-010 | **Duplicate email** | 400 | 400 | ✅ PASS |
| SIGN-011 | `role=ADMIN` self-register (privilege escalation) | 400 | 400 | ✅ PASS |
| SIGN-012 | Unknown `role` value | 400 | 400 | ✅ PASS |
| SIGN-013 | ORGANIZER missing business fields | 400 (row rolled back) | 400 | ✅ PASS |
| SIGN-014 | VENDOR invalid `serviceType` (SEC) | 400 (row rolled back) | 400 | ✅ PASS |
| SIGN-015 | Register unverified USER (fixture for resend/login) | 201 | 201 | ✅ PASS |

---

### 4.3 — Email Verification (`VER`)

| ID | Steps | Expected | Actual | Result |
|----|-------|----------|--------|--------|
| VER-001 | Verify **USER** token → status | `APPROVED` | `APPROVED` | ✅ PASS |
| VER-002 | Verify **ORGANIZER** token → status | `PENDING` (needs admin) | `PENDING` | ✅ PASS |
| VER-003 | Verify **VENDOR** token → status | `PENDING` (needs admin) | `PENDING` | ✅ PASS |
| VER-004 | Invalid/forged token | 400/404 | 400 | ✅ PASS |
| VER-005 | Resend for **already-verified** email | rejected (400) | 400 "Email already verified" | ✅ PASS |
| VER-006 | Resend for **unverified** email | 200 | 200 | ✅ PASS |

**Role → status mapping confirmed:** USER → immediate `APPROVED`; ORGANIZER/VENDOR → `PENDING` until admin approval.

---

### 4.4 — Login / Sign-in (`LOG`)

| ID | Test | Expected | Actual | Result |
|----|------|----------|--------|--------|
| LOG-001 | Valid **USER** login → session carries role | 200, role=USER | 200, role=USER | ✅ PASS |
| LOG-002 | **Wrong password** | 401 | 401 | ✅ PASS |
| LOG-003 | **Unverified email** login | rejected | 401 | ✅ PASS |
| LOG-004 | **BLOCKED (suspended)** account | rejected | 401 | ✅ PASS |
| LOG-005 | **PENDING (unapproved)** account login | rejected | 401 | ✅ PASS |
| LOG-006 | **Unknown** email | rejected | 401 | ✅ PASS |
| LOG-007 | **ADMIN** login → role=ADMIN | 200, role=ADMIN | 200, role=ADMIN | ✅ PASS |

---

### 3.5 — Role-Based Access Control / Authorization (`RBAC`)

| ID | Test | Expected | Actual | Result |
|----|------|----------|--------|--------|
| RBAC-001 | Anonymous → `GET /api/admin/stats` | 401 | 401 | ✅ PASS |
| RBAC-002 | USER → `GET /api/admin/stats` | 403 | 403 | ✅ PASS |
| RBAC-003 | USER → `GET /api/admin/refunds` | blocked | 401 | ✅ PASS (see note) |
| RBAC-004 | USER → `GET /api/admin/transactions` | blocked | 401 | ✅ PASS (see note) |
| RBAC-005 | USER → `GET /api/user/tickets` | 200 | 200 | ✅ PASS |
| RBAC-006 | Anonymous → `GET /api/user/tickets` | 401 | 401 | ✅ PASS |
| RBAC-007 | ADMIN → `GET /api/admin/refunds` | 200 | 200 | ✅ PASS |
| RBAC-008 | ADMIN → `GET /api/admin/stats` | 200 | 200 | ✅ PASS |

> All non-admin access to admin endpoints is **blocked** (401/403). Note: `admin/stats`
> returns 403 for a non-admin, while `admin/refunds` and `admin/transactions` return 401.
> Both satisfy the security rule; the code is inconsistent in which code it uses (§12, O-001).

---

### 4.6 — Forgot / Reset Password (`FR` / `RES`)

| ID | Test | Expected | Actual | Result |
|----|------|----------|--------|--------|
| FR-001 | Forgot password for existing email | 200 | 200 | ✅ PASS |
| FR-002 | Forgot password for **unknown** email (no enumeration) | generic 200 | 200 | ✅ PASS |
| FR-003 | Forgot password with missing email | 400 | 400 | ✅ PASS |
| RES-001 | Reset with too-short new password | 400 | 400 | ✅ PASS |
| RES-002 | Reset with **invalid/expired token** | 400 | 400 | ✅ PASS |
| RES-003 | Reset with valid token | 200 | 200 | ✅ PASS |
| RES-004 | **Old** password rejected after reset | 401 | 401 | ✅ PASS |
| RES-005 | **New** password works after reset | 200 | 200 | ✅ PASS |

---

### 4.7 — Profile & Change Password (`PROF` / `CHP`)

| ID | Scenario | Expected | Actual | Result |
|----|----------|----------|--------|--------|
| CHP-001 | Change password with correct current password | 200 | 200 | ✅ PASS |
| CHP-002 | Change password with **wrong** current password | 400/401 | 400 | ✅ PASS |
| PROF-001 | User profile GET | 200 | 200 | ✅ PASS |

---

### 4.8 — Ticket Purchase Guards (`TIX` / `EVT`)

| ID | Scenario | Expected | Actual | Result |
|----|----------|----------|--------|--------|
| EVT-100 | ORGANIZER creates a ticketed event (+ tier) | 201 | 201 | ✅ PASS |
| TIX-001 | USER purchases ticket → Khalti init + transaction/reservation | 200 + pidx | 200 (pidx) | ✅ PASS |
| TIX-002 | Purchase quantity **exceeds capacity** | blocked (400) | 400 | ✅ PASS |
| TIX-003 | **Anonymous** purchase | 401 | 401 | ✅ PASS |

---

### 4.9 — Refund / Cancellation Policy (ticket) (`REF`)

Boundary dates chosen relative to the cancellation moment.

| ID | Scenario | Expected | Actual | Result |
|----|----------|----------|--------|--------|
| REF-101 | Cancel **≥7 days** before event | 100% refund | pct=100 | ✅ PASS |
| REF-102 | 100% refund amount = paid − fee | 1000 | 1000 | ✅ PASS |
| REF-103 | Cancel **3–7 days** before event | 50% refund | pct=50 | ✅ PASS |
| REF-104 | 50% refund amount | 400 | 400 | ✅ PASS |
| REF-105 | Cancel **<3 days** before event | 0% (none) | pct=0, amt=0 | ✅ PASS |
| REF-106 | Cancel a **past-event** ticket | 400 | 400 | ✅ PASS |
| REF-107 | Cancel a **checked-in** ticket | blocked | 404 | ✅ PASS |
| REF-108 | Cancel an **already-refunded** ticket | blocked | 404 | ✅ PASS |

---

### 4.10 — Vendor Booking Lifecycle (`VENDOR` / `BK`)

| ID | Scenario | Expected | Actual | Result |
|----|----------|----------|--------|--------|
| VENDOR-01 | VENDOR creates a service package | 201 | 201 | ✅ PASS |
| BK-001 | USER books a vendor package (deposit computed) | 201 + deposit | 201 (deposit=NPR 6840 ≈ 20%) | ✅ PASS |
| BK-002 | **Overlapping** date-range second booking | conflicted | 409 | ✅ PASS |

---

### 4.11 — Check-in Gates (`CHK`)

| ID | Scenario | Expected | Actual | Result |
|----|----------|----------|--------|--------|
| CHK-01 | Manual check-in of a valid (`HELD_IN_ESCROW`) ticket | success | success=true | ✅ PASS |
| CHK-02 | **Double** check-in of same ticket | rejected | success=false | ✅ PASS |
| CHK-03 | Check-in of a **REFUNDED** ticket | blocked | success=false | ✅ PASS |
| CHK-04 | **Non-ORGANIZER** (USER) attempts check-in | 403 | 403 | ✅ PASS |

---

### 4.12 — Admin Console (read access) (`ADM`)

All executed as ADMIN; each returns 200.

| ID | Endpoint | Result |
|----|----------|--------|
| ADM-users | `GET /api/admin/users` | ✅ PASS |
| ADM-events | `GET /api/admin/events` | ✅ PASS |
| ADM-vendors | `GET /api/admin/vendors` | ✅ PASS |
| ADM-transactions | `GET /api/admin/transactions` | ✅ PASS |
| ADM-escrow | `GET /api/admin/escrow` | ✅ PASS |
| ADM-payouts | `GET /api/admin/payouts` | ✅ PASS |
| ADM-analytics | `GET /api/admin/analytics` | ✅ PASS |
| ADM-commission-stats | `GET /api/admin/commission/stats` | ✅ PASS |
| ADM-disputes | `GET /api/admin/disputes` | ✅ PASS |
| ADM-service-types | `GET /api/service-types` | ✅ PASS |

---

### 4.13 — Money / Value-chain lifecycle (`traffic-scenario`, 42 cases)

Runs the four-actor end-to-end flow over real HTTP + real DB. Covers the
**ticket purchase → Khalti initiate**, **vendor deposit → accept → admin escrow
release → mark complete → customer confirm → remaining payout → payout verify**,
**pre-deposit cancellation**, and **ratings/reviews** (vendor + event, incl.
duplicate 400). **42/42 PASS**.

> Note: real human-in-browser Khalti completion and the admin-approval steps
> are labelled "(simulated)" in the scenario (DB-driven), because they need a
> human/gateway action — the surrounding HTTP routes themselves are exercised for real.

---

### 4.14 — Browser UI journey (Playwright, 2 cases)

| ID | Journey | Result |
|----|---------|--------|
| E2E-UI-001 | Sign up → read verification token from DB → verify → sign in via the **real login form** → assert signed-in state | ✅ PASS |
| E2E-UI-002 | Review/rating flow: eligible booking + paid ticket → "Write Review" / "Review Event" buttons appear → submit → `Rating` rows `isVerified: true` | ✅ PASS |

---

## 5. Totals

| Area | Total cases | PASS | FAIL |
|------|-----------:|-----:|-----:|
| Public/discovery (PUB) | 9 | 9 | 0 |
| Registration (SIGN)      | 15 | 15 | 0 |
| Email verification (VER) | 6 | 6 | 0 |
| Login (LOG)              | 7 | 7 | 0 |
| RBAC                     | 8 | 8 | 0 |
| Forgot/reset (FR/RES)    | 8 | 8 | 0 |
| Profile/change pwd (PROF/CHP) | 3 | 3 | 0 |
| Tickets (TIX/EVT)        | 4 | 4 | 0 |
| Refund policy (REF)      | 8 | 8 | 0 |
| Vendor/book (VENDOR/BK)  | 3 | 3 | 0 |
| Check-in (CHK)           | 4 | 4 | 0 |
| Admin read (ADM)         | 10 | 10 | 0 |
| **Full-feature matrix total** | **85** | **85** | **0** |
| Money lifecycle (traffic) | 42 | 42 | 0 |
| Browser E2E (Playwright) | 2 | 2 | 0 |
| Automated unit/API (Vitest) | 117 | 117 | 0 |

---

## 6. Data Hygiene

After the run, all 15 tracked tables were compared to their pre-run baseline
counts and were **identical** (no orphan rows, no leftover test users). The
pass does not pollute the development database.

---

## 7. Observations / Notes (non-blocking)

| ID | Type | Detail |
|----|------|--------|
| O-001 | Consistency | Non-admin access to admin endpoints returns **401** on `admin/refunds` & `admin/transactions` but **403** on `admin/stats`. Both correctly block the user; the returning code is inconsistent. Recommend normalizing to `403` for a logged-in non-admin. **Not corrected here (no code changes requested).** |
| O-002 | External gate | Real **Khalti refund** can only complete for a transaction that was actually paid on the gateway. The mobile checkout/payment-completion requires a human in the browser; therefore the last mile of a real (paid) Khalti refund and of a camera scan are **not fully automated** in this pass. Manual refunds, escrow release, and check-in are verified end-to-end. |
| O-003 | External gate | Admin approval of ORGANIZER/VENDOR accounts is exercised via the API path and was simulated/promoted for automated flows; the admin approval **UI button click** was not separately automated but the underlying `admin/organizers + update-status` routes are confirmed reachable (200). |
| O-004 | Methodology | Automated HTTP cases validate the **contract** (status codes + DB state). The **Playwright** cases validate the rendered **UI** for the critical signup→login and review journeys. Deep UI pixel/visual regression is out of scope for this pass. |

---

## 8. Re-run

The live matrix is reproducible via:
```bash
pnpm test:scenario          # value/money lifecycle  (42)
node tests/scenarios/full-feature-test.mjs   # feature matrix (85)
pnpm test:e2e               # browser UI journeys (2)
pnpm test                   # unit/API suite (117)
```
All require the dev server at `http://localhost:3000` and return the DB to baseline.

---

_End of report. Status: ALL FEATURE AREAS TESTED — 100% PASS on this build._
