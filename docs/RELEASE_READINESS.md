# GritOS release readiness · December 16, 2026

**Hold public release.** This is the candidate branch based on internal build 90. No backend rollout, new signed binary, store submission, published policy or pricing change is included. Leave the older approved build 66 on manual hold. Never deploy every function together from this branch.

## Evidence and limits

- The iOS key from build 90 returned the default RevenueCat offering and both product IDs. App Store Connect returned two US monthly products in Ready to Submit. These checks cover configuration. A sandbox transaction is still required to verify StoreKit availability, entitlement attachments, renewal, restored identity and paid calls.
- The Expo iOS export bundled locally. The bundle, metadata and app configuration were checked against six known private values including the old ExerciseDB key. Rotate the shipped credential at the provider and repeat the check on the signed IPA. Do not print keys in CI.
- The 60 existing regression groups passed in New York, Los Angeles, UTC and Auckland. They include 1,000 labelled **mocked** interpretations, workout generation, scaling, guide controls and saved changes. The new tests exercise App.js and the paywall with simulated native APIs, real local SQLite, mocked HTTP and a local Postgres-compatible runtime. They do not prove a device purchase or live Claude quality.
- npm audit of production dependencies reported 8 moderate findings and no high or critical findings. Review glob and minimatch under the Expo fingerprint and Sentry build tools and uuid under @expo/ngrok. Validate compatible upstream fixes with SDK 58. Avoid automatic major downgrades.
- The GitHub authentication available here lacks workflow write scope. The example in docs/offline-eval.yml.example is ready for an authorized CI maintainer. No CI run is claimed.

## Local gates

Use Node 24 with dependencies from the lockfile. These tests have no dependency on a real user or a production database. The one-time install for the Postgres test is isolated from app dependencies.

```sh
npm run eval:offline
npm install --prefix .expo/release-tools --no-save --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.3.15
npm run eval:database
npm run pricing -- 16 4 100 100
node node_modules/expo/bin/cli export --platform ios --output-dir .expo/release-ios
```

## Pricing decision

Keep US monthly prices for sandbox validation. Offer Pro first. Elite adds higher cloud usage. Both tiers include the coach, library scoring and advanced analysis. Keep local plans, demos, runs and manual activity logging free. Measure how often subscribers reach the Pro limit before expanding Elite benefits or selling annual plans.

| US monthly | Pro | Elite |
| --- | ---: | ---: |
| Store price | $9.99 | $19.99 |
| Apple first-year proceeds observed | $7.00 | $14.00 |
| Apple subsequent proceeds observed | $8.49 | $16.99 |
| Requests in any rolling seven days | 20 | 80 |
| Requests at saturation in 31 days | 100 | 400 |
| First-year contribution at mean request cost | $6.27 | $11.26 |
| First-year contribution at 95th-percentile request cost | $5.51 | $8.22 |
| First-year contribution under stress | $4.95 | $6.00 |

Each contribution uses first-year proceeds, full usage and a 1% reserve on gross sales. [RevenueCat pricing](https://www.revenuecat.com/pricing/) lists a free threshold of $2,500 in monthly tracked revenue. Reserving the fee at all volumes allows for growth. Check the actual contract and any other tracked apps.

The sample includes 195 nonzero token records from earlier betas. Only counts were used. Mean usage was 4,970 input and 276 output tokens. [Haiku 4.5 pricing](https://platform.claude.com/docs/en/about-claude/pricing) of $1 and $5 per million input and output tokens gives a mean of $0.00635 and an observed 95th percentile of $0.013945 per request. The sample spans tasks and versions and does not establish monthly subscriber demand. The stress case assumes 17,000 input and 500 output tokens at $0.0195. The API caps the serialized request at 16,000 UTF-8 bytes and output at 450 or 500 tokens. Byte count is not a tokenizer guarantee.

The calculator takes Pro count, Elite count, all other monthly costs in USD and percent of allowance used. At an illustrative 80/20 mix and $100 other costs, approximate break-even is 14 paying users at the sampled mean or 20 under stress. At 16 Pro and 4 Elite, stress leaves only $3.20. Replace the example with real hosting, Expo, logging, Apple membership, free-user load, acquisition, support, taxes, refunds and other expenses. Recalculate for each storefront and current provider rates. Positive per-payer contribution cannot guarantee profit. Set a provider spend limit and alerts before giving external access. Monitor actual usage cost per payer, conversion, churn, refunds and unpaid traffic.

## Staged rollout

1. **Separate the environments.** Use an isolated Supabase project, test accounts and sandbox billing. Set PROJECT_URL, ANON_KEY and the matching RevenueCat SDK key for the test binary. Never package service role, provider or RevenueCat secret keys. Confirm the resolved project host before writing. Verify backup restoration and schema drift, especially foreign keys to auth.users and existing account deletion functions.
2. **Configure auth.** Allow only the intended redirects `gritos://auth/confirm` and `gritos://auth/reset` for this app. Check email delivery, link expiry, resend and same-phone [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow) handling. Test on a signed build with the scheme, on cold and warm launches. Changing the scheme requires a native build.
3. **Database.** Start with the initial schema on an empty test project. Apply `supabase/migrations/20261216_release_access.sql` once after checking the actual schema. Confirm grants, RLS, no client tier writes and cascade deletion using disposable accounts. Confirm concurrent requests at the weekly boundary cannot exceed the allowance. The offline Postgres test runs serially.
4. **RevenueCat.** Confirm the default offering maps `$rc_monthly` to `gritos_pro_monthly` and the custom Elite package to `gritos_elite_monthly`. Verify those products grant `pro` and `elite` respectively. Check restore and transfer behavior across unrelated accounts on a shared Apple ID. Require the original account for restores where appropriate. Verify Apple shared purchases and billing grace behavior before enabling either. Apple's current order puts Pro above Elite. [Rank Elite first](https://developer.apple.com/app-store/subscriptions/) and Pro second before release with owner approval.
5. **AI.** Set the function secrets CLAUDE_API_KEY and REVENUECAT_V1_KEY for the matching environment. The latter must support the [subscriber lookup](https://www.revenuecat.com/docs/api-v1/customers). RC_SANDBOX_TESTERS is a comma-separated list of dedicated test account UUIDs allowed to use genuine sandbox receipts. Leave it empty for ordinary production users. Never grant access by email. Account for sandbox review purchases when preparing the review account.
6. **Deploy only claude-proxy-v2 to staging.** Test free, paid, expired, cancelled, refunded, billing retry, outage and quota responses. Use a valid provider key for `npm run eval:coach:live -- 28` with synthetic prompts before the full suite. That script bypasses the proxy, so also run signed-in end-to-end tests. Check that short messages cannot change a workout before preview and confirmation. No raw chat belongs in the new usage rows or error responses.
7. **Coordinate cutover.** The new client calls only the versioned endpoint. Once staging passes, plan the production database and v2 rollout and a tested replacement beta. The old `claude-proxy` source returns 426 and would disable cloud coaching for build 90. Deploy it only at the announced cutoff. Leaving the old live endpoint active preserves its untrusted rate limits and logging. Confirm the old endpoint has been retired before public release. On failure disable cloud traffic, preserve local workouts and use a tested secure rollback. Never re-enable unmetered requests.
8. **Privacy and operations.** Review and publish the policy and support drafts with the matching binary. Check URLs signed out, update Apple's privacy answers, document retention and clean up legacy chat excerpts separately with approval. Verify handling of deletion requests with RevenueCat, Sentry, backups and other devices. The client deletes local records on this phone and the RPC deletes Supabase records. It cannot cancel Apple billing or remove independent provider records. Verify [AI disclosure and permission](https://developer.apple.com/app-store/review/guidelines/#privacy) and [account deletion](https://developer.apple.com/support/offering-account-deletion-in-your-app/). Test monitoring and recovery, latency, peak concurrent load, limits and provider failures.

## Physical and review gates

- [ ] Upgrade from build 90 while signed in. Verify A's history, plans, local chat, injuries, GPS logs, equipment, preferences and paid state. Sign out, sign in as B, relaunch offline, then switch back. The old database has no owner field. Migration assumes the restored account owns it. Signed-out legacy records remain unclaimed on disk. Review shared-device cases before migration. Local SQLite and preferences rely on device protection and are not separately encrypted.
- [ ] Fresh install, new account, expired and invalid links, login outage, recovery, reinstall and deletion from setup and Settings. Fail a deletion request, retry and interrupt local cleanup. Confirm the old session cannot access live data. Use a disposable account only.
- [ ] Real sandbox purchases for both tiers. Test cancellation, restore after reinstall, upgrade, downgrade, renewal, expiry and refund. Compare app, RevenueCat and server observations. Verify neither another account nor another Apple ID inherits access. Check localized prices, subscription management and privacy links.
- [ ] Decline, accept and withdraw cloud sharing. Confirm the network behavior for both chat and activity entry. Send a synthetic issue with optional text off and on. Match the recorded preview to the receipt and test cancellation and offline retry.
- [ ] Test recovery for leg soreness, multiple sore regions and possible injury, full-day swaps with adjacent workouts, delegation, bench adjustment, Undo and persistence after reopening. Complete a real week including calendar start, ongoing rollover, deloads, equipment caps, missed reps, named and timed WODs. Get form and load guidance reviewed.
- [ ] Small phone, iPad, large text, keyboard, offline media, interrupted timers, audio, locked-screen GPS, denied permissions, battery and saved runs. Check relaunch and task cleanup after sign-out.
- [ ] Confirm commercial rights for SugarWOD, cached provider media and photos. Clear unresolved rights before release. Verify signed SDK and privacy manifests. Resolve the store name suffix, update phone and tablet screenshots, reviewer access, review notes, territories, agreements, tax, banking and the two paid products.
- [ ] Record the approved commit and exact tested build. A separate release decision is required before replacing Apple's current selection, submitting for review or releasing to customers.
