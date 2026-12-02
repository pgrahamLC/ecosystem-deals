# Site audit and partner synergies — 1 December 2026

Scope: the Deals site (`index.html` and `assets/`), the Plan 2 page (`plan2/`), the data files in this repo, and the copies of the Partners-site data (`frameworks.json`, `partners.json`). Everything below was checked against the files in the repo on 1 Dec 2026.

## What was built

**Contract Engine** (`engine/`, served at `/engine/`, linked from the Deals nav as "Contract Engine ↗"). It joins the two sites into one flow:

1. **Contracts**: current (tender open, open to join, live) and upcoming frameworks, with a priority score out of 100 (value, can we get in, partners on it, how clear the ask is, sites we can buy).
2. **What they want**: home type, beds, towns, term and rent basis read off each framework, and the search the scraper runs for it.
3. **Sites found**: live auction lots and agent block listings matched on place and home type.
4. **Underwrite**: every matched site is run automatically through the Deals monthly model (`assets/quick-model.js`) and the 14 hurdles (`assets/gates-model.js`). It shows a bid ceiling (the highest price with no hurdle failing), a price × rent-share sensitivity grid, and a handoff to the Deals deal sheet.
5. **Partner synergies**: which partners hold which live contracts, which of our clearing sites are in their towns, their financial flags, and a next action.

Results on today's data: 36 current or upcoming contracts, 406 live residential sites screened, 208 matched to a contract, 164 underwritten, **31 clear every numeric hurdle**. 24 of the 31 have a guide in line with their area; the other 7 are flagged as possibly too low. None pass 14 of 14 yet, because gates 4 and 6 wait on IC ratification (December 2026) and gate 14 needs a signed lease on file.

How the engine fills the gaps:

- Contract income is the 2026/27 Local Housing Allowance for the bed count. Rent to us is 80% of it, which is the highest share that still clears gate 13 (1.25x operator cover).
- Owner costs are 12% plus a 1.5% LC fee. Purchase costs are 6.8%, plus a 1% LC acquisition fee and 5% for works.
- The debt rate, exit yield and hold come from the hurdle anchors, so profit on cost is tested over the same 3 years as its threshold.
- Every assumption can be changed on the page. Confidence A, B or C says how much of a row is assumed.

Tests: `node --test engine/engine-model.test.cjs` runs 10 tests, including a full build on the repo data.

## Audit findings

### High: these change decisions

| # | Finding | Evidence | Status |
|---|---|---|---|
| 1 | **Plan 2 cannot produce a verdict.** It fills rent only when a framework states the rent paid to the owner, and none of the 45 do. Opex is left blank. Even a perfect deal clears at most 6 of 14, because it never supplies unlevered break-even, payback, operator cover or the post-tax cash flow. | `MatchModel.buildRequirements`: 0 of 45 have an owner rent. A best-case run of `runUnderwrite` clears 6. | The Contract Engine replaces this flow. Plan 2 is left in place. |
| 2 | **136 live lots have a guide price that was never turned into a number.** These come from Countrywide (55), Barnard Marcus (45), Town & Country (17), Pugh (9) and Hollis Morgan (9). That is more than the 82 live lots that do have a numeric guide, so most of the pipeline was hidden from every price-based screen. | `data/auctions/lots.json`: `guide_price` is null but `guide_price_text` holds values like "£70,000+". | **Fixed** in `scripts/auctions/core.mjs`. A single figure such as "£70,000+" now becomes the guide; ranges stay null, as before. There is a new test. The data updates on the next collector run. |
| 3 | **127 source URLs are shared by more than one live lot.** These are search or listing pages (Town & Country, iamsold, Countrywide), not lot pages. Anything keyed on `source_url` mixes up lots: the Plan 2 supply ids and the guide lookups both do this. | Counted on lots with status `upcoming`. | The engine keys rows by lot index. The collector should store the lot page URL. |
| 4 | **310 of 470 upcoming lots have no auction date.** Pugh accounts for 122 of them. Deadline-driven views cannot rank these lots. | `auction_date` is null. | Open. Fix in the source adapters. |
| 5 | **The Local Housing Allowance mapping overstates rents outside Central Greater Manchester.** `assets/rent-gap.js` maps every OL, BL, WN and SK postcode to the Central Greater Manchester rate. Bolton, Wigan, Oldham and Rochdale each have their own, lower rate. GL maps to Cheltenham, and BS20+ (North Somerset) maps to Bristol. | `councilFromPostcode` in `assets/rent-gap.js`. | The engine marks these areas as proxies and cuts the rate by 10%. Fix: add those rate areas to `data/rent-scenarios.json`. |

### Medium

| # | Finding | Status |
|---|---|---|
| 6 | Four rent tests failed after the October ONS refresh, because they pinned September figures. | **Fixed.** The tests now read the open-market figures from the stored book, and the official-table test is updated to the Oct 2026 values. All 178 tests pass. |
| 7 | Stale copies of Partners-site data: `partners.json` and `presence.json` are dated 15 Oct, `operators.json` and `demand.json` 14 Oct, `prices.json` 13 Oct and `blocks_for_sale.json` 22 Oct. `frameworks.json` is current (30 Nov). | Open. The engine reads the Partners site live and falls back to the repo copy. The status bar shows which one it used. |
| 8 | The 30 Nov frameworks refresh says Find a Tender rate-limited the scan, so notices from 15 Oct to 6 Nov were not scanned. Tenders from that window may be missing. | Open. Re-run that window. |
| 9 | 386 of 1,247 lots in `lots.json` are marked stale. They are filtered out, but they make the file bigger. | Open. Consider archiving them. |
| 10 | 8 matched lots have guides implausibly low for their district. For example, Flat 87 Southmoor (M23) is guided at £37k, 14% of the M23 median. Two Shirehampton (BS11) lots are guided at £50k, 17% of the BS11 median of £298k. Guides this low usually mean shared ownership, a short lease, a ground-rent interest or a part interest. | The engine flags any guide under 35% of the district median, gives it confidence C, and keeps it out of the top lists and the headroom total. |
| 11 | Gates 4 and 6 are hard-coded "IC to ratify". No deal can show 14 of 14 until the December 2026 IC sets the multiple scale and the cheque. | Waiting on IC. The engine shows these gates as "IC to ratify", not as fails. |

### Low

- `index.html` is a single 459 KB file with inline scripts, which makes it hard to review and test. New work in `engine/` is kept as separate, testable modules.
- The Supabase anon key in `index.html` is the public key and is expected. Check that row-level security is on for the `owners` table.
- The Partners site does not publish `presence.json` or `provider_offers.json` (they return 404), so both sites depend on the copies in this repo.

## Synergies: ecosystem partners × deals

Where contracts, partners and our sites line up today (current figures are on the Partner synergies tab):

- **North West Supported Accommodation FPS (TC160)**: open to join, £410m, 51 partners. 22 Greater Manchester sites clear the numbers, the most of any contract.
- **Bristol Emergency Accommodation Open Framework DN677298**: open to join, £96m, 26 suppliers. Housing Network, Ashley Community Housing and Bell Hill Housing already have homes called off, and 9 Bristol sites clear.
- **GM Empty Homes and Leasing Programme**: open, £10.6m, 400 homes. It names every GM borough, so it covers Bolton, Salford, Oldham and Rochdale lots that the Manchester-only schemes miss.
- **Tenders closing in the next 45 days**: Bristol Respite Rooms (16 Dec 2026), Bury High Needs 16+ (21 Dec 2026), Rochdale Prevention Accommodation (5 Jan 2027). All are partner-led. They need an operator partner with the site attached.

Partners to call first (highest synergy score):

1. **Housing Network**: holds 4 live contracts (CAS3 South West, EA DN677298, EA blocks, GM P-0816) with homes called off, £51.9m turnover. It covers both Bristol and Manchester, so it is the widest outlet for our clearing sites.
2. **Clearsprings**: AASC asylum (live, £15.3bn projected) and Gloucestershire 16+, with homes called off, £1.4bn turnover. The strongest covenant. FACT will re-procure AASC, so line up stock now.
3. **Ashley Community Housing**: EA DN677298 and STAF DN792893 in Bristol, with homes called off.
4. **Step-Up Supported Living** (16+ frameworks in GM, South Gloucestershire and Gloucestershire) and **CCP** (Gloucestershire 16+, the South Gloucestershire DPS and refugee support). Neither has a recorded call-off, so confirm one before offering sites.

Structural synergies to build on:

- **The rent-share rule is the link between the two sites.** Gate 13 needs 1.25x operator cover, so the most we can take is 80% of what the provider is paid. Lease terms agreed with Partners-site operators should start from that figure.
- **Contract term against gate 14.** 16 of 45 frameworks state a lease term, and only 2 state it as a single figure. Manchester long-term TA (10 years + 1 day) meets the 7 years gate 14 needs. Wigan's lease management service (usually 5 years) does not, so the engine fails Wigan matches on term. Others are short or open-ended (Bristol EA spot purchase to 6-month blocks). Ask partners for a 7-year-plus head lease, or the deal fails gate 14 even when the numbers clear.
- **Partner towns are the scraper's search list.** Feeding partner cities and framework towns into the auction collector's coverage would raise the number of matched sites, since today 198 live residential sites match no contract.

## Dashboard review from the rendered site (2 Dec 2026, executive and institutional-investor lens)

I clicked through every tab of `index.html` and the Contract Engine in a browser.

**Fixed now**

- The header showed a raw `error: Failed to fetch` when any live source failed to load. It now says some live data could not load and that the figures are from the last saved files.
- The Contract Engine link was dropped when `assets/focus.js` rebuilt the nav. It is now in the main bar as "Contract Engine ↗".
- The Contract Engine is cut to three tabs: **Buy list** (what to buy and the most to pay), **Contracts** (who we are buying for, with links, rent and term), and **Property** (verdict, income-to-cash bridge, price that works, contracts it could serve, the 14 hurdles, decision-note export). The overview charts, the partner tab, the method page and most explanatory text are gone.
- Max bids more than twice the guide, or guides under 35% of the area median, are moved to "Check first" so they cannot sit at the top of the buy list.

**Still open on the Deals dashboard**

1. **Too many entry points.** There are 7 top tabs and 6 more under More. An executive cannot tell where to start. Suggest the Contract Engine as the landing page, with Board and Comps kept for analysts.
2. **"Not yet recorded" when data failed to load.** On Find, the lead counts say "Not yet recorded" when the lead database is unreachable. That reads as "there are none". It should say "Could not load".
3. **Board repeats itself.** "Live location" appears as a tile and again as a full card directly below it.
4. **Empty "Caveats" bars** sit at the top of Deal and Go / No-Go with nothing in them until clicked.
5. **The "Ask Deals" floating button covers content.** It sits over status pills on Board and Go / No-Go.
6. **The "Sources and caveats" control in the Find footer renders as a broken white box.**
7. **The Deal tab starts blank.** "Still needed: year one rent, opex, purchase price." From a property in the Contract Engine, "Open in Deals" now fills these.

## Model section audit (Deal tab), 2 Dec 2026

The Deal tab stacks **three panels with 130 inputs**. The hurdle test and the full model share one set of inputs (`UW.state`), so in practice there are **two models**: the quick model and the hurdle test / full model. The quick model's advanced lease and capex block is collapsed by default.

| Model | Where | Inputs |
|---|---|---|
| Quick model: "Price, rent, debt and exit" plus "Lease, areas, capex and debt timing" | `assets/quick-deal.js` on `assets/quick-model.js` | 43 |
| Hurdle test: "The decision" / "Test a deal" | `assets/gates.js` on `assets/gates-model.js` | 37 |
| Full underwriting model (`uw_*`) | `index.html` | about 50 |

### The same input has different defaults in each model

| Input | Quick model | Hurdle test | Full model | Hurdle anchors (`gates.json`) |
|---|---|---|---|---|
| Purchase costs | 6.8% incl. SDLT | 3.6% fees + SDLT computed separately | same as hurdle test | — (consistent once SDLT is added; labels differ) |
| Interest rate | 6.5% | 7% (plus a separate 6.5% "test interest rate") | 7% | 6.5% |
| Exit yield | 6% | 6% | **4.5%** | 6% |
| Sale costs | 2% | 3% | 3% + 8.6% "exit purchaser-cost adjustment" | — |
| Hold | Dec 2026 to Dec 2031 (5 years) | 36 months | 3 years | 3 years |
| Rent growth | 0% | none | **4% a year, stepped** | none: hurdle 1 requires no growth |
| LC fees | none | three fields: on purchase, yearly % of all-in cost, on sale | none | — |

The same deal therefore gives different answers depending on which panel you use. The 4.5% exit yield and 4% rent growth in the full model flatter returns and contradict hurdle 1.

### One idea, many names and formats

- **Running costs:** called "Opex, % of rent", "Running costs, % of rent" and "OPEX". One field accepts "10 or 10%".
- **Loan:** "Loan, % of price", "Loan share of the price, %" and "Loan, % of the price".
- **Exit:** "Exit yield" vs "Sale yield". "Purchase costs" vs "Acquisition fees". "Year one rent" vs "Total year one rent".
- **Time is entered five ways:** month and year dropdowns (entry and exit), a month number ("Completion month 18"), "Hold, months" (36), "Operating hold years" (3), and a date picker ("Start date").
- **Plain text boxes:** most numeric inputs are text boxes, so "£100k", "10%" or "1,000,000" behave differently from field to field.
- **Gross or net rent:** a choice in one model, absent from the others.

### Proposed fix: one model, one input panel

Five groups, every rate as a %, every amount in £, time in months from completion:

1. **Price:** price (or net initial yield), purchase costs incl. SDLT, LC acquisition fee, works.
2. **Income:** rent a year, rent basis, running costs % of rent, LC asset fee, void months, lease term and break.
3. **Debt:** LTV, rate, interest only or repaid, arrangement fee.
4. **Exit:** hold (months), exit yield, sale costs.
5. **Hurdle settings:** read from `data/market-entry/gates.json`. Shown, not retyped.

Defaults would come from a single file, so the Deal tab, the Contract Engine and the decision note always agree. The advanced items (headlease, ground rent, service charge, refinance, construction loan, shared-ownership split) would sit in one collapsed "Advanced" section.

**Fixed on 2 Dec 2026:** the hurdle test / full model defaults now match the hurdle anchors and the quick model: rent growth 0% (was 4%), exit yield 6% (was 4.5%), interest 6.5% (was 7%). Saved deals keep their own values. Still open: one input panel for both models, and consistent labels.

## Dashboard redesign (2 Dec 2026)

- **Nav:** Board, Leads, Deal, Comps, Contract Engine. Find and Go / No-Go move under More with Map, Local OMV / LHA and Demand.
- **Board:** six headline tiles, a "start here" strip to the Contract Engine, and key points up top. Live location, what we buy, contracts and deadlines, pipeline, the auction price screen and market detail are each a collapsible row with the answer in its header. Each viewer's open rows are remembered.
- **Leads:** one header with A/B/C counts. The map and list sit straight under the filters and are never folded.
- **Everywhere:** caveats moved to the foot of each page, the footer "Sources and caveats" shows as a link, there is room under the content so "Ask Deals" never covers it, and "Loading…" replaces "Not yet recorded" while data loads.

## Deal tab: one set of numbers (2 Dec 2026)

- `assets/deal-sync.js` links the quick model and the 14-hurdle test. Price, rent, running costs, loan %, interest, exit yield, sale costs and the hold now sync both ways. Purchase costs are not linked: the quick model's 6.8% includes stamp duty, while the hurdle test adds stamp duty itself.
- **Same defaults across the quick model, the hurdle test and the Contract Engine:** 6.5% interest, 6% exit yield, 3% sale costs, 3-year hold, no rent growth.
- **Same labels:** "Running costs, % of rent", "Loan, % of price", "Interest rate, %", "Exit yield, %".
- **Still separate:** the full underwriting model under "Show detail" keeps its own extra inputs (unit mix, shared ownership, deposit and SDLT mode). Its core defaults now match the anchors.

## Collector: dates and lot links (2 Dec 2026)

- **Fixed:** a lot with no date now takes the date written into its link (`/auctions/15-december-2026/…`). This covers Barnard Marcus's 45 live lots on the next run.
- **Pugh (122 live lots, no dates):** checked on the live site. The lot pages carry no auction date in their HTML; it is loaded by script from Pugh's bidding platform. A parser change cannot recover it. It needs Pugh's platform data feed.
- **Town & Country (17 lots, search-page links):** the site draws its lots with JavaScript on the EIG platform, so the plain HTML has no lot links. It needs the platform's lot feed or a browser-based collector.
- **Countrywide:** 55 of 56 live lots already link to their own page. The missing dates have the same cause as Pugh.

Until then, these lots stay in the Contract Engine with their guide price, but with no auction date.

## Executive walkthrough, 2 Dec 2026

Every screen loaded with live data and checked for errors, blank panels and unclear wording.

### Fixed in this pass
- **Ask Deals** now answers the core questions from the Acquisitions engine:
  - what to buy, and the max bid for a named street;
  - contracts opening next and contracts by area;
  - who is in receivership or administration, and the signs of distress;
  - S106.

  Before, these all got "I could not match that", and "which properties pass" returned the hurdle list. The "wider AI" server function is not deployed, so its button is now hidden.
- **Leads:** an always-visible "Signs of distress" key (A/B fact, C warning signs, D not distress, S106). Each lead in the list shows its own signals as chips. Each opened lead shows the contracts it could serve and the max offer.
- **S106:** labelled "S106 · not for us" instead of silently hidden:
  - listings that state S106 or shared ownership;
  - owners that are registered providers (for example a shared-ownership landlord in band A);
  - planning schemes with an affordable element.

  Never underwritten. Acquisitions states the excluded count.
- **Naming:** the main site is now "Acquisitions platform", not "Distressed acquisition". "Contract Engine" is replaced with Acquisitions. The Market "Pipeline" row was mislabelled "Deals in progress" and is now "Planning pipeline" with scheme counts. "ONS geography" now reads "Open market rent geography".
- **Map:** the map library loads from a pinned, allowed CDN. The error message, previously blank, now gives a reason.
- **Insolvency status:** Leads says plainly when the weekly Companies House check has not run yet, using a placeholder file until the first run.

### Recommended next
1. **One shell:** Acquisitions and the main site have different headers and navigation. Merge them into one header with one menu.
2. **"This week" strip on the Start page:** new passes, new insolvencies, contracts closing, new BiP notices. This needs a weekly snapshot to compare against.
3. **Shared notes and stages:** IC notes, assumption overrides and Go/No-Go ticks live in one browser. Move them to the shared database.
4. **Deal model:** the form runs to about 3,700px. Keep Entry, Income and Debt open and fold the rest.
5. **Analyst tools:** Local OMV/LHA, Go/No-Go and Map are dense and jargon-heavy. They are fine for analysts but should stay out of the executive route.
6. **Ask Deals button:** it overlaps right-aligned summaries on some screens. Make it smaller, or dock it to the header.
7. **Wider AI:** deploy the `ask-deals` server function if open questions (beyond the site's files) are wanted.
