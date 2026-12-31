# Office release

## Verification

Use a clean checkout with Node 24 and Bun. Install with `bun install --frozen-lockfile --ignore-scripts`. Install the isolated test runner with `npm install --prefix tests --no-save --no-package-lock --ignore-scripts @electric-sql/pglite@0.6.4` and then run `node_modules/.bin/playwright install chromium` and `bash scripts/check-office.sh`. The database test is a synthetic PostgreSQL fixture with stand-ins for upstream functions. It checks transaction behaviour and access boundaries. It must never connect to a hosted database.

## Deployment order

Apply the office migration once through the migration ledger before serving this frontend. The two December timetable versions are historical. Check for existing versions before applying migrations. Existing terms remain unchanged. New institutes use the free catalogue. Review any earlier offer with the owner before changing a legacy trial. Confirm the configured limit and first over-limit admission in a disposable tenant.

## Office handoff

1. Have the owner compare unpaid instalments with the signed register. Confirm the review on the dashboard. Legacy payment entries use their saved payment date and may combine multiple historical receipts. A missing date remains unknown.
2. Open Fees and choose Fee follow-ups. Record a call, promise amount and date. Staff assignment follows the operator logging the action. Record collections only after bank or cash confirmation.
3. Use Daily close to compare expected cash with the drawer. Match bank references manually. A submitted count is a snapshot. Submit a fresh count after any change. A matching reference records the staff decision and does not contact a bank.
4. Review partial attendance and finish each roster. The completion indicator uses the current active approved roster. A class with two sessions has one daily register.
5. In Messages, open a draft and explicitly confirm sending only after sending it. Drafts cannot prove delivery. Historic sent logs have no delivery evidence.
6. In the platform console, record institute outreach separately from student applications. Record verified subscription receipts with unique references. Recording a receipt leaves access and negotiated plans unchanged. Annualised receipts assume one current term per institute.

## Pilot and incident response

Use one synthetic batch for the demo and agree a pilot review date. Day 0 confirm the owner, scope and price. Day 2 observe setup. Day 5 reconcile. Day 7 agree purchase, one dated extension or closure. Respect opt-outs. Review demos, activated pilots, paid receipts, retention, time spent and customer feedback weekly.

If the ledger disagrees with office records, pause reminders and collection for affected accounts. Preserve references and reconcile by receipt with the accountant. Do not recreate missing historical splits or overwrite protected schedules. If a release fails, restore the last verified frontend with a forward commit and retain the event history. Test restores in an isolated database. Do not rewrite published Git history.
