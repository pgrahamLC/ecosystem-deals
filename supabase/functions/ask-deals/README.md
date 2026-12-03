# Ask Deals agent: switching it on

Ask Deals answers from fixed rules until this function is deployed. Once it is, Claude chooses which of the
site's tools to call (buy list, a property, contracts, distressed owners, the open deal, what-ifs, market data),
the browser runs them against the same engine as the rest of the site, and Claude answers from the results.

The AI key lives only in Supabase. It is never in this repository or on the public page.

## One-off setup (about 10 minutes)

1. **Get an Anthropic API key** at console.anthropic.com → API keys. Set a monthly spend limit there.
2. **Deploy the function.** In the Supabase dashboard for the project the site uses:
   Edge Functions → Deploy a new function → name it exactly `ask-deals` → paste the contents of `index.ts` → Deploy.
   (Or, with the Supabase CLI: `supabase functions deploy ask-deals`.)
3. **Add two secrets** (Edge Functions → Secrets):
   - `ANTHROPIC_API_KEY`: the key from step 1.
   - `ASK_PASSCODE`: a passcode you choose. Anyone using the agent types it once per device.
4. **Check it.** Open the site, click Ask Deals. The header shows "AI agent locked". Ask a question, choose
   "Ask the AI agent", enter the passcode. The header changes to "AI agent on".

## Team deals (the Save deal button)

The same function keeps the team's saved deals, so a deal saved on one computer can be opened on another.

- **Switching it on:** deploy this version of `index.ts` (step 2 above). Nothing else to set up: the function
  makes a private storage bucket called `team-deals` the first time it is used. It needs only `ASK_PASSCODE`,
  so it works even before the Anthropic key is added.
- **Using it:** on the Model, **Save deal** saves the open deal under its name. The first save on a computer asks
  for your name and the passcode. Saved deals are listed under **File**, **Team deals**, with who saved each
  one and when. Saving a name again replaces the earlier copy.
- **Who can see them:** anyone with the passcode can open, replace or remove any team deal. The bucket is
  private and only this function can read it. Nothing is added to the public site or this repository.
- **Until it is deployed:** Save deal still works, but only saves in that browser.

## Optional secrets

| Secret | Default | What it does |
|---|---|---|
| `ASK_MODEL` | `claude-opus-5-5` | The Claude model. |
| `ASK_EFFORT` | `medium` | `low`, `medium` or `high`. Lower is faster and cheaper. |
| `ASK_WEB_SEARCH` | off | Set to `1` to let it search the web for things the site does not hold. |
| `ASK_ALLOWED_ORIGINS` | the live site | Extra site addresses allowed to call the function, comma separated. |

## What is sent where

- The question, and whatever the tools look up to answer it, go to Anthropic's API under your key. That includes
  a deal open in the Deal model if the question is about it.
- Conversations are not stored. They live in the browser tab and are dropped on Clear or reload.
- Deals saved with Save deal are stored in the project's own Supabase Storage, in the private `team-deals` bucket.
- If the main model declines a request on safety grounds, the API retries it on a fallback model automatically.

## What it can do

21 tools. Look-ups: the buy list (including check-first and no-contract), one property, a 300-run simulation, a
side-by-side comparison, contracts, distressed owners, private lenders, a lead's offer, a hypothetical underwrite,
sold prices, market facts, the 14 hurdles, the open deal and what-ifs on it. Actions, all inside the user's
browser and reversible: build a deal in the Deal model, switch its scenario, export the dashboard or Excel model,
add a property to the decision note, save a property's figures, filter Leads to a lender, open a screen.

A job can take up to 25 model calls. The pane shows each step live, has a Stop button, and lists the actions
taken under the answer. Four one-click jobs appear when the box is empty.

## Safety rails

- Passcode checked before any model call and before any saved deal is read or written; only the live site's address is allowed to call the function.
- The page can send only user and assistant turns. The instructions and the tool list are fixed in `index.ts`.
- Look-up tools are read-only. Action tools change only the user's own screen or browser storage, report
  what they changed and how to undo it, and are listed back to the user. No tool can publish, email, bid or
  contact anyone.
- Each question is capped at 25 model calls, and the user can stop it at any step. If the function is down or busy, Ask Deals falls back to the
  site's own rule-based answer.

## Tests

`node --test supabase/functions/ask-deals/handler.test.mjs` (the function) and
`node --test assets/ask-agent.test.cjs` (the tools and the loop, with a simulated model).
