# Area market intelligence

One JSON file per area, shown on the platform at `platform/#intel/areas/<key>` (Market Intelligence → Area profiles).
`index.json` lists the areas. `assets/area-model.js` reads a file and does the arithmetic (changes, totals, gross yields,
LHA against market rent); `assets/area-model.test.cjs` checks every listed file.

The repo is public. An area file holds area-level figures only: no deal, address, full postcode, asking price,
contract rent or unit mix. `AreaModel.validate` refuses deal-level keys and the tests refuse full postcodes.

## Adding an area

1. Copy `_template.json` to `<key>.json` and add a line to `index.json`.
2. Fill `councils` (ONS codes), `region` (a region in `data/market/forecasts.json` `regions`), `postcode_area`, `forecast_area`,
   `brma` and `districts_spec` (for example `TS1-TS29`).
3. Sold prices: `node scripts/market/area-prices.mjs <key>` fetches HM Land Registry Price Paid for each district and writes
   `prices.area_by_year`, `prices.council_by_year` and `prices.districts`. It needs access to landregistry.data.gov.uk.
4. Fill the rest from the sources below, keeping the same field names. Every block names a `source` id from `sources`;
   every source has a title, publisher, https link, reference period and a `published` date (or `retrieved` when the
   publisher gives none). Where a figure is not published, use `null` and add a line to `gaps`. Never estimate a missing figure.
5. Set the area's region code in `contracts.frameworks_region` (for example `TEES`). Frameworks are read live from the
   weekly framework sweep register (Partners `frameworks.json`) and filtered by that code; do not copy them here.
6. Where the area's nation does not publish a block on the same basis (Land Registry, MHCLG, RSH and IoD tables cover England,
   and Land Registry also Wales), give the block `"not_applicable": "<reason>"` and empty `rows` instead of a source, and add a line to `gaps`.
7. Where the area spans more than one BRMA, `rents.lha` holds the main BRMA in `monthly` and the others in `other_brmas`.
8. Run `node --test assets/area-model.test.cjs platform/areas.page.test.cjs`.

## Sources used for each block

| Block | Source | Where |
|---|---|---|
| prices.* | HM Land Registry Price Paid Data, category A | landregistry.data.gov.uk/app/ppd |
| prices.ons, rents.ons | ONS housing prices and private rents in your local area (UK HPI, PIPR) | ons.gov.uk/visualisations/housingpriceslocal/<LA code>/ |
| rents.lha | DWP Universal Credit LHA rates for the year, by BRMA | gov.uk |
| rents.listings | Asking rents by postcode district | home.co.uk/rental-prices/postcode/<district>/current |
| yields.evidence | Published yield guides and transactions with a link and date | Knight Frank, Allsop, REIT results |
| demand.homelessness | MHCLG statutory homelessness detailed LA tables (A1, A2P, A2R, MD1, TA1) | gov.uk, quarterly |
| demand.asylum | Home Office Asy_D11 support by local authority | gov.uk immigration system statistics, quarterly |
| demand.waiting_list, supply.council_stock | MHCLG Local Authority Housing Statistics (cc1a-cc5aa, a1a, a2ia, a4c, a4d, b2aa) | gov.uk, annual |
| demand.population | ONS mid-year population estimates (Nomis NM_2002_1) | nomisweb.co.uk |
| demand.claimant | ONS claimant count (Nomis NM_162_1) | nomisweb.co.uk, monthly |
| demand.deprivation | English indices of deprivation 2025, File 10 | gov.uk |
| supply.rp_stock | Regulator of Social Housing PRP LA trend tool | gov.uk, annual (October) |
| supply.programmes, contracts.evidence | Council committee papers | council websites |
| contracts.awards, contracts.notices | BIP Tracker (Find a Tender, Contracts Finder) | app.bipintelligence.com |
