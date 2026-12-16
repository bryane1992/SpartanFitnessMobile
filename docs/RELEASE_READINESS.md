# GritOS release readiness · December 16, 2026

**Hold public release.** This is the candidate branch based on internal build 90. US monthly prices and introductory offers were updated on unsubmitted products. The linked production project serves reporting, account access controls and the V2 coach alongside the earlier beta endpoint. Public review, release and policy publication are still pending. Leave the older approved build 66 on manual hold. Never deploy every function together from this branch.

## Build 92 startup fix

**Skip build 91.** It can fail before registration of the Expo root because the exercise guide reads an undefined `SCREEN_WIDTH` while creating styles. This happens before the account restore screen or the React error boundary can appear. The guide now uses the container width. [Expo build 92](https://expo.dev/accounts/bryane92/projects/spartan-fitness/builds/1964d678-b3e0-427b-9d04-a111b78716b0) uses source revision `ae2b778e6cf3f64d6458867e6a75d45b557be5c6`.

Apple validated [1.0.0 (92)](https://appstoreconnect.apple.com/apps/6762285446/testflight/ios/ff62d21a-7353-4d66-bf0e-ca2021f15365) and listed it in the existing Team (Expo) group with status `IN_BETA_TESTING` on December 16. No external beta or public review was requested. The signed IPA uses SDK 27.2 and passed the identifier, provisioning, URL scheme, RevenueCat key and known credential checks. SHA-256 is `83e17cd9cec4230377a010eca0e567f59b646377f1d30aa4d888aee4151c3783`. Disassembly of the Hermes bundles from builds 90, 91 and 92 showed zero, one and zero global reads of `SCREEN_WIDTH` respectively.

The new offline startup check imports the app entry point and the 69 local modules in its startup path with native services stubbed. It reproduced the error with the build 91 guide and passed on the replacement. The older session tests mocked the screen modules and missed the error. The full suite passed 73 offline checks plus the separate database suite. Actual iPhone startup and history preservation still need confirmation.

For the upgrade test, leave the existing installation and session intact. Update through TestFlight, open GritOS, check the plan and history, then open an exercise guide and return to the workout. Check that the same data appears after a cold launch. Continue with the sandbox checklist below.

## Build 91 internal testing

The iOS source revision is `af28d1133cfcf60f378b3ced1b2cd222cc4be651`. [Expo build 91](https://expo.dev/accounts/bryane92/projects/spartan-fitness/builds/1a9ed354-aa35-4cdd-a483-bd1c915a24ef) targets internal TestFlight testing. The signed IPA uses iOS SDK 27.2 and the expected bundle identifier, provisioning profile, URL scheme and RevenueCat Apple key. Its SHA-256 is `99cff0bf3bfa9e928ece68ee78a29a13d0b8dfb6e74a2f96b0d39241a3838929`. Apple processed the [TestFlight build](https://appstoreconnect.apple.com/apps/6762285446/testflight/ios/b9b1e570-c1a4-40f4-be54-2712070982cd) as valid on December 16. Apple listed build 91 in the existing internal Team (Expo) group with status `IN_BETA_TESTING`. No external beta or public review was requested.

**Upgrade from build 90 in place while signed in.** If build 91 is already installed, update directly to the replacement without deleting the app. The existing shared database is assigned to the restored account on first launch. Start by checking the current plan and history, then compare membership options in Settings. The earlier owner-specific Elite grant has been removed. Test an Apple sandbox purchase using the confirmed owner account for cloud access. Only this account UUID is currently allowed to use a verified Apple sandbox receipt with V2. A new login or a Test Store receipt alone cannot enable the cloud coach.

- Production smoke tests used disposable identities after local database tests. Generated confirmation and reset callbacks matched the app routes after updating the allowlist. No email was sent. Verify actual delivery and deep links on a phone.
- The V2 service rejected anonymous, malformed and unsubscribed requests. Profile inserts and edits worked. Client attempts to write the tier were denied. Concurrent service-role calls admitted 20 Pro reservations, then 60 more at Elite. Direct user reservations failed. Deleting the disposable account cleared test rows and blocked its previous session.
- The local provider credential failed authentication. The existing authenticated proxy used its own working server credential to test synthetic prompts. The first run matched 26 of 28, including a mobility symptom the app already overrides. After the prompt change all 28 matched. A genuine Apple receipt and a phone are still needed to verify a paid V2 call from the app.

## Evidence and limits

- The iOS key from build 90 matches the GritOS Apple app in RevenueCat. App Store Connect returned two US monthly products in Ready to Submit. Both monthly products now grant the correct RevenueCat entitlements. The Apple credential flags are set. A sandbox transaction is still required to verify StoreKit availability, receipt validation, renewal, restored identity and paid calls.
- The Expo iOS export bundled locally. The bundle, metadata and app configuration were checked against six known private values including the old ExerciseDB key. All 951 entries of the signed build 91 IPA passed the scan for seven known private or test values and key markers. Rotate the previously shipped ExerciseDB credential at the provider and repeat the scan for each build. Do not print keys in CI.
- The membership candidate passed 72 offline checks locally and the separate database suite. The earlier 60 regression groups passed in New York, Los Angeles, UTC and Auckland. They include 1,000 labelled **mocked** interpretations, workout generation, scaling, guide controls and saved changes. The new tests exercise App.js and the paywall with simulated native APIs, real local SQLite, mocked HTTP and a local Postgres-compatible runtime. They do not prove a device purchase or live Claude quality.
- npm audit of production dependencies reported 8 moderate findings and no high or critical findings. Review glob and minimatch under the Expo fingerprint and Sentry build tools and uuid under @expo/ngrok. Validate compatible upstream fixes with SDK 58. Avoid automatic major downgrades.
- The GitHub authentication available here lacks workflow write scope. The example in docs/offline-eval.yml.example is ready for an authorized CI maintainer. No CI run is claimed.

## Local gates

Use Node 24 with dependencies from the lockfile. These tests have no dependency on a real user or a production database. The one-time install for the Postgres test is isolated from app dependencies.

```sh
npm run eval:offline
npm install --prefix .expo/release-tools --no-save --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.3.15
npm run eval:database
npm run pricing -- 80 20 100 100 0 10 5
node node_modules/expo/bin/cli export --platform ios --output-dir .expo/release-ios
```

## Pricing decision

Free includes the first seven calendar dates of the personalized plan, manual logs, GPS, exercise demos and access to recorded history. The preview never starts a charge. It is stored per local account on this phone. Reinstalling or changing phones can reset it. Older beta plans receive a window starting today if the original plan has already begun. Pro and Elite add ongoing plans, adaptive progression, recovery, WOD scoring, Coach Charlie and advanced analytics. Elite increases the shared chat and activity allowance.

| US membership | Pro | Elite |
| --- | ---: | ---: |
| Monthly, configured Dec 16 | $19.99 | $29.99 |
| Annual target, unavailable | $179.99 | $269.99 |
| Cloud requests in a rolling seven days | 20 | 80 |
| Maximum requests in 31 days | 100 | 400 |
| Estimated monthly contribution at mean cost | $13.17 | $18.16 |
| Estimated monthly contribution at 95th-percentile cost | $12.41 | $15.12 |
| Estimated monthly contribution under stress | $11.85 | $12.90 |
| Estimated annual contribution per month at mean cost | $9.79 | $13.28 |

Both US monthly products are **Ready to Submit**. Each has a one-week free introductory offer starting Dec 16 with no scheduled end. Apple ranks Elite first and Pro second in group 22068642. The app displays Pro first. The separate [Apple trial](https://developer.apple.com/help/app-store-connect/manage-subscriptions/set-up-introductory-offers-for-auto-renewable-subscriptions/) requires an eligible purchase. Check eligibility again before checkout. Display the localized recurring price when eligibility is unknown. Hide outdated US prices and missing products. Confirm other storefronts separately since these price and trial changes apply only to the US.

Apple rejected the creation of both annual drafts with HTTP 409 `ENTITY_ERROR.SUBSCRIPTION_CREATION_NOT_ALLOWED`. The response did not identify a cause. Resolve it in [App Store Connect](https://appstoreconnect.apple.com/apps/6762285446/distribution/subscriptions) or with Apple Developer Support. Check existing IDs before retrying. Create `gritos_pro_annual` and `gritos_elite_annual` for one year in this group at the tier levels and US prices above with matching one-week trials. Verify all four unsubmitted products before making annual packages available in RevenueCat.

The calculator assumes about 70% first-year US proceeds rounded to $14 and $21 per monthly payment or $126 and $189 per annual payment. It uses full quota consumption and a 1% reserve on gross sales. [RevenueCat pricing](https://www.revenuecat.com/pricing/) lists a free threshold of $2,500 in monthly tracked revenue. Reserving the fee at all volumes allows for growth. Check the actual contract and any other tracked apps.

The sample includes 195 nonzero token records from earlier betas. Only counts were used. Mean usage was 4,970 input and 276 output tokens. [Haiku 4.5 pricing](https://platform.claude.com/docs/en/about-claude/pricing) of $1 and $5 per million input and output tokens gives a mean of $0.00635 and an observed 95th percentile of $0.013945 per request. The sample spans tasks and versions and does not establish monthly subscriber demand. The stress case assumes 17,000 input and 500 output tokens at $0.0195. The API caps the serialized request at 16,000 UTF-8 bytes and output at 450 or 500 tokens. Byte count is not a tokenizer guarantee.

The calculator accepts Pro and Elite payer counts, other monthly costs in USD, allowance usage percentage, annual share percentage, and new Pro and Elite trial counts. The example above uses 80 Pro, 20 Elite, $100 in other costs, full usage, monthly billing and 15 new trials. It leaves $1,312.62 at mean cost or $1,094.31 under stress. The annual scenario spreads payments and up to 53 allowance periods across 12 months. Replace the example with real hosting, Expo, logging, Apple membership, free-user load, acquisition, support, taxes, refunds and other expenses. Recalculate for each storefront and current provider rates. Positive per-payer contribution cannot guarantee profit. Set a provider spend limit and alerts before giving external access. Monitor actual usage cost per payer, conversion, churn, refunds and unpaid traffic.

## RevenueCat configuration checks

The GritOS project contains two stores. Both now link Pro products to `pro` and Elite products to `elite`. The older `GritOS Pro` entitlement belongs to the original generic test products. Leave it separate. The app renders its own paywall in `PaywallScreen.js`, so RevenueCat reports no hosted paywall.

| SDK key | Offering read by the app | Products presented |
| --- | --- | --- |
| Apple | Current offering `default` | Pro and Elite monthly |
| Test Store | Non-current `gritos_test_store` | Pro and Elite monthly and annual |

Both annual Apple IDs are staged in the RevenueCat catalog with their entitlements. They have no Apple package in the current offering. Keep them out until the Apple drafts, prices, durations and trials are verified. The [Test Store](https://www.revenuecat.com/docs/test-and-launch/sandbox/test-store) uses separate product records, test-prefixed identities and a simulated checkout. Test Store activity is excluded from client membership reports. A Test Store purchase cannot authorize the cloud AI endpoint. Use an Apple sandbox account for testing the real purchase flow and introductory offers.

The following read-only check uses the [RevenueCat CLI](https://www.revenuecat.com/docs/tools/cli/setup). Sign in to the GritOS project with an operator profile. The check verifies Apple credential flags, entitlement links, both SDK catalog previews, simulated prices and periods, and the production webhook configuration. It does not purchase any products or send events. Use `--annual` only once the Apple offering is intentionally expanded.

```sh
npm install --prefix .expo/rc-tools --no-save --ignore-scripts --no-audit --no-fund @revenuecat/cli@1.2.0
node .expo/rc-tools/node_modules/@revenuecat/cli/bin/rc.js auth login --oauth --profile gritos-check
npm run membership:verify -- --profile=gritos-check
node .expo/rc-tools/node_modules/@revenuecat/cli/bin/rc.js auth logout --profile gritos-check
```

## Staged rollout

1. **Separate the environments.** Use an isolated Supabase project, test accounts and sandbox billing. Set PROJECT_URL, ANON_KEY and the matching RevenueCat public SDK key. Local development uses the RevenueCat Test Store. The production iOS build guard requires an Apple SDK key. Use the Apple key with a sandbox Apple Account for real StoreKit tests. Never package service role, provider or RevenueCat secret keys. Confirm the resolved project host before writing. Verify backup restoration and schema drift, especially foreign keys to auth.users and existing account deletion functions.
2. **Configure auth.** Allow only the intended redirects `gritos://auth/confirm` and `gritos://auth/reset` for this app. Check email delivery, link expiry, resend and same-phone [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow) handling. Test on a signed build with the scheme, on cold and warm launches. Changing the scheme requires a native build.
3. **Database.** Start with the initial schema on an empty test project. After checking the schema, apply `supabase/migrations/20261216000100_membership_analytics.sql` then `supabase/migrations/20261216000200_release_access.sql` once. Confirm grants, RLS, no client tier writes and cascade deletion using disposable accounts. Confirm concurrent requests at the weekly boundary cannot exceed the allowance. The offline Postgres test runs serially. Production has all three migrations. Review the dry run before future changes.
4. **RevenueCat.** Confirm the default offering maps `$rc_monthly` to `gritos_pro_monthly` and the custom Elite package to `gritos_elite_monthly`. Verify those products grant `pro` and `elite` respectively. Check restore and transfer behavior across unrelated accounts on a shared Apple ID. Require the original account for restores where appropriate. Verify Apple shared purchases and billing grace behavior before enabling either. Once Apple allows annual drafts and the products are verified, use the existing RevenueCat annual product records when adding packages to the default offering. Recheck with `npm run membership:verify -- --annual` under the intended profile. Check billing periods, localized annual totals, savings and trial eligibility on device.
5. **AI.** Set the function secrets CLAUDE_API_KEY and REVENUECAT_V1_KEY for the matching environment. The latter must support the [subscriber lookup](https://www.revenuecat.com/docs/api-v1/customers). RC_SANDBOX_TESTERS is a comma-separated list of dedicated test account UUIDs allowed to use genuine sandbox receipts. Leave it empty for ordinary production users. Never grant access by email. Account for sandbox review purchases when preparing the review account.
6. **Before expanding beyond internal testing, verify the V2 coach in staging.** Test free, paid, expired, cancelled, refunded, billing retry, outage and quota responses. Use a valid provider key for `npm run eval:coach:live -- 28` with synthetic prompts before the full suite. That script bypasses the proxy, so also run signed-in end-to-end tests. Check that short messages cannot change a workout before preview and confirmation. No raw chat belongs in the new usage rows or error responses.
7. **Coordinate cutover.** The new client calls only the versioned endpoint. The production database and V2 are deployed. Check the replacement beta on device before retiring build 90. The old `claude-proxy` source returns 426 and would disable cloud coaching for build 90. Deploy it only at the announced cutoff. Leaving the old live endpoint active preserves its untrusted rate limits and logging. Confirm the old endpoint has been retired before public release. On failure disable cloud traffic, preserve local workouts and use a tested secure rollback. Never re-enable unmetered requests.
8. **Privacy and operations.** Review and publish the policy and support drafts with the matching binary. Check URLs signed out, update Apple's privacy answers, document retention and clean up legacy chat excerpts separately with approval. Verify handling of deletion requests with RevenueCat, Sentry, backups and other devices. The client deletes local records on this phone and the RPC deletes Supabase records. It cannot cancel Apple billing or remove independent provider records. Verify [AI disclosure and permission](https://developer.apple.com/app-store/review/guidelines/#privacy) and [account deletion](https://developer.apple.com/support/offering-account-deletion-in-your-app/). Test monitoring and recovery, latency, peak concurrent load, limits and provider failures.

## Membership reporting

On Dec 16, production received `20261216000100_membership_analytics.sql` and `membership-webhook`. The reporting tables have row-level security and deny direct access to app users. The report ran under the service role. The build 91 rollout added `20261216000200_release_access.sql`. The new usage table measures V2 requests only. Account for legacy coaching costs separately while build 90 remains in use.

RevenueCat lists one active integration named **GritOS Apple membership reporting** for the production Apple app. Its destination and seven event filters were verified. It covers initial purchases, renewals, cancellations, uncancellations, expirations, billing issues and refund reversals. The deployed webhook rejected missing and invalid authorization (401) and malformed authenticated requests (400). The webhook acknowledges successful writes, duplicates and intentionally ignored events with [HTTP 200 as required by RevenueCat](https://www.revenuecat.com/docs/integrations/webhooks). Direct authenticated test, sandbox and unrelated app events returned 200 with no billing entries. These checks do not establish delivery from RevenueCat. Check the first production delivery against the billing report. Do not interpret an empty report as a measure of profitability.

For a separate test environment, deploy only `membership-webhook` after the reporting migration. Set `RC_APP_ID` to the matching RevenueCat app identifier (GritOS Apple uses `appc120db07b0`) and `RC_WEBHOOK_SECRET` to a fresh random secret of at least 32 characters. For production, scope [RevenueCat delivery](https://www.revenuecat.com/docs/api-v2/integration) to production events for the GritOS Apple app. Set the endpoint to the deployed function URL and Authorization to `Bearer <secret>`. Keep credentials out of the URL, repo, logs and Expo app. This function alone uses its own bearer check in place of gateway user JWT verification. Verify unauthorized requests fail and signed synthetic fixtures insert only once. Sandbox billing events are intentionally ignored. Never forward real production events into staging. Test the reporting path with synthetic production-shaped fixtures and disposable account IDs.

Run `npm run membership:report -- 100 0.01` in a trusted operator environment with the intended PROJECT_URL and SERVICE_ROLE_KEY. Replace 100 with other expenses for the last 30 UTC calendar days and 0.01 with the desired RevenueCat reserve. The aggregate report counts unique users per funnel step, new trials, conversions, renewals, refunds, estimated AI spend and retention among payers at the beginning of the period. Trial starts and conversions can belong to different cohorts. Annual receipts count in full on receipt. The report subtracts [tax and commission percentages](https://www.revenuecat.com/docs/dashboard-and-metrics/taxes-and-commissions) from the same gross price. For missing rates it assumes 0% tax and 30% commission. The estimated cash balance excludes unknown prices and token counts. Check missing prices, estimated fees and unmetered requests. Reconcile with store statements before acting on it.

Client events are best effort. Apple sandbox testing can still generate client events. Billing data begins when [production Apple events](https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields) arrive. Account removal deletes associated events. Transfers, missing data, late events and absent purchase history can distort retention. Use a separate staging project for UI and AI testing.

## Sandbox walkthrough

1. In RevenueCat, open GritOS → Integrations → Webhooks → GritOS Apple membership reporting. Send a test event and check for HTTP 200 in delivery history. This exercises RevenueCat delivery and the shared authorization header. It should create no billing entry.
2. Use [TestFlight](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testing-subscriptions-and-in-app-purchases-in-testflight/) on an iPhone with a disposable GritOS login and no personal training data. Build 90 automatically grants Elite to the owner account and predates the new checkout. Use a signed build from the release branch for full testing. Keep the existing phone’s local history intact.
3. In GritOS Settings, open membership options and choose Pro monthly. Verify the displayed price, trial terms if eligible and Apple sandbox confirmation. Complete checkout, confirm Pro after relaunch and restore the purchase under the same account. Repeat for Elite and verify the correct access level after switching.
4. In RevenueCat Overview, turn on [Sandbox data](https://www.revenuecat.com/docs/test-and-launch/sandbox). Inspect the recent transaction and its customer’s active entitlement. The production integration excludes sandbox receipts. A test purchase should never increase production sales. Annual checkout is available only in the separate RevenueCat Test Store until Apple products are ready.

## Physical and review gates

- [ ] Upgrade from build 90 while signed in. Verify A's history, plans, local chat, injuries, GPS logs, equipment, preferences and paid state. Sign out, sign in as B, relaunch offline, then switch back. The old database has no owner field. Migration assumes the restored account owns it. Signed-out legacy records remain unclaimed on disk. Review shared-device cases before migration. Local SQLite and preferences rely on device protection and are not separately encrypted.
- [ ] Fresh install, new account, expired and invalid links, login outage, recovery, reinstall and deletion from setup and Settings. Fail a deletion request, retry and interrupt local cleanup. Confirm the old session cannot access live data. Use a disposable account only.
- [ ] Test free navigation on plan days 7 and 8, paid unlock, lapse with partial logs, manual GPS, restore and reinstalls. Confirm a device with only monthly packages shows no annual option. Check eligible, ineligible and unknown trial states. Real sandbox purchases for both tiers. Test cancellation, restore after reinstall, upgrade, downgrade, renewal, expiry and refund. Compare app, RevenueCat and server observations. Verify neither another account nor another Apple ID inherits access. Check localized prices, subscription management and privacy links.
- [ ] Decline, accept and withdraw cloud sharing. Confirm the network behavior for both chat and activity entry. Send a synthetic issue with optional text off and on. Match the recorded preview to the receipt and test cancellation and offline retry.
- [ ] Test recovery for leg soreness, multiple sore regions and possible injury, full-day swaps with adjacent workouts, delegation, bench adjustment, Undo and persistence after reopening. Complete a real week including calendar start, ongoing rollover, deloads, equipment caps, missed reps, named and timed WODs. Get form and load guidance reviewed.
- [ ] Small phone, iPad, large text, keyboard, offline media, interrupted timers, audio, locked-screen GPS, denied permissions, battery and saved runs. Check relaunch and task cleanup after sign-out.
- [ ] Confirm commercial rights for SugarWOD, cached provider media and photos. Clear unresolved rights before release. Verify signed SDK and privacy manifests. Resolve the store name suffix, update phone and tablet screenshots, reviewer access, review notes, territories, agreements, tax, banking and all offered products.
- [ ] Record the approved commit and exact tested build. A separate release decision is required before replacing Apple's current selection, submitting for review or releasing to customers.
