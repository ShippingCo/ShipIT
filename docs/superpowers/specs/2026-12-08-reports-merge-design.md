# One Reports page: fold the advanced view into the main one

Date: 2026-12-08 · Size: small change (short design)

## Why
The owner found two Reports pages: the main card page (`/business/reports`) and a
"Saved reports and advanced reporting tools" page (`?view=advanced`) holding eight more
reports, several of them duplicates. They want one page with the reports that matter, and
the advanced option gone.

## Result: nine reports on one page
Money: Sales register, GST summary, Outstanding (now with a by-customer list), Parcel costs and profit (moved).
Running the shop: Destinations, Delivery performance, Messages and the assistant (moved).
Your accountant and owners: Accountant register (moved), Owner summaries (moved).

Removed: Booking snapshots, advanced "Who owes you money" (merged into Outstanding),
advanced "Sales and GST" and "Delivery performance" (duplicates), and the advanced link.
Refunds and corrections stay where they already are: Approvals and refunds
(`/business/financials`); one-off customer statements stay under Credit customers.

## Approaches
1. **Extend the main page's catalog (chosen).** The four moved reports become cards on the
   same grid and open at `/business/reports/<id>` like the existing five, rendering the
   existing report components unchanged inside the main page's report frame. Least new code,
   keeps each report's tested behaviour, one navigation model.
2. Rebuild the four reports on the main page's live-figures model. Rejected: they rely on
   saved snapshots, approvals and schedules the live model does not have; large rewrite.
3. Keep the advanced page but hide its link. Rejected: the owner asked for it removed.

## Decisions
- Cards for moved reports show icon, title and the question they answer; no period figure
  (their data comes from their own date controls). Grouped under three headings.
- Role gates unchanged: moved finance reports need the finance roles, Messages needs
  `financial.export` or org/franchise admin, as before.
- Old links redirect: `?owner_report=` → `/business/reports/owner`, `?accountant_snapshot=`
  → `accountant`, `?contribution_snapshot=` → `costs`, `?effectiveness_snapshot=` →
  `messages`. Other old saved-snapshot links (`snapshot`, `ageing_snapshot`,
  `performance_snapshot`, `view=advanced`) land on the main page. The dashboard's money link
  goes to `/business/reports/due`. The API's WhatsApp link format is left unchanged.
- Accountant-only users land on the main page like everyone else.
- UI: 21st.dev references for the grouped card grid and report frame, adapted to the
  OpenClaw tokens already in the app.

## Left to the builder
Exact card layout and group headings styling; removal of now-unused components (Sales,
Ageing, Performance, Reports' `ReportView`, `OperationalReports`) and their data-access only
where nothing else imports them; test and inventory updates.
