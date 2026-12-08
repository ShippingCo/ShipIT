# One Reports page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fold the four useful advanced reports into the main Reports page as cards, redirect old links, and delete the advanced view.

**Architecture:** `ReportWorkspace` keeps its five live-figure reports and gains a second catalog of four "tool" reports that render existing components (`EffectivenessView`, `ShipmentCosts`, `AccountantRegister`, `OwnerSummaries`) at `/business/reports/<id>`. The index groups all nine cards under three headings. `Reports.tsx` shrinks to a redirect for old query links plus `ReportWorkspace`.

**Tech Stack:** React 19, react-router (hash), Vitest + Testing Library, plain CSS on OpenClaw tokens.

**Spec:** `docs/superpowers/specs/2026-12-08-reports-merge-design.md`

## Global Constraints
- Nine reports: Sales register, GST summary, Outstanding, Parcel costs and profit, Destinations, Delivery performance, Messages and the assistant, Accountant register, Owner summaries.
- Groups: "Money", "Running the shop", "Your accountant and owners".
- Role gates as before: finance tools need org_admin/franchise_admin/accountant or `financial.export`; Messages needs org_admin/franchise_admin or `financial.export`.
- No text below 15px, no tap target below 44px (console-frame rule).
- The API's owner-summary link (`/business/reports?owner_report=<id>`) is unchanged and must keep working.
- Renaming/adding/removing a web test requires updating `docs/architecture/fixtures/prototype-migration.json` (inventory + regressions) and `docs/architecture/prototype-migration-inventory.md`.

## Review Focus
- An old WhatsApp link `?owner_report=X` opens Owner summaries with X still in the query.
- An accountant-only user sees finance cards and the two accountant cards, not delivery or messages.
- A delivery agent sees only Delivery performance; no empty group headings are drawn.
- A tool report must not show the period chips (it has its own dates), and Back returns to the grid.
- `?view=advanced` or `?snapshot=` no longer renders anything advanced; it lands on the grid.

---

### Task 1: Tool reports on the main page

**Files:**
- Create: `apps/web/src/operations/report-tools.tsx`
- Modify: `apps/web/src/operations/ReportWorkspace.tsx`, `apps/web/src/operations/report-workspace.css`
- Test: `apps/web/src/test/reports-demo.test.tsx` (extend existing test bodies; add one test, with inventory update)

**Interfaces:**
- Produces: `reportTools: {id:'costs'|'messages'|'accountant'|'owner';icon:string;title:string;desc:string;group:ReportGroup}[]`, `type ReportGroup='money'|'shop'|'accountant'`, `canOpenTool(id,roles):boolean`, `ReportTool({id,controller,roles})`.
- `reportCatalog` entries gain `group:ReportGroup` (sales/gst/due → money; city/delivery → shop).

- [ ] Test: index for `franchise_admin` shows headings "Money", "Running the shop", "Your accountant and owners" and nine cards; clicking "Owner summaries" goes to `/business/reports/owner`, shows h1 "Owner summaries", "All reports" back button, and no "This month" chip.
- [ ] Test: roles `['accountant']` show 7 cards (no Delivery performance, no Messages and the assistant); `['delivery_agent']` shows only Delivery performance and only the "Running the shop" heading.
- [ ] Run `npx vitest run src/test/reports-demo.test.tsx` — expect FAIL.
- [ ] Implement `report-tools.tsx` (catalog, gates, component switch with the same props `OperationalReports` passes today, including the scopes list for `franchises`) and grouped index + tool frame in `ReportWorkspace`. Card/section styling from 21st.dev references, adapted to existing tokens.
- [ ] Run the test file — expect PASS.

### Task 2: Outstanding by customer
**Files:** Modify `ReportWorkspace.tsx`; Test `reports-demo.test.tsx`.
- [ ] Test: Outstanding shows a table named "Outstanding by customer" with customer, phone, bookings, oldest (days) and amount; sums match the per-booking table.
- [ ] Implement from the existing `outstanding` rows (group by customer + phone). Run tests — PASS.

### Task 3: Remove the advanced view and repoint links
**Files:** Modify `apps/web/src/operations/Reports.tsx` (keep only the default export), `apps/web/src/operations/Dashboard.tsx:109`; delete `OperationalReports`, `ReportView` and any of `Sales.tsx`, `Ageing.tsx`, `Performance.tsx` plus their data-access/css that nothing else imports; Tests: `reports.test.tsx` (remove), `settings.test.tsx`, `shipment-cost-navigation.test.tsx`, `operational-dashboard.test.tsx`, inventory docs.
- Redirect map in `Reports` default export: `owner_report`→`owner`, `accountant_snapshot`→`accountant`, `contribution_snapshot`→`costs`, `effectiveness_snapshot`→`messages` (query kept); `view`, `snapshot`, `ageing_snapshot`, `performance_snapshot` dropped → `/business/reports`.
- Dashboard money link → `/business/reports/due`.
- [ ] Test: `/business/reports?owner_report=X` renders at `/business/reports/owner?owner_report=X`; `/business/reports?view=advanced` renders the grid with no "Saved reports and advanced reporting tools" link.
- [ ] Update tests that entered via `?view=advanced` to enter at the tool path.
- [ ] Run `pnpm test:web`, `pnpm --filter @shippingco/web typecheck`, `pnpm lint`, `pnpm test:quality`, `pnpm check:planning` — all pass.

### Task 4: Verify in the browser
- [ ] In `pnpm preview:workflow`, open each of the nine cards, an old `?owner_report=` link, and the dashboard money link; check at 1840×1000 and 375 wide.
