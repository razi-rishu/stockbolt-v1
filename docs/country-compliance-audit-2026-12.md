# Country compliance audit — all 7 countries (2026-12-08)

StockBolt is sold in **7 countries**: UAE (AE), Saudi Arabia (SA), Bahrain (BH),
Oman (OM), Kuwait (KW), Qatar (QA) and India (IN) — `companies.country_code`
accepts only these, and the setup wizard offers all of them
(`src/core/global-config/country-packs.ts`).

This audit lists, for every country, what the law requires in each area the
ERP touches, what StockBolt does today, and the gap. Nothing was changed.

**How to read the law columns.** Laws were checked on 2026-12-08 against law
firm and Big-4 publications (sources at the end). Where sources disagree the
cell says **(verify)** — confirm with the official gazette or a local
adviser before building on it. Laws change; each rule we build must carry a
"checked on" date, the same way the VAT rates already do.

Legend: ✅ built · ⚠️ partial / wrong · ❌ missing · — not required by law

---

## 1. The short version

| Area | AE | SA | BH | OM | KW | QA | IN |
|---|---|---|---|---|---|---|---|
| Money with 3 decimals (KWD, BHD, OMR) | — | — | ❌ | ❌ | ❌ | — | — |
| VAT / GST rate + tax codes | ✅ | ✅ | ✅ | ✅ | — (no VAT) | — (no VAT) | ✅ |
| Tax number check | ✅ | ✅ | ✅ | ✅ | — | — | ✅ |
| Tax return in the official layout | ✅ | ⚠️ UAE layout | ⚠️ UAE layout | ⚠️ UAE layout | — | — | ✅ |
| Invoice legal content (QR, Arabic, fields) | ⚠️ | ✅ QR + Arabic (B3) | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ✅ |
| E-invoicing (government platform) | ⚠️ docs only | ❌ | ❌ (pilot) | ❌ (Apr 2027) | — | ❌ (Apr 2027) | ⚠️ docs only |
| Withholding / TDS / TCS | — | ❌ WHT | — | ❌ WHT | ❌ WHT | ❌ WHT | ⚠️ TDS yes, TCS no |
| Leave rules (template) | ✅ | ✅ B5 | ✅ B5 | ✅ B5 | ✅ B5 | ✅ B5 | ❌ by state, later |
| End-of-service / gratuity | ⚠️ (QC-3/4) | ❌ none | ❌ none | ❌ none | ❌ none | ❌ none | ⚠️ UAE formula on settlement |
| Social insurance / pension deductions | ❌ GPSSA | ❌ GOSI | ❌ SIO | ❌ SPF | ❌ PIFSS | ❌ GRSIA | ❌ PF / ESI / PT |
| Salary file to bank (WPS) | ✅ SIF | ❌ Mudad | ❌ | ❌ | ❌ | ❌ | — |
| Salary income tax | — | — | — | — | — | — | ❌ TDS on salary |
| Weekend days | ✅ Sat–Sun | ✅ Fri–Sat | ✅ | ✅ | ✅ | ✅ | ✅ Sun |
| Financial year | ✅ Jan | ✅ Jan (no Hijri option) | ✅ | ✅ | ✅ | ✅ | ✅ Apr |

**Bottom line:** accounting and VAT/GST are in good shape everywhere. Two
things are seriously wrong outside the UAE:

1. **Kuwait, Bahrain and Oman money has 3 decimals** (1 KWD = 1,000 fils), but
   every amount column is `numeric(15,2)` and every screen rounds to 2. A
   Kuwaiti invoice of 12.345 KWD is stored as 12.35.
2. **HR and payroll only know UAE law.** In the other five Gulf countries no
   gratuity is set aside at all (the default rule is "none"), there are no
   leave rules, no social insurance, and no bank salary file.

Saudi Arabia also needs the **ZATCA QR code** on every invoice (law since
Dec 2021) and **Fatoora phase 2** for any business above SAR 187,500
turnover by 1 Feb 2027 (wave 25).

---

## 2. Things that apply to every screen

| Item | Law / practice | StockBolt today | Gap |
|---|---|---|---|
| **Currency decimals** | KWD, BHD, OMR: 3 decimals. AED, SAR, QAR, INR: 2 | All money columns `numeric(15,2)` (62 columns), 50 migrations `ROUND(x,2)`, `formatCurrency` fixed at 2 decimals, ~340 `toFixed(2)` in the app | ❌ **Critical** for KW/BH/OM. Needs a currency-aware rounding rule in the database and the app (see §8) |
| Weekend | AE Sat–Sun; other GCC Fri–Sat; IN Sunday | Set per country in `_weekend_days` (phase165) | ✅ |
| Financial year | IN April–March; GCC usually January, Saudi companies may use the Hijri year | IN April, others January | ⚠️ No Hijri year option for SA (low priority) |
| Arabic on documents | SA: tax invoice must be in Arabic (other languages allowed alongside). Others: Arabic common, not always required | Bilingual print exists | ⚠️ Confirm every SA print template shows Arabic by default |
| Dates | SA authorities accept Gregorian; Hijri shown on some official forms | Gregorian only | — (Hijri display optional) |

---

## 3. Tax (VAT / GST)

| Item | AE | SA | BH | OM | KW | QA | IN |
|---|---|---|---|---|---|---|---|
| Standard rate | 5% ✅ | 15% ✅ | 10% ✅ | 5% ✅ | none | none | GST 0/5/18/40 + specials ✅ |
| Registration number check | TRN 15 digits ✅ | 15 digits, 3…3 ✅ | ✅ | ✅ | — | — | GSTIN ✅ |
| Return layout | FTA VAT 201 ✅ | ✅ ZATCA 16 boxes (B4) | ✅ NBR 17 boxes (B4) | ✅ OTA 1(a)–7 (B4) | — | — | GSTR-3B / GSTR-1 ✅ |
| Reverse charge on imports | ✅ | ⚠️ check | ⚠️ check | ⚠️ check | — | — | ✅ RCM |
| Place of supply / CGST-SGST-IGST | — | — | — | — | — | — | ✅ (phase122) |
| E-way bill (goods > ₹50,000 moved) | — | — | — | — | — | — | ❌ |
| TCS (tax collected at source) | — | — | — | — | — | — | ❌ |
| MSME 45-day payment rule (s.43B(h)) | — | — | — | — | — | — | ❌ no MSME flag / overdue report |
| Withholding tax on payments to non-residents | — | 5–20% ❌ | — | 10% ❌ | 5% retention ❌ | 5–7% ❌ | TDS ✅ (bills) |

**B4 (2026-12-09):** the Tax return page now shows each authority's own form,
box by box (`src/lib/vat-return-form.ts`), named "Saudi VAT (ZATCA)",
"Bahrain VAT (NBR)" or "Oman VAT (Tax Authority)". VAT comes from the GL
(2200/1500); amounts before VAT are split by line supply type from confirmed
invoices, credit notes, bills, debit notes and taxed expense lines. Boxes with
no data in StockBolt say "Enter on portal": imports (customs / reverse charge),
SA private health/education to citizens, GCC and domestic reverse charge,
corrections, credit carried forward, OM fixed-asset input VAT 6(c) (it sits in
6(a)). Box lists from published form guides; Oman 5(a), 6(e) and 7 wording
(verify) on the OTA portal. The stored filing code stays `AE_VAT` (shared
2200/1500 accounts); the filed snapshot now also keeps the form boxes. Before
B4 (kept for the record):

Code: `jurisdictionForCountry()` in `src/lib/tax-return.ts` returns
`'AE_VAT'` for every country except India, so SA/BH/OM returns are built and
labelled as UAE returns. The country pack correctly marks SA/BH/OM as
`tax_configuration` (no compliance claim), but the screen does not say so.

**Corporate tax / Zakat** (filed outside the ERP, but the books feed them):
AE corporate tax 9% above AED 375,000; SA Zakat 2.5% (Saudi/GCC-owned) and 20%
income tax (foreign share); OM 15%; QA 10% (foreign share); KW 15% on foreign
companies (a wider Business Profits Tax law is still a proposal); BH none
(except oil / 15% DMTT for large groups). StockBolt has no tax provision
helper or disallowed-expense tagging — ❌, low priority, after the items above.

---

## 4. Invoices and e-invoicing

| Country | Law | StockBolt | Gap |
|---|---|---|---|
| **SA** | **Phase 1 (since 4 Dec 2021):** every invoice generated electronically; simplified (B2C) invoices carry a QR code (TLV: seller name, VAT no., time, total, VAT). **Phase 2:** XML (UBL), cryptographic stamp, cleared/reported via Fatoora, by waves; **wave 25 = turnover > SAR 187,500, deadline 1 Feb 2027** | B3 (2026-12-09): phase 1 QR (TLV tags 1–5) on every invoice and credit note of a VAT-registered Saudi company; titles Tax Invoice (buyer has VAT no.) / Simplified Tax Invoice, bilingual English · Arabic labels, "VAT No." instead of TRN. No Fatoora | ✅ Phase 1 done. ⚠️ Phase 2 needs ZATCA onboarding (CSID) and is a project — wave 25 deadline 1 Feb 2027 |
| **AE** | Voluntary pilot 1 Jul 2026; **AED 50m+ businesses live 1 Jan 2027** (ASP needed); others live 1 Jul 2027 (ASP by 31 Mar 2027); government 1 Oct 2027 (verify dates) | PINT-AE documents built (E1–E5); no ASP connected (E6 on hold) | ⚠️ Need an ASP before 1 Jul 2027 for every UAE customer |
| **OM** | Fawtara: voluntary Aug–Oct 2026; **mandatory 1 Apr 2027 (supplies > OMR 5m), 1 Oct 2027 (all others)** (Decision 189/2026, verify) | Nothing | ❌ |
| **QA** | E-invoicing law approved May 2026; pilot Q3 2026; **go-live April 2027**, Peppol model (verify) | Nothing | ❌ |
| **BH** | Pilot launched, no mandatory date yet | Nothing | ❌ (watch) |
| **KW** | No announcement | — | — |
| **IN** | IRN e-invoice for turnover > ₹5 crore; e-way bill | IRN documents built (AC-4); no GSP connected; no e-way bill | ⚠️ |

---

## 5. HR — leave, per country

All figures are the legal minimum for private-sector staff. "Template" means
StockBolt should install these as leave policies, the way `ae_mainland` does
today (`install_leave_template`, phase165/166). **B5 (phase181, 2026-12-09): packs `sa`, `bh`, `om`, `kw`, `qa` added**; each installs only for its own country, switched off and marked "check before use" with its legal source. India is left for later: its leave rules are set state by state.

| Leave | AE ✅ | SA ❌ | BH ❌ | OM ❌ | KW ❌ | QA ❌ | IN ❌ |
|---|---|---|---|---|---|---|---|
| Annual | 30 days/yr; 2 days/month from 6 months | 21 days; **30 after 5 years** | 30 days (2.5/month) | 30 days after 6 months; carry up to 30 | 30 working days (verify start: 6 or 9 months) | **3 weeks < 5 yrs, 4 weeks ≥ 5 yrs** | By state Shops & Establishments Act (often 12–18 days earned leave) |
| Sick | 90 days: 15 full, 30 half, 45 unpaid (after probation) | 30 full, 60 at 75%, 30 unpaid (verify) | 15 full, 20 half, 20 unpaid (verify) | **182 days**: 1–21 full, 22–35 75%, 36–70 50%, 71–182 35% | 15 full, 10 75%, 10 50%, 10 25%, 30 unpaid | After 3 months: 2 wks full, 4 wks half, 6 wks unpaid | By state; ESI pays covered staff |
| Maternity | 60 days (45 full, 15 half) | **12 weeks** full (since Feb 2025) | 60 days paid | 98 days | 70 days | 50 days (after 1 year) | **26 weeks** |
| Paternity | 5 working days | 3 days | 1 day | 7 days | — | — | — |
| Bereavement | 3–5 days | 5 days; **3 days for a sibling** (2025) | 3 days | 3–10 days | 3 days | — | — |
| Hajj | Unpaid (practice) | 10–15 days once, after 2 years | 14 days once | 15 days once | 21 days once | Unpaid up to 20 days once (verify) | — |
| Emergency | Not in law (company policy) | — | — | **Repealed (2023)**, replaced by unpaid special leave | — | — | Casual leave by state |
| Marriage | — | 5 days | 3 days | 3 days | — | — | — |

Gap: build one template per country (SA, BH, OM, KW, QA, IN-by-state), each
with a "checked on" date, plus an **emergency leave** setting (own balance or
taken from annual leave) for companies that offer it.

**Done (B5, phase181):** SA, BH, OM, KW, QA templates (figures above, checked
2026-12-09; Oman sick days 71–182 at 35% and Kuwait annual leave start still
"(verify)"). Emergency leave: Leave settings → "Offer emergency leave", N paid
days a year with its own balance (`set_emergency_leave`). Rashid chose own
balance only; "taken from annual leave" was not built (it would change the
leave engine and leave salary). "Once in service" for Hajj is in the policy
note; the engine does not count it. Not done: India by state.

---

## 6. HR — end of service (gratuity) and social insurance

### 6.1 End of service

| Country | Law | StockBolt |
|---|---|---|
| **AE** | 21 days' basic per year for the first 5 years, 30 days after; **nothing under 1 year**; cap 2 years' wage; unpaid leave days excluded | ⚠️ Accrual ✅ (`gratuity_rule='uae'`), but the settlement estimate pays under 1 year (QC-3) and the typed amount is not checked (QC-4) |
| **SA** | **Half a month per year for the first 5 years, a full month after.** On resignation: nothing < 2 yrs, 1/3 for 2–5, 2/3 for 5–10, full ≥ 10 | ✅ phase180: `saudi` rule (default for SA), resignation shares, figures editable |
| **BH** | **Since 1 Mar 2024 expatriate gratuity is paid monthly to SIO: 4.2% of wage (first 3 years), 8.4% after**; SIO pays the worker at exit. Service before Mar 2024 stays employer-paid (old law: half month/yr first 3 years, a month after) | ✅ phase182: monthly 4.2/8.4% (`sio_expat_eos`); phase192: `bahrain` rule (default for BH) sets aside and pays only service up to 29 Feb 2024; none for `sio_bahraini` employees |
| **OM** | Expatriates: one month's basic per year (Royal Decree 53/2023 art. 61, from 31 Jul 2023); service before at the old rate (15 days/yr first 3 years, 30 after). Omanis: covered by the Social Protection Fund instead. A 9% savings scheme replaces gratuity by 19 Jul 2027 at the latest (not built) | ✅ phase192: `oman` rule (default for OM), old rate up to 30 Jul 2023; none for `spf_omani` employees |
| **KW** | Law 6/2010 art. 51/53: 15 days per year for the first 5 years, a month after, day = month ÷ 26, capped at 18 months' wage; on resignation nothing < 3 yrs, ½ for 3–5, ⅔ for 5–10, full ≥ 10 | ✅ phase192: `kuwait` rule (default for KW), gross wage, figures editable. Open question: Kuwaitis in PIFSS still accrue (law on the employer's share unclear) |
| **QA** | At least **3 weeks' basic per year** after 1 year (21 days) | ✅ phase180: `qatar` rule (default for QA), figures editable |
| **IN** | Payment of Gratuity Act: 15/26 × last wage × years, after **5 years** (cap ₹20 lakh). **Labour codes (in force 21 Nov 2025): fixed-term staff qualify after 1 year**; "wages" must be at least 50% of pay | ⚠️ Accrual rule `india` exists; settlement uses UAE formula (QC-3); fixed-term 1-year rule and 50% wage rule not built |

`src/modules/payroll/payroll-settings.tsx:66`: `byCountry = country === 'AE' ? 'uae' : 'none'`.
`GratuityRule = 'uae' | 'india' | 'none'` (adapter.ts:3944).

### 6.2 Social insurance / pension (deducted in payroll)

| Country | Who | Employer | Employee | StockBolt |
|---|---|---|---|---|
| AE | UAE nationals (GPSSA); GCC nationals (home scheme) | 12.5% (+2.5% govt) | 5% |✅ gpssa_emirati |
| SA | Saudis (GOSI) | Pension 9% (new joiners from 3 Jul 2024: rising 0.5/yr to 11%), SANED 0.75%, hazards 2% | Pension 9% (same rise), SANED 0.75% |✅ gosi_saudi (new-joiner rise: edit the rate) |
| SA | Non-Saudis | Hazards 2% | — |✅ gosi_hazards |
| BH | Bahrainis (SIO) | ~12% | ~7% |✅ sio_bahraini |
| BH | Expatriates | 3% + EOS 4.2/8.4% | 1% |✅ sio_expat + sio_expat_eos |
| OM | Omanis (Social Protection Fund) | rates by fund (verify) | rates by fund |✅ spf_omani (verify) |
| KW | Kuwaitis (PIFSS) | ~11.5% (verify) | ~10.5% (verify) |✅ pifss_kuwaiti (verify) |
| QA | Qataris (GRSIA) | rates by fund (verify) | rates by fund |✅ grsia_qatari (verify) |
| IN | PF (wage ≤ ₹15,000 mandatory) | 12% | 12% |✅ pf |
| IN | ESI (wage ≤ ₹21,000) | 3.25% | 0.75% |✅ esi |
| IN | Professional tax, Labour Welfare Fund | by state | by state | ❌ |
| IN | TDS on salary (Form 16 / 24Q) | — | by slab | ❌ |

Every one of these needs: an employee field (nationality / scheme / member
number), a payroll deduction and employer-cost line, a liability account to
the fund, a monthly contribution report — and **a Doc 3 posting rule**
(Dr 6100 employer cost / Cr fund payable; employee share Dr 2350 / Cr fund
payable). Per AGENTS §4.1 these rules must be agreed before building.

### 6.3 Salary payment file (WPS)

| AE | SA | BH | OM | KW | QA | IN |
|---|---|---|---|---|---|---|
| ✅ SIF | 🟡 salary sheet for Mudad | 🟡 salary sheet | 🟡 salary sheet | 🟡 salary sheet | ✅ WPS SIF (QCB) | — (bank NEFT file optional) |

### 6.4 Other payroll rules

| Rule | AE | SA | BH | OM | KW | QA | IN |
|---|---|---|---|---|---|---|---|
| Overtime (✅ phase184 defaults: AE/BH/OM/QA 125/150/150, SA 150, KW 125/150/200, IN 200) | +25%; +50% night / rest day | +50% of basic | +25% day, +50% night, +50% rest day | +25% day, +50% night | +25%; +50% rest day, +100% holiday | +25%; +50% night/rest | 2× (Factories Act) |
| Notice | 30–90 days | 30 / 60 days | 30 days | 30 days | 3 months (verify) | 1–2 months by service | by contract / state |
| Air ticket | practice | practice | practice | practice | practice | practice | — |

StockBolt: overtime is a typed amount (no hours × rate) — ❌ in all countries;
notice / last working day — ✅ exit record with notice date and last working day; payroll pays up to it (H6, phase183). Notice length is shown as guidance per country, not enforced.

---

## 7. What this means for existing customers

Run this **read-only** query on production to see how many live companies
each gap affects (it changes nothing):

```sql
SELECT country_code, count(*) AS companies,
       count(*) FILTER (WHERE created_at > now() - interval '90 days') AS new_90d
FROM public.companies
GROUP BY country_code
ORDER BY companies DESC;
```

If any KW / BH / OM company already has posted documents, the 3-decimal fix
must be planned with them: historical amounts were rounded to 2 decimals and
must not be rewritten.

---

## 8. Recommended order

Each step is its own piece of work with its own approval. Posting rules marked
**Doc 3** need your decision before building (AGENTS §4.1).

| # | Work | Countries | Why first |
|---|---|---|---|
| 1 | ✅ **Currency decimals**: 3-decimal money for KWD/BHD/OMR — stage A done 2026-12-10 (phase185: money columns hold 3 decimals). **B4 done 2026-12-10 (phase190):** fixed assets (depreciation, disposal incl. partial, asset purchase), amortization (run, reverse, cancel), year-end close, bank reconciliation and project profitability round by the company's decimals. IMMUTABLE `_amortization_installment` / `_fixed_asset_monthly_charge` got overloads with a last `p_dp` argument (the old signatures stay, mirrored in src/lib). Disposal proceeds are rounded on the way in (3-decimal proceeds in a 2-decimal company used to unbalance a loss entry). **Stage B is complete**; **C1 done 2026-12-10 (app, no migration):** `src/lib/money.ts` is the one rule for money decimals on screen (3 for KWD/BHD/OMR, else 2; the company currency comes from `<CurrencyDisplaySync/>`), and `formatCurrency` / `moneyLabel` follow it; sales, purchasing, payments, banking, POS, contacts and the shared invoice/purchase/POS/return calculations show, round and step money through it (percent inputs stay 0.01); `tests/unit/money-decimals.test.ts` guards those folders. Checked on local staging: KWD invoice 1.5 × 2.245 saves and previews 3.368; AED unchanged (3.38 + 0.17 = 3.55). **C2 done 2026-12-10:** document prints (configurable, elegant, signature templates, receipts, statements) format money through it, and amount in words counts fils/baisa out of 1,000 for KWD/BHD/OMR (KWD invoice prints 3.368); report Excel exports are built inside each report, so they move to C3; WPS/SIF salary files stay AED/QAR. **C3 done 2026-12-10:** all reports, their Excel exports, the VAT return screen and the dashboard show money through it (variance % stays 2 decimals); checked on staging with a confirmed KWD invoice: trial balance 3.368/3.368, difference 0.000, AR aging 3.368, dashboard KWD 3.368. **C4 done 2026-12-10 — Stage C is complete:** payroll/HR, settings, accounting (GL, journals, assets, amortization, TDS, year end), inventory, catalog, projects and the shared libs use `src/lib/money.ts`; the guard test now scans all of `src/` with a short allowlist of fixed-format files (UAE/India e-invoice XML, Saudi ZATCA QR, UAE WPS and Qatar SIF salary files — one fixed currency each), leave days and percent/rate inputs. **phase191** (`20261219000001_phase191_money_dp3_messages.sql`, needs phase188): `settle_gratuity` (6) and `settle_exit` (1) error messages print money with 3 decimals for KWD/BHD/OMR (messages only). Applied twice on local staging (KWD message 1234.567, AED 1234.57); **applied on production 2026-12-10 (Rashid)**. Left: D (open KW/BH/OM sign-up + end-of-service rules). Seen while testing (not fixed): a Kuwait (no-VAT) invoice prints titled 'Tax Invoice', and the invoice editor shows the UAE e-invoice 'Missing for a compliant e-invoice' box to a Kuwait company; what is left at 2 decimals on purpose: UAE/India gratuity month accrual, India GST split and TDS (2-decimal currencies), day counts, the approval threshold comparison. **phase189 fix 2026-12-10:** phase185 let AED/SAR/QAR/INR rows keep a 3rd decimal the old 2-decimal column rounded away; phase189 makes the 183 money columns plain `numeric` (no rewrite) and adds a last BEFORE trigger `zzzz_money_dp_round` on 65 tables that stores every money value at the company's decimals (line tables use their parent document's company). Re-run phase189 after a migration that adds a money column. (Known, older: `post_journal_entry` sums in 2-decimal variables, so 3-decimal amounts passed straight to an RPC can be refused; the screens send 2.) B1 done 2026-12-10 (phase186: sales, purchases, payments post in 3 decimals through a generated `__dp3` twin of each posting function; 2-decimal companies keep the unchanged code; **any migration that patches one of these functions must then run `SELECT public._dp3_rebuild('public.fn(args)'::regprocedure)`, and `public._dp3_stale()` must return no rows**). B2 done 2026-12-10 (phase187: stock cost, moving average and COGS; the live average trigger is untouched and a second trigger `stock_ledger_recompute_valuation_dp3` re-writes KWD/BHD/OMR averages in 3 decimals; after patching `tg_recompute_stock_valuation` run `SELECT public._dp3_rebuild_stock_trigger()`. Limit: run without a signed-in user, `recompute_stock_valuation(NULL)` and `repair_flushed_cogs_subledger` sweep at 2 decimals; for a 3-decimal company run `recompute_stock_valuation(<company id>)`). B3 done 2026-12-10 (phase188: payroll, social insurance, gratuity, leave salary and exit; money roundings edited in place to `round(x, _money_dp(company))` by exact text with expected counts via `_dp3_patch`, day roundings untouched, `_gratuity_accrual` reads `money_dp` from its rule; error-message number formats stay 2-decimal until C). Left: B4 assets/amortization/year end/bank rec, C screens/inputs/prints/exports, D open KW/BH/OM sign-up + end of service. **D done 2026-12-10 (phase192) — item 1 COMPLETE:** sign-up open for Kuwait, Bahrain and Oman (`COMING_SOON` empty); end-of-service rules `kuwait`, `oman`, `bahrain` (see §6.1). Production: phase192 applied 2026-12-10 by Rashid (first try rolled back — CRLF bodies vs a two-line anchor; fixed to single-line anchors) | KW, BH, OM | Every number is wrong today |
| 2 | ✅ **HR money fixes QC-1–QC-4** (leave salary double pay, balance days, gratuity estimate, settlement check) — done 2026-12-08 (phase179, 22c3165; India fixed-term staff after 1 year included) | AE, IN (all later) | Pays wrong amounts today |
| 3 | ✅ **End-of-service rules per country** (SA, BH-SIO monthly, OM, KW, QA, IN fixed-term) — SA + QA done (phase180), KW + OM + BH done (phase192; BH monthly SIO is the `sio_expat_eos` social-insurance scheme, phase182). India fixed-term 1-year done (phase179); **50% wage rule done 2026-12-11 (phase193**: gratuity wage = larger of basic and half of total pay, figure `min_wage_share` editable; also fixes India's whole-year count for employees with no employment type). ✅ phase193 applied on production 2026-12-11 (Rashid) | all | Nothing is accrued in 5 countries — **Doc 3** for BH SIO contributions |
| 4 | ✅ **Saudi ZATCA QR** on every invoice (phase 1) + Arabic on SA prints — done 2026-12-09 (B3) | SA | Legal since 2021, small |
| 5 | ✅ **Leave templates** per country + emergency leave setting — done 2026-12-09 (B5, phase181; India later) | SA, BH, OM, KW, QA, IN | HR has to type rules by hand today |
| 6 | ✅ **Tax return layouts** for SA, BH, OM (own boxes, own labels) — done 2026-12-09 (B4) | SA, BH, OM | Return labelled "UAE VAT" |
| 7 | ✅ **Social insurance** (GOSI, SIO, PIFSS, GRSIA, SPF, GPSSA, PF, ESI) — built 2026-12-09 (C1, phase182; Doc 3 P6/P7). Left: India professional tax / LWF, contribution file exports | all | Large — **Doc 3** |
| 8 | ✅ **H6 exit workflow** (resignation, notice, last day, final settlement) — built 2026-12-09 (phase183: exit record + checklist, final salary to the last day, unused leave, gratuity with loan recovery, login off) | all | Uses #3 |
| 9 | ✅ **Overtime hours × legal rate per country** — built 2026-12-09 (phase184: hours by kind on each payroll line, country rates editable in Payroll settings). Daily attendance (H5) not built, by decision | all | |
| 10 | 🟡 **Salary bank files** — 2026-12-09: Qatar QCB SIF built (CBQ guide layout + QCB 2020/7 V1 fields); SA/BH/OM/KW get an Excel salary sheet to upload or map (no official layout published). Left: exact Mudad / bank files from a real template | SA, BH, OM, KW, QA | |
| 11 | 🟡 **E-invoicing connections**: ZATCA Fatoora phase 2 (SA, by 1 Feb 2027 for > SAR 187.5k), UAE ASP (1 Jul 2027), Oman Fawtara (Apr/Oct 2027), Qatar (Apr 2027) | SA, AE, OM, QA | Deadlines in 2027. **ZATCA: direct connection (Rashid, 2026-12-11), no provider.** Plan Z1 document → Z2 signing (server, Vercel) → Z3 onboarding (OTP, certificates) → Z4 clearance/reporting → Z5 sandbox proof + pilot. **Z1 built 2026-12-11 (phase194)**: Saudi national address on company + customer, `zatca_devices` (ICV counter + last hash per company), `e_invoice_documents` SA_VAT/zatca_ubl + chain columns, server-only `zatca_record_document`, XML builder + hash + input checks (`src/lib/einvoice/zatca.ts`). Format taken from public ZATCA material (zatca.gov.sa unreachable from here): VERIFY list in the file header must pass ZATCA's validator in Z5. **Z2 built 2026-12-11** (`api/_lib/zatca/sign.ts`, server only): XAdES block + ECDSA secp256k1 signature over the invoice hash + phase 2 QR tags 1–9; procedure and template text copied byte for byte from zatca-xml-js (MIT); its own VERIFY list. No migration in Z2. **Sandbox proof 2026-12-11** (Rashid approved; made-up company, VAT 399999999900003, ZATCA's fixed test OTP; nothing real sent): our Node-built CSR (`api/_lib/zatca/csr.ts`, byte-identical to openssl's from ZATCA's template) got a compliance certificate carrying our own key; standard invoice / credit / debit note **CLEARED**, simplified ones **REPORTED**, plus odd prices + discounts, cash rounding and a zero-rated export to a UAE buyer, all with no errors or warnings. Controls: a changed signature and a changed amount were refused. Fixes it found: QR tag 3 without "Z", QR tag 4 = amount due (BT-115). The sandbox does not check the PIH chain (our `zatca_record_document` guard does). **Z3 onboarding built (phase195, not yet on production):** Settings → ZATCA e-invoicing (Saudi companies only) — readiness checklist, environment (simulation / production; developer sandbox on local builds only), the Fatoora OTP. `api/zatca/onboard` checks rights as the user (`zatca_begin_onboarding`: settings.write, Saudi, VAT/CR/national address), makes the key + CSR, gets the compliance certificate, passes the six checks, gets the production certificate and stores the key and ZATCA token/secret in **Supabase Vault** (`zatca_finish_onboarding`, service role only; users cannot read the secret ids). A certificate that does not carry our key is refused. ZATCA's developer sandbox returns a fixed sample production certificate for another company, so in the sandbox the compliance certificate is kept. Each environment has its own chain (ICV restarts at 1). Tested on staging through the screen against the real sandbox: wrong OTP shows ZATCA's refusal, sandbox OTP connects with 6/6 checks; staging restored afterwards. **Z4 sending built 2026-12-12 (phase196, not yet on production):** a confirmed invoice or credit note is signed, joins the chain and goes to ZATCA right after Confirm, from any screen (the adapter raises a browser event, `ZatcaBackgroundSender` sends it): B2B (customer with a VAT number) to clearance, B2C to reporting. `api/zatca/send` checks rights as the user (`zatca_queue_document`: sales.write, connected, confirmed, dated from the connection day), then builds, signs, records (`zatca_record_document`, status 'sending', which locks the document) and sends; `zatca_record_result` keeps ZATCA's answer, the cleared copy and the phase 2 QR. Missing details (e.g. customer building number) stop it before it leaves StockBolt and are listed in plain words on the invoice. Unreachable = stays 'waiting'; refused = 'rejected' (unlocked, fix and Send again). Per-company **Retry automatically** (default on; settings page, with a Waiting to send list and Send all): retries every 15 min while the app is open, plus a daily Vercel cron `api/zatca/retry` (needs the CRON_SECRET env var on Vercel). A ZATCA document can't be cancelled the UAE way (credit note instead). The sandbox showed clearance and reporting need the **production** login (the compliance login gets 401), so onboarding now always keeps the production token/secret; in the sandbox only, signing uses the compliance certificate. Staging run 2026-12-12 against the real sandbox (made-up company, staging-only): B2C invoice REPORTED, two B2B invoices and a credit note CLEARED (one within ~1 s of Confirm without opening it), a missing building number stopped before sending then cleared after the fix, edit and cancel refused for the signed-in user, hash chain 1→5 linked, Arabic checked. Apply order on production: phase194 → 195 → 196, before the web deploy. **Z5 print (2026-12-12, app only, no migration):** Saudi invoices and credit notes print ZATCA's phase 2 QR once it may be shared — ZATCA's stamped QR once cleared or reported, the signed QR for a simplified one still on its way; otherwise (tax invoice not yet cleared, refused, never sent) the phase 1 QR stays. The print title follows ZATCA's B2B/B2C class once sent. The denser code grows so each dot stays ≥ 0.4 mm (about 34–38 mm; phase 1 stays 26 mm). Checked on staging: the cleared INV-1002 print draws the saved QR. Next: Z5 pilot — a real Saudi company connects on ZATCA's simulation portal with its own OTP (Rashid to find the pilot). **Oman Fawtara (2026-12-12, Rashid chose it next):** same model as the UAE — Peppol five-corner, an accredited service provider delivers the invoice and reports a tax data document to the Tax Authority; StockBolt partners with a provider. Dates still unsettled in public sources (pilot of ~100 large taxpayers from Aug 2026; then either Feb/Aug 2027 or 1 Apr 2027 above OMR 5m / 1 Oct 2027 for the rest, Decision 189/2026 as reported). Plan O1 data + PINT OM file → O2 lock after sending (reuse UAE E2) → O3 send via provider (reuse E3) → O4 supplier inbox (reuse E4) → O5 settings/compliance page → O6 real provider (on hold like E6). **O1 built 2026-12-12 (phase197, not yet on production):** `om_zone_code` on companies and contacts (CL-13-OM: mainland, Al Mazunah, Sohar, Duqm, Salalah, other), and the exemption-reason checks also accept VATEX-OM-01..12 / VATZR-OM-01..16; shown to Oman companies only (Company settings, customer form, product form). `src/lib/einvoice/pint-om.ts` builds PINT OM v1.0.1 XML for invoices and credit notes: 20-position transaction type (full/simplified, export, special zone), version 5 UUID from the document id, zone codes, reason codes (exports default to VATZR-OM-09/10), CL-02-OM credit note reason, HS codes on goods, OMR at 3 decimals, OMR tax total + rate for foreign currency; `checkPintOmInput` lists what a provider would refuse. The canonical now rounds at the document currency's decimals (2-decimal currencies unchanged), and an Oman product's exempt / zero-rated VAT category carries to the e-invoice. VERIFY with the provider's validator: CustomizationID, endpoint scheme 0248, HS listID, line VAT element, UUID namespace, 2 vs 3 decimals on totals. Checked on local staging (Kuwait test company temporarily marked Oman, restored): zone and reason save, Arabic RTL. **O2 built 2026-12-12 (phase198, not yet on production):** the e-invoice register takes `OM_VAT` / `pint_om_ubl`; `record_einvoice_document` and `record_credit_note_einvoice` accept them (an Oman e-credit note must name its invoice, like the UAE), and `cancel_einvoice_document` refuses a sent Oman e-invoice (correct it with a credit note). The three functions are patched from their live text by single-line anchors, each required once. The phase173 lock already covers every country, so a sent Oman invoice / credit note is locked (Edit and Void hidden). App: the e-invoice panel shows for Oman companies, builds the PINT OM file (v5 UUIDs of the document and of the corrected invoice, CL-02-OM reason from the credit note reason) and lists the Oman checks in plain words (EN/AR); a full tax invoice now also needs the buyer's VAT number. Checked on local staging (test company marked Oman, restored): missing details listed, file generated and stored as OM_VAT / pint_om_ubl with zones and the free-zone flag, marked sent with a made-up reference → locked, no Cancel; as the signed-in user (rolled back) a sent Oman e-invoice can't be edited or cancelled. **O3 built 2026-12-12 (no migration):** sending needed no database change; the UAE send path (queue, claim, record result, retry) never looked at the country. The pretend provider now takes PINT OM too and checks what a strict Oman provider would refuse: the PINT OM profile, a version 5 UUID, the transaction type, the seller's Oman VAT endpoint (scheme 0248), the buyer's endpoint on a full tax invoice, the tax total and the amount due. The E-invoicing settings page now opens for Oman companies with an Oman readiness list (VAT number, address, zone, provider) and the provider card; Company settings links to it. Checked on local staging (test company marked Oman, restored): provider connected, invoice generated and sent → accepted, stored as submitted with the provider reference, invoice locked; Arabic page OK. **O4 built 2026-12-12 (phase199, not yet on production):** the supplier e-invoice inbox works for Oman. The inbox reader already read any Peppol UBL file; the one gap was finding the receiving company: `einvoice_record_inbound` matched the provider participant id or the UAE Peppol ID (digits only), but on the Oman network (scheme 0248) a company is addressed by its Oman VAT number. phase199 adds that match for Oman companies only (one live line patched by an exact anchor; the UAE match is unchanged). App: the E-invoice inbox shows in the Purchasing menu for Oman too, and an Oman document says "VAT number" where the UAE one says "TRN". Checked on local staging (test company marked Oman, restored): a made-up supplier e-invoice addressed to the company's VAT number was stored once (a second delivery was ignored as a duplicate), the same number on a non-Oman company was not matched, the inbox page showed the supplier, 3-decimal VAT and total, and Create bill prefilled the bill (not saved). **O5 built 2026-12-12 (phase200, not yet on production):** the "Sent and not sent" overview (`einvoice_compliance`) read UAE e-invoices and UAE customer rules only. For an Oman company it now reads the Oman register rows and asks a business customer for a valid Oman VAT number and an address (new key `missing_vat`), not a Peppol ID or emirate; six live lines patched by exact anchors. A UAE company's answer is unchanged: on staging the old (phase176) and patched functions gave identical results for two UAE companies. App: the Oman E-invoicing page adds a plain "When it starts" note (no countdown, because the Oman dates are still being announced in phases), the overview and the customers card in Oman wording; the invoice editor shows the Oman hint (the company's and the customer's Oman VAT numbers, the customer's address). Checked on local staging (test company marked Oman, restored). O6 (a real Oman provider) stays on hold until a provider is chosen. |
| 12 | 🟡 **India extras**: MSME 45-day report ✅, e-way bill ✅, salary TDS (TCS dropped) | IN | Order agreed 2026-12-12 (Rashid): MSME first, e-way bill next, salary TDS last (it needs Doc 3 decisions). **TCS dropped:** the only TCS an auto-parts trader met was s.206C(1H) on sale of goods, removed from 1 Apr 2025; the TCS that remains (scrap, motor vehicles over ₹10 lakh, etc.) is narrow, so it waits for a customer who needs it. **12a MSME built 2026-12-13 (phase201, not yet on production):** a buyer must pay a micro or small enterprise within 15 days, or within the agreed term but never more than 45 days (MSMED Act 2006 s.15); paid later, the purchase is deducted only in the year it is paid (Income-tax Act 1961 s.43B(h), s.37(2)(g) of the Income-tax Act 2025) and the supplier is owed interest (s.16); MSME Form 1 reports dues over 45 days. New supplier fields, shown to India companies only: **MSME category** (micro / small / medium; medium is not covered by the rule) and **Udyam number** (`UDYAM-XX-00-0000000`, checked in the form and by a database check; typed in lower case or with spaces it is cleaned). New report **Reports → Purchases → MSME payments** (India only), from `msme_payment_report(from, to, as_of)` (read-only, runs as the user, RLS): bills of micro/small suppliers dated in the period; pay-by date = bill date + the supplier's payment terms capped at 45, or 15 days with no terms; what settles a bill is the same as the bill payment screen (confirmed payments incl. discount, posted TDS) plus confirmed debit notes linked to the bill, each counted on its own date; each bill is Overdue / Paid late / Not due yet / Paid on time with days late; totals for overdue, paid late, not due and the Form 1 figure (unpaid more than 45 days after the bill). No posting, no GL change. Checked on local staging with made-up bills (rolled back, then shown on screen on the test company marked India and restored): all four states, TDS + debit note settling a bill, a draft payment and a draft bill ignored, a medium supplier left out, another company sees nothing; wrong Udyam refused with the sentence. Also fixed: the form error banner showed raw keys like `msme.udyam_invalid` (same for the UAE Peppol and Saudi building checks) — it now shows the sentence. India companies run in English only, so the Arabic text exists but is not shown. **12a committed 27ab27a.** **12b e-way bill built 2026-12-13 (phase202, not yet on production):** goods above ₹50,000 per consignment need an e-way bill before they move (CGST Rule 138; a state may set its own intra-state limit). On a confirmed invoice of an India company an **E-way bill** panel (screen only) shows the goods value against ₹50,000, takes the transport (Part B: road / rail / air / ship, distance — 0 lets the portal work it out from the PIN codes, vehicle number and type, transporter ID and name, transport document number and date) and downloads the bulk-upload JSON for the portal (e-Waybill → Generate Bulk); the user uploads it there and types back the 12-digit number, the date and valid-until (filled in roughly at 1 day per 200 km, 20 km for over-dimensional cargo). Cancel marks it cancelled here (the portal cancel, within 24 hours, is the user's); a new one can then be made. File: `src/lib/einvoice/eway-bill.ts` from the same canonical as the IRN (tax split is the posting engine's), goods lines only (services left out), IGST or CGST+SGST rates per line, round off as otherValue when the invoice has no services, URP for an unregistered buyer, export as subSupplyType 3 / state 99 / PIN 999999; plain-words checks before the file is made (company GSTIN, address, city, PIN; customer GSTIN, PIN, state; HSN per line; vehicle or transporter by road; receipt number + date for rail/air/ship; distance 0–4000). Layout is NIC bulk schema 1.0.0621 as reported (bulk names transType / actualFromStateCode); **VERIFY with the portal's own bulk tool** — the list is in the file header. phase202: new table `eway_bills` (transport, last file, number, status draft/generated/cancelled; one live per invoice; RLS tenant + sales.write; no delete; a trigger allows only a confirmed invoice of an India company and freezes a cancelled row). Additive, no posting. Also: **PIN code** field for India on Company settings and the customer form (6 digits, same `address_postal` column as the Saudi postal code), and the IRN e-invoice now sends the India company's city and PIN code (they went out empty); GST unit codes now follow the company unit (KG → KGS, LITRE → LTR). Checked on local staging (Kuwait test company marked India with made-up GSTINs, then restored): wrong PIN refused, PIN saved, missing customer PIN listed, file built with the right GSTINs/PINs/states/HSN/vehicle, number recorded, cancel and re-prepare, panel hidden for Kuwait; as signed-in users (rolled back): Kuwait refused, second live e-way bill refused, generated without a number refused, delete has no effect, cancelled row frozen, other company sees nothing. **Production: phase197–202 applied 2026-12-13 (Rashid).** Left: the e-way bill number on the invoice print; a direct API connection (needs a GSP). Next: **12c salary TDS** (needs Doc 3 decisions). |
| 13 | Withholding tax on non-resident payments; corporate-tax / Zakat helpers | SA, OM, KW, QA, AE | |

**No-VAT country fixes (done 2026-12-10, app only, no migration).** Kuwait and
Qatar have no VAT and e-invoicing is built only for the UAE and India, so:
invoices of a no-VAT company print "Invoice" (not "Tax Invoice") unless the
document carries tax; the UAE e-invoice checklist (invoice editor), the
e-invoice panel (invoice view) and "Buyer type (e-invoice)" (customer form) show
only for AE/IN; the dashboard says "Invoices less credit notes" / "Bills less
debit notes" instead of "(excl. VAT)"; the commission note drops "excl. VAT";
the "Export supply (zero-rated…)" box is hidden without VAT unless ticked;
"UAE VAT Return" sits in Reports only for UAE companies (others file under
Accounting → Tax return); Bahrain and Oman print "VAT No." instead of TRN.
Decided 2026-12-10 (Rashid): leave as is — a UAE/BH/OM company that is not
VAT-registered keeps printing "Tax Invoice" (existing customers' prints unchanged).

Carried forward from earlier in the session (not country-specific):
- **Full-screen windows**: all 94 popups use one `Modal` (`src/ui/modal.tsx`);
  form windows open full screen, short yes/no confirmations stay small.
  **Done (F1, 2026-12-09):** `Modal` opens full screen by default (title bar,
  form centred in a card, phone status bar cleared, page behind locked);
  36 confirmations (void, delete, reverse, reopen, approve/reject, confirm
  posting) pass `size="dialog"` and stay a small box. App-only, no migration.

---

## Sources (checked 2026-12-08)

- Saudi labour amendments 2025 — [Clyde & Co, resignations](https://www.clydeco.com/en/insights/2025/03/ksa-labour-law-amendments-resignations), [Clyde & Co, leave](https://www.clydeco.com/en/insights/2025/04/KSA-Labour-Law-amendments-leave-entitlement), [Gulf News, maternity 12 weeks](https://gulfnews.com/world/gulf/saudi/saudi-arabia-maternity-leave-increased-to-12-weeks-from-10-1.103757932), [HRSD](https://www.hrsd.gov.sa/en/knowledge-centre/articles/317-0)
- Saudi GOSI — [Lockton](https://global.lockton.com/us/en/news-insights/saudi-arabia-introduces-new-social-insurance-reforms), [PwC GCC social security 2026](https://www.pwc.com/m1/en/tax/documents/2026/gcc-social-security-employment-updates.pdf)
- ZATCA waves — [ZATCA wave 25](https://zatca.gov.sa/en/MediaCenter/News/Pages/Wave25-E-invoicing.aspx), [KPMG SAR 187,500](https://kpmg.com/us/en/taxnewsflash/news/2026/07/saudi-arabia-e-invoicing-mandatory-for-taxpayers-with-revenue-above-sar-187500.html)
- Bahrain EOS via SIO — [EY](https://www.ey.com/en_gl/technical/tax-alerts/bahrain-implements-new-end-of-service-benefit-system-from-1-marc), [Lockton](https://global.lockton.com/us/en/news-insights/bahrain-implements-new-end-of-service-gratuity-for-expatriates), [Fragomen](https://www.fragomen.com/insights/bahrain-changes-implemented-to-the-end-of-service-gratuity-system-for-foreign-employees.html)
- Oman labour law 53/2023 — [PwC](https://pwc.com/m1/en/services/tax/me-tax-legal-news/2023/sultanate-of-oman-key-changes-to-the-new-oman-labour-law.html), [Tamimi](https://turtl.tamimi.com/story/omans-long-awaited-new-labour-law-is-finally-issued/), [Clyde & Co](https://www.clydeco.com/en/insights/2023/08/the-new-omani-labour-law)
- Oman e-invoicing — [Gulf News](https://gulfnews.com/business/economy/oman-mandates-e-invoicing-for-vat-registered-businesses-from-april-2027-1.500635473), [PwC 2026](https://www.pwc.com/m1/en/services/tax/middle-east-tax-news-alerts/2026/oman-e-invoicing-implementation-developments.html)
- Kuwait labour law — [DLA Piper](https://intelligence.dlapiper.com/global-expansion-employment/?c=kw), [Lockton](https://global.lockton.com/us/en/news-insights/kuwait-amends-labor-law-concerning-leave-and-end-of-service-indemnity), [Deloitte Kuwait 2026](https://www.deloitte.com/content/dam/assets-shared/docs/services/tax/2026/dttl-tax-kuwaithighlights-2026.pdf), [Tamimi Kuwait 2026](https://www.tamimi.com/our-knowledge/publications/through-the-looking-glass/kuwait-2026-the-strategic-shifts-investors-need-to-watch-now/)
- Qatar labour law — [Pinsent Masons](https://www.pinsentmasons.com/out-law/guides/qatar-labour-law-employers-need-know), [DLA Piper](https://intelligence.dlapiper.com/global-expansion-employment/?c=qa), [Tamimi 2025 roundup](https://www.tamimi.com/news/state-of-qatar-qatar-financial-centre-2025-roundup-what-employers-need-to-know/)
- GCC VAT / e-invoicing status — [PwC GCC indirect tax Q3 2026](https://www.pwc.com/m1/en/services/tax/middle-east-tax-news-alerts/2026/gcc-indirect-tax-news-roundup-q3-2026.html), [EY Qatar e-invoicing law](https://www.ey.com/en_gl/technical/tax-alerts/qatar-approves-draft-e-invoicing-law-and-implementing-regulations)
- UAE e-invoicing — [Deloitte](https://www.deloitte.com/middle-east/en/services/tax/perspectives/release-of-uae-einvoicing-legislation.html), [KPMG](https://kpmg.com/us/en/taxnewsflash/news/2026/07/tnf-uae-phased-implementation-of-e-invoicing-beginning-january-1-2027.html), [RSM](https://www.rsm.global/uae/node/272)
- India labour codes — [KPMG](https://kpmg.com/in/en/blogs/2025/12/implementation-of-labour-codes-what-changes-and-road-ahead.html), [HSF Kramer](https://www.hsfkramer.com/th/notes/employment/2025-posts/india-labour-codes-implemented-a-landmark-reform)
- UAE labour law (Federal Decree-Law 33/2021), India GST/TDS rules: from the existing project documents and earlier verified phases (phase122/123, AC-7).
