# Claim Check evaluation

Measures how trustworthy Claim Check is. Buyers will ask for this, and it protects you from shipping a prompt change that quietly makes it worse.

## What is measured
- **Acceptable %**: verdicts inside each case's `acceptable` list, with a **95% Wilson interval**. A small set shows direction, not precision: 16/16 is "100% of 16, plausibly 81-100", not "100% accurate".
- **False claims called Supported** and **true claims called Contradicted**: the dangerous mistakes, each with its own interval. The gate requires zero.
- Results by language (English, Malay, Chinese, Tamil).
- A **held-out report figure**, computed only from cases marked `"split": "report"`. Cases without a split count as `tune`.

## Running it
```
node eval/run.mjs --dry-run                          # validate the set and print the plan; no network, no quota
PRVAIL_URL=https://prvail.my PRVAIL_COOKIE="session=<value>" node eval/run.mjs
```
Use a test account on a plan with enough quota. It writes `eval/last-run.json`. The cookie comes from your browser
(DevTools, Application, Cookies, value of `session`) after signing in. **The run needs a live deployment and real AI
calls; it cannot be produced offline or against the local harness, whose AI is a stub.**

## Getting true cases without writing them by hand
```
PRVAIL_URL=https://prvail.my PRVAIL_COOKIE="session=<value>" node eval/draft-true-cases.mjs
```
Drafts candidates from the headlines your deployment has actually stored into `eval/true-candidates.json`, each with its
source URL. Nothing is merged automatically. A candidate becomes a case only once a person has confirmed the story is real
and stored, checked the guessed language, and deleted `needsReview`. Candidates are marked `split: "report"`: they are
unseen by the prompt, so keep them out of tuning runs.

## Rules for honest numbers
- Never tune the prompt against the same cases you report. The `tune` / `report` split enforces this: only the held-out
  figure may be quoted, and with no report cases the run says so rather than printing a flattering number.
- Re-run after any change to the prompt, the model or the retrieval threshold. Compare to the previous `last-run.json`.
- Do not quote a percentage externally until there are 50+ cases, and always quote the interval with it.
- The shipped 16 cases are the safety floor (never confirm a false rumour, say Unverified when unsure) across four
  languages. They are `tune` cases by default and contain no true claims, so the true-claim figure stays `n/a` until real
  stored stories are labelled.
