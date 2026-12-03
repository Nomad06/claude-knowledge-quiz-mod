# Claude certification practice banks

1,000 original practice questions, 200 per exam. They were written by AI agents from the public exam guides and Anthropic's documentation, then checked by separate reviewer agents. These are not real exam questions and are not endorsed by Anthropic.

| Folder | Exam | Guide | Exam length | Review fixes | Unverified |
|---|---|---|---|---|---|
| `ccdv-p` | Developer – Professional | v1.0, November 2026 | 70 items | 13 | 8 |
| `ccdv-f` | Developer – Foundations | v1.1, from 7 December 2026 | 70 items | 51 | 5 |
| `ccar-f` | Architect – Foundations | v1.0, July 2026 (unchanged) | 60 items | 26 | 1 |
| `ccar-p` | Architect – Professional | v1.1, from 7 December 2026 | 70 items | 13 | 4 |
| `ccao-f` | Associate – Foundations | v1.1, from 7 December 2026 | 70 items | 14 | 7 |

All exams run 120 minutes, and the pass mark is a scaled 720 out of 1,000.

## Files in each folder
- `questions.jsonl`: one question per line, with `id`, `exam`, `guide`, `domain`, `skill`, `pick` (1 or 2), `question`, `options` (4), `correct` (0-based indexes), `explanation` and `sources` (supporting URLs). Architect – Foundations questions also have `scenario`, one of the guide's six scenarios. Questions whose key facts no one could confirm or rule out have `"unverified": true`.
- `guide.json`: domains with weights, each domain's question target in this bank, skills, exam length and the source of the guide.
- `review-log.jsonl`: every change the reviewer made, with severity, issue, fix and source.

## Quality checks
- **Domain counts:** each bank matches its guide's domain weights.
- **Two-answer questions:** 16–18% of each bank; their text ends with "(Pick 2)".
- **Answer length:** the correct option is about equally likely to be the longest, second-longest, third-longest or shortest.
- **Reason clauses:** an option that explains itself ("so that", "since", "because") should be correct about as often as one that does not. `check.py` reports both shares; `ccdv-p` and `ccdv-p-hard` were rebalanced on 2026-12-02, the other banks have not been.
- **Two-answer length:** `check.py` reports how often the shortest option is one of the two answers (chance is 50%).
- **Duplicates:** no near-duplicate questions.
- **Checker:** `check.py` re-runs all of these: `python3 check.py ccdv-p/questions.jsonl ccdv-p/guide.json`.

## Caveats
- Claude's products change quickly. In the current docs, for example, Opus 5.5, Sonnet 5.5, Fable and Mythos models reject forced `tool_choice`. Some exam guides still teach forcing as the way to guarantee a tool call. Where they disagree, the questions say which models support it.
- The 7 December guides were published on 17 November. Re-check against the guide PDF in the Partner Academy before your exam.
- Practice banks tend to be easier than the real exam, so a high score here isn't a guarantee.

## Mod-specific notes
- `ccdv-f-2026-07/` is not part of the five banks above: it is the mod's original 176 questions, kept as the July 2026 guide profile. Its domain weights are unofficial (see the note in its `guide.json`).
- A study-notes block unrelated to the bank itself was left out of `ccdv-f/guide.json`.
- `ccdv-p-hard/` is not part of the five banks either: 70 harder Developer – Professional questions (one full mock, split by the guide's weights), written on 2026-12-01 to be closer to the real exam. Each is a long scenario whose runner-up option is ruled out by one stated fact, which the explanation names. They reuse facts and sources from `ccdv-p`; the few facts that bank did not already cite (cache-read refresh, subagent tool inheritance, rate-limit header names, tool_result ordering, settings precedence, batch expiry) were checked against the docs on 2026-12-01. They pass `check.py`. Two reviewer agents then solved every item blind (69 of 70 agreed with the key; on the miss the docs backed the key) and checked facts against the docs. No key changed; 23 items were fixed for missing stem facts, giveaways, facts or sources, recorded in `review-log.jsonl`.
- On 2026-12-01 the 25 questions marked unverified were checked against sources: 23 had the flag removed (7 with text fixes); `ccdv-p:172` and `ccar-f:049` kept it. The table above counts the original review; the entries dated 2026-12-01 in each `review-log.jsonl` give the details.
- On 2026-12-02 `ccdv-p` and `ccdv-p-hard` had a second review: a blind solve of all 270 questions, a check of product facts against the cited pages, and answer-pattern statistics. No key changed. 83 `ccdv-p` and 29 `ccdv-p-hard` questions were edited. 38 of them were fixed for a fact, a missing or contradicted stem fact, a defensible second answer or a giveaway in that one question. The rest were reworded so the correct option no longer stands out by having no reason clause or by its length. `ccdv-p:172` was reworded to rest only on cited sources and its `unverified` flag was removed. The entries starting "2026-12-02" in each `review-log.jsonl` give the details. Stems in `ccdv-p` are still much shorter than the official sample questions, so treat it as the easier set.
