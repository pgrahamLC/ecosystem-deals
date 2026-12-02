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
- The function stores nothing. The conversation lives in the browser tab and is dropped on Clear or reload.
- If the main model declines a request on safety grounds, the API retries it on a fallback model automatically.

## Safety rails

- Passcode checked before any model call; only the live site's address is allowed to call the function.
- The page can send only user and assistant turns. The instructions and the tool list are fixed in `index.ts`.
- Every tool is read-only except `open_screen`, which only changes which screen is showing. No tool can
  publish, email, bid or contact anyone.
- Each question is capped at 8 model calls. If the function is down or busy, Ask Deals falls back to the
  site's own rule-based answer.

## Tests

`node --test supabase/functions/ask-deals/handler.test.mjs` (the function) and
`node --test assets/ask-agent.test.cjs` (the tools and the loop, with a simulated model).
