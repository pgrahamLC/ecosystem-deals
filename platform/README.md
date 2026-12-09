# Investment Platform (`platform/`)

The institutional front end for Investment Committee, senior management and investors. Open `platform/` on the site.

## Sections

1. **IC Overview**: position in 30 seconds, headline KPIs, priority opportunities, management priorities, pipeline by stage, geography and strategy.
2. **Deal Pipeline**: every live opportunity, filterable by geography, asset type, strategy, partner, stage, risk and recommendation; table or stage board; CSV export.
3. **Deal Analysis**: per deal, five tabs: investment summary, interactive underwriting (11 levers, base/downside/upside, sensitivities, max acceptable price, annual cash flow export), IC assessment (14 hurdles, conditions precedent, independent challenge, decision record), demand and readiness, evidence and audit.
4. **Market Intelligence**: distress signals in four classes with source, date, reliability and verification; taxonomy coverage; debt-provider research; housing demand and rents by area; a five-year price and rent outlook (estimates); relationship register; data freshness and AI controls.
5. **Decisions and Actions**: IC register and decision log, workshop action tracker, governance (approved hurdles, house and platform assumptions, roles, register export/import, audit trail).

Plus **presentation mode** (`#present`, one decision per screen, arrow keys) and the **IC paper** (`#paper/<deal>`, print or save as PDF).

## How the numbers reconcile

No return is calculated here. `platform-model.js` calls `EngineModel` (`engine/engine-model.js`), which runs `QuickModel` and `GatesModel` with thresholds from `data/market-entry/gates.json`. The base scenario on a deal is the engine's underwrite to the penny; `platform-model.test.cjs` checks that on the full repo data.

## What is assumed, and where it is set

- `data/platform/assumptions.json`: stage probabilities (weighted pipeline), the hold band (Hold vs Decline) and the upside scenario. Labelled "not IC-approved" on screen.
- `data/platform/workshop-actions.json`: the fifteen workshop priorities. Owners and deadlines start blank because none were recorded.

## Five-year outlook (estimates)

`assets/forecast-model.js` (tested in `assets/forecast-model.test.cjs`) projects prices and rents to 2031 from published forecasts in `data/market/forecasts.json` (Savills, Knight Frank, JLL, OBR, each with its date and link), starting from the HM Land Registry index in `data/valuation/hpi.json`. Base is the average of the forecasts for the region; downside and upside are one standard deviation of the area's own annual Land Registry change, widening with the square root of years, and never narrower than the published range. `assets/forecast-view.js` draws it on Sold prices, Market Intelligence → Price and rent outlook, and each deal's Investment summary. It is labelled as an estimate and does not feed the underwriting. Refresh `forecasts.json` when the houses publish new forecasts (usually November and spring).

## Area profiles

Market Intelligence → Area profiles (`#intel/areas/<key>/<section>`) shows area-level market intelligence: sold prices by type and postcode district, rents and LHA, indicative yields, demand (homelessness and TA, asylum support, housing register, population, deprivation, claimants), supply (registered provider and council stock, council programmes), contracts and tenders, the five-year outlook and the gaps. Data: `data/market/areas/<key>.json` (one per area, listed in `index.json`; how to add one is in `data/market/areas/README.md`). Arithmetic: `assets/area-model.js`. Frameworks are read live from the weekly sweep register and filtered by the area's region code. Teesside is the first area. Area files hold no deal data.

## The register

Stages set by the team, owners, decisions, challenges, conditions, verifications, actions and relationships are kept in the browser (`platform-store.js`) with an append-only audit trail, and can be exported and imported as JSON. Roles change which tools are shown; they are not a security control on a static site.

## Tests

`node --test platform/platform-model.test.cjs assets/area-model.test.cjs platform/areas.page.test.cjs`
