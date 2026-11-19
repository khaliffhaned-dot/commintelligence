# Claim Check evaluation

Measures how trustworthy Claim Check is. Buyers will ask for this, and it protects you from shipping a prompt change that quietly makes it worse.

## What is measured
- **Acceptable %**: verdicts inside each case's `acceptable` list.
- **False claims called Supported** and **true claims called Contradicted**: the dangerous mistakes. The gate requires zero.
- Results by language (English, Malay, Chinese, Tamil).

## Running it
```
PRVAIL_URL=https://peranti.app PRVAIL_COOKIE="session=<value>" node eval/run.mjs
```
Use a test account on a plan with enough quota (16 cases). It writes `eval/last-run.json`.

## The cases need your input
`claims.json` ships with 16 cases that can be written without your data: clearly false claims and unknowable ones. They test the safety floor
(never confirm a false rumour, say Unverified when unsure) and cover four languages.

It has **no "true" cases**, because they depend on what your platform has stored. To add them:
1. Open a recent Malaysian story that is in your Monitor feed.
2. Write the claim the way a rumour would state it, in English or Malay.
3. Add `{ "id": "t-...", "lang": "en", "label": "true", "claim": "...", "acceptable": ["Supported"] }`.
4. Aim for 20+ true cases and 10+ false cases about real stored stories, then re-run. Until you do, the true-claim figure is "n/a" and you should not quote accuracy externally.

## Rules for honest numbers
- Never tune the prompt against the same cases you report. Keep a second, unseen set for reporting.
- Re-run after any change to the prompt, the model or the retrieval threshold. Compare to the previous `last-run.json`.
- A small set shows direction, not precision. Do not quote a percentage externally until there are 50+ cases.
