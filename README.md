# See See Trading AI v0.5 foundation

## What this build does
- Browser-based paper trading only. No real broker orders are sent.
- Uses public Binance market data for BTC, ETH, SOL and XRP via REST + WebSocket.
- Uses Twelve Data for EUR/USD and GBP/USD when you provide your own API key.
- Multi-timeframe rule engine: 1-minute, 15-minute and 1-hour EMA trend alignment, RSI, ADX and ATR.
- The engine can return HOLD and is designed to wait rather than force entries.
- Demo position sizing targets 0.5% of the current account balance per trade.
- Daily loss lock is fixed at $1,000 for the $10,000 starting demo balance. When net daily P/L (realised plus floating) reaches the limit, the app closes open paper positions and disables auto-trading until the next local calendar day.
- Trailing stop activation after a 1R favourable move; 2R initial take-profit.
- v0.3/v0.2 closed trade history is migrated into v0.4. A fresh $10,000 demo balance is created; old open positions are archived rather than carried forward.

## Important limitations
- This is a deterministic, rule-based paper-trading engine, not a trained AI and not a profitability guarantee.
- Crypto data is real public exchange data, but simulated fills, spreads and slippage remain approximate.
- Forex requires a Twelve Data API key. Add it in the dashboard. API quotas and CORS availability depend on the provider and account plan. The key is stored in this browser's local storage and is NOT appropriate for production/live trading.
- The browser must remain open for automated paper-trade monitoring. Closing the browser stops the engine. This static PWA cannot reliably trade in the background.
- This version has no broker integration and cannot trade real money.
- Daily loss can exceed $1,000 due to price gaps, data delays and simulated execution slippage; the limit is a circuit breaker, not a guaranteed maximum loss.

## Deploy to Vercel
1. Extract this ZIP.
2. Upload the contents of `ai_trader_demo` into the root of your GitHub repository, replacing the old files.
3. Import/deploy the repository in Vercel as a static site (Framework Preset: Other; Build Command blank; Output Directory `.`).
4. Open the HTTPS deployment in Chrome. On Android, use Chrome menu > Install app / Add to Home screen.
5. The app migrates v0.3/v0.2 history from browser local storage on the same device and browser. Deploying a new site does not transfer local storage between devices or browsers.

## Forex feed
The platform owner stores the Twelve Data key in Supabase Edge Function Secrets as `TWELVE_DATA_API_KEY`. Signed-in users request candles through the authenticated `market-data` Edge Function. Never place the provider key in frontend code or the browser's local storage.

## Testing checklist
- Verify Binance feed status and candle timestamps.
- Add Twelve Data key and verify Forex feed status.
- Keep the browser open and enable Auto-trading.
- Expect HOLD when candles are insufficient, feed is stale, trend/timeframes disagree, or the daily limit is locked.
- Export CSV after a meaningful paper-test period and evaluate expectancy, drawdown, profit factor and performance by market/timeframe before considering any broker integration.


### v0.4.1 market-feed compatibility update
- Crypto candles now load from `https://data-api.binance.vision/api/v3` and refresh by REST polling every 15 seconds. This avoids dependence on Binance WebSocket ports that may be blocked on some mobile networks.
- 15-minute and 1-hour candles refresh every five minutes.
- Service-worker cache version was bumped so browsers fetch the updated app files.


## v0.5 public platform foundation
- Adds a registration/sign-in/password-reset interface using Supabase Auth when configured.
- Adds Supabase SQL schema for user profiles, individual $10,000 demo accounts, trade history, broker connection metadata, and per-user demo state with Row Level Security.
- Adds broker integration architecture notes for Deriv OAuth, Binance user-authorized API access, and OANDA.
- Existing browser demo engine and its v0.4 history migration are retained. Existing local trade history is NOT automatically imported into a cloud account; a verified migration flow is still required.

### Activate Supabase (platform owner action required)
1. Create a Supabase project.
2. Run `supabase/schema.sql` in the Supabase SQL Editor.
3. Copy the Project URL and publishable key into `supabase-config.js`. The publishable key may be used in the browser only with RLS enabled. NEVER put a Supabase secret/service-role key in browser code.
4. In Supabase Auth settings, configure allowed redirect URLs for your Vercel domain and enable email confirmation.
5. Deploy the updated files. Test signup, email confirmation, sign-in and password reset.

### Current release limitations
- If Supabase credentials are not configured, registration/login remain visibly in setup-required mode; users can enter the local demo preview.
- The v0.5.1 update adds a per-user cloud demo-state row protected by Supabase Row Level Security. This is still a virtual demo ledger, not a broker account.
- Deriv, Binance and OANDA adapters are architecture/planning only. No broker credentials, OAuth app IDs, token vault, order router, or live order execution are configured.
- Live trading is disabled. Do not accept customer funds or enable live orders until broker integrations, security reviews, regulatory approvals and controlled testing are complete.
- This static Vercel app cannot run a reliable always-on trading worker. A server-side execution service and monitoring are required.


## v0.5.1 multi-user account isolation update
- Added separate Live Market, Trading Bot, and Profile pages.
- Added editable profile details, account logout, account-linked feedback, and password show/hide.
- Demo state is stored under each authenticated Supabase user ID and synchronized to the `demo_state` table. Row Level Security restricts each user to their own row.
- The old shared v0.4 browser demo state is never copied into signed-in accounts. Guest preview can still use the old browser history. Existing signed-in accounts without a cloud state start with a fresh $10,000 demo balance to prevent another account's trades from appearing.
- Forex candles are requested through the authenticated `market-data` Supabase Edge Function. The Twelve Data secret stays in Supabase Edge Function Secrets; no key field is exposed in the app.

### Upgrade an existing Supabase project
1. Open Supabase → SQL Editor.
2. Run `supabase/multi_user_upgrade.sql` from this ZIP once. This adds per-user demo state, feedback storage, safe owner-row visibility, and updates the new-user trigger. It does not delete existing profile or trading tables.
3. Confirm your `platform_admins` table still contains your owner UID. The app only displays the owner instructions panel for that registered owner.
4. Confirm the Edge Function named `market-data` is deployed and the `TWELVE_DATA_API_KEY` secret exists. The function must require a valid signed-in user and return Twelve Data candle JSON. Do not put the key in `supabase-config.js`.
5. Keep your existing live `supabase-config.js` values. The ZIP's `supabase-config.js` is intentionally blank as a template; do not overwrite your configured project file with the blank template.
6. Upload the updated `index.html`, `styles.css`, `app.js`, `auth.js`, and `sw.js` files to the root of the existing GitHub repository. Upload `supabase/multi_user_upgrade.sql` to the repository's `supabase` folder if you want to keep a copy. Do not replace your configured `supabase-config.js`.
7. Wait for Vercel to deploy, then sign out and sign in again. Test with two different accounts. Each account should have its own $10,000 demo state, positions, and history.

### Notes
- Cloud demo state is user-isolated by Supabase Row Level Security. This is a demo ledger, not a broker account or a real-money balance.
- A shared browser profile has one active Supabase session at a time. To test two accounts simultaneously, use separate browser profiles or one normal browser and one private/incognito session.
- Existing shared local demo trades are not automatically assigned to an account because the old browser key did not record which signed-in user created them.
