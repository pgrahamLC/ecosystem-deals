# Investment Platform (`platform/`)

The institutional front end for Investment Committee, senior management and investors. Open `platform/` on the site.

## Sections

1. **IC Overview**: position in 30 seconds, headline KPIs, priority opportunities, management priorities, pipeline by stage, geography and strategy.
2. **Deal Pipeline**: every live opportunity, filterable by geography, asset type, strategy, partner, stage, risk and recommendation; table or stage board; CSV export.
3. **Deal Analysis**: per deal, five tabs: investment summary, interactive underwriting (11 levers, base/downside/upside, sensitivities, max acceptable price, annual cash flow export), IC assessment (14 hurdles, conditions precedent, independent challenge, decision record), demand and readiness, evidence and audit.
4. **Market Intelligence**: distress signals in four classes with source, date, reliability and verification; taxonomy coverage; debt-provider research; housing demand and rents by area; relationship register; data freshness and AI controls.
5. **Decisions and Actions**: IC register and decision log, workshop action tracker, governance (approved hurdles, house and platform assumptions, roles, register export/import, audit trail).

Plus **presentation mode** (`#present`, one decision per screen, arrow keys) and the **IC paper** (`#paper/<deal>`, print or save as PDF).

## How the numbers reconcile

No return is calculated here. `platform-model.js` calls `EngineModel` (`engine/engine-model.js`), which runs `QuickModel` and `GatesModel` with thresholds from `data/market-entry/gates.json`. The base scenario on a deal is the engine's underwrite to the penny; `platform-model.test.cjs` checks that on the full repo data.

## What is assumed, and where it is set

- `data/platform/assumptions.json`: stage probabilities (weighted pipeline), the hold band (Hold vs Decline) and the upside scenario. Labelled "not IC-approved" on screen.
- `data/platform/workshop-actions.json`: the fifteen workshop priorities. Owners and deadlines start blank because none were recorded.

## The register

Stages set by the team, owners, decisions, challenges, conditions, verifications, actions and relationships are kept in the browser (`platform-store.js`) with an append-only audit trail, and can be exported and imported as JSON. Roles change which tools are shown; they are not a security control on a static site.

## Tests

`node --test platform/platform-model.test.cjs`
