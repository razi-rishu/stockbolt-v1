# 15 — Regression test report

> 2026-11-30, local staging only. Production was not touched. Nothing here was weakened to pass.

## HR suites on the fresh QA company
| Suite | Covers | Result |
|---|---|---|
| H1 | fields, history, audit, import, rights | 16 / 16 |
| L | leave engine and screens' database rules | 26 / 26 |
| P | payroll builder | 16 / 17 → P14 failed only because the test assumed it ran on the 28th; test corrected (behaviour was right) |
| G | loans, gratuity rule, leave salary link | 12 / 12 |
| U | recalculate, line breakdown, components, settings | 8 / 8 |
| V | salary history, raises, loans screens' calls | 8 / 8 |
| R | HR officer without salary | 15 / 15 (first run 6 / 15 because the test looked for code HS030; corrected) |
| F | leave chain with HR officer final approval | 4 / 4 |
| X | edge cases | X1, X2, X3 (probe count corrected), X4, X5, X7, X11 pass · **X6, X8, X9, X10 fail (EMP-08, LOAN-01, LS-01, LS-02)** |
| Y | payment, duplicates, reversal, audit | 6 / 7 · **Y5 fails (PR-01)** |
| S | audit-log confidentiality | **0 / 2 (SEC-01)** |
| Unit tests | whole app | 810 / 811 — the known INR currency-format test fails, unrelated |
| Static security checks | | 312 / 312 |

## Cross-module staging regression (23 integration files)
| Result | Files |
|---|---|
| Pass | amortization, company currency, company deletion, country rates, deferred COGS, document payments, Finding C, fixed assets, Global wizard, Global config, Global legal, India GST, invoice edit, legal enforcement, RLS phase0, phase2, tax-inclusive posting (and others in the log) |
| Failed in the batch, **pass alone** (clashed with probes running at the same time) | global06 branch access (13 / 13 alone), tax return (4 pass + 4 skipped by design alone) |
| **Fails, not HR-related, pre-existing** | phase1 verification: its test company uses a tax number format rejected by phase132 validation (test data out of date) |
| **Fails, cause not yet found** | Finding E: its set-up creates a second company through onboarding and is refused by the chart-of-accounts insert rule; HR code is not in that path — to investigate separately |

Full log: scratchpad `qa-suites.log` (local).
