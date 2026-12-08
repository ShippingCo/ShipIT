# Parcel costs and profit: a simple screen

## Why

The report at `/business/reports/costs` showed everything at once: a capture form with
E/K cutoffs, a long cost-evidence form, CSV import, a batch list, version history and two
dense tables. The owner asked for something "super easy" that a shop owner would actually
use. The people using it want one answer (did I make money on my parcels?) and one job
(tell ShipIT what I paid).

## Goals

- Open the report and see the profit for the period at once, in one big number.
- Say plainly when the number is not final: which parcels are still missing a cost.
- Adding a cost takes two short steps in plain words, with sensible defaults.
- Expert controls (cutoffs, branches, saved scope, CSV import, version history, report
  IDs) stay available but folded away.

## Non-goals

- No change to the API, the data decoders or the command safety rules (idempotent
  retry, navigation lock, scope abort). Only the screen changes.
- No new chart library.

## Approaches

1. **Restyle in place**: keep the three stacked sections and only restyle them. Cheap,
   but the page would still ask the user to understand capture, evidence and allocation
   before showing anything.
2. **Two tabs, answer first (picked)**: a "Profit" tab that leads with the answer and a
   "Costs" tab with the costs list and bulk import. "Add a cost" is a two-step flow.
3. **Wizard only**: walk every visit through steps. Too slow for someone who only wants
   to look at the number.

## The design (my calls, made without a round of questions because the owner asked for
the whole thing to be changed)

- **Profit tab**
  - Period chips: Today, This week, This month, Last month. A "More options" fold holds
    custom dates, E/K cutoffs, branches and the saved report scope.
  - Coming from the Reports page with `?period=…`, the report runs by itself once, so
    the answer is already there. Otherwise one "Show profit" button.
  - Hero card: big profit figure (actual, or "about" when some costs are estimates, or
    "not known yet" when costs are missing), then Earned / Spent / Parcels, and a
    coverage bar (all costs in, estimates, missing). A missing-cost warning offers
    "Add a cost".
  - "Profit by" tabs (Courier, Service, Customer, Destination, Day) drawn as ranked
    bars (21st.dev Rank Bars, Breakdown Stat Card).
  - Parcels list: one card per booking with a status pill and "Details".
  - "About this report" fold: report ID, cutoffs, expiry, shop expenses.
- **Costs tab**: cards for each cost added (category icon, amount, estimate/no-charge
  pill, unassigned remainder), "History" opens the version timeline with "Edit this
  cost". "Add many costs at once" fold holds the CSV upload and the list-then-check flow.
- **Add a cost**
  - Step 1 "The cost": what it was for (four icon cards: Courier, Packing, Delivery
    agent, Payment fee, from 21st.dev Icon Card Radio Group) and where the amount comes
    from (A bill, An expense I recorded, My rate card, No charge). For a bill: amount,
    paid to, bill number, date paid (pre-filled with now), "This is only an estimate".
    Bill line, reference and note are folded under "More details" and filled in for the
    user when left blank.
  - Step 2 "Which booking": booking, parcel (whole booking by default), share (pre-filled
    with the whole amount), "Split with another booking".
  - Editing an existing cost asks "What changed?" because the note is the audit trail.

## Left to the builder

Exact spacing and colours within the OpenClaw tokens; copy for empty and error states.

## Update: Add a cost on one screen

The owner found the two-step form still too slow: every cost meant filling in the bill and
then picking bookings one at a time. Add a cost is now one screen, top to bottom:

- **Amount** (big ₹ field with quick-add chips), then **What is it for?** as pills.
- **Which bookings?**: search by customer name or docket number, or **Pick a lot** and add
  every booking in it with one tap. The picked bookings show in a tray that splits the
  amount evenly to the paisa, or "Set each share" by hand. The parcel is optional (whole
  booking by default).
- **Note (optional)**, up to 256 characters. It becomes the cost's reason; without one a
  plain reason is written for the user.
- **More details (optional)**: where the amount comes from, paid to, bill number and line,
  date paid, reference and "only an estimate".
- A sticky footer with the total, Save cost, and "Add to the list instead".

This needed one API addition, which replaces the "no change to the API" non-goal above:
`GET /api/v1/shipment-costs/finder?q=&lot_id=` returns recent or matching bookings (customer,
dockets, lot) and active lots, with the same roles, report scope and read audit as the cost
selectors. Server validation is unchanged: at least one booking is still required, and a
cost with no bill gets its own `NB-` bill number so the duplicate-bill check still holds.
