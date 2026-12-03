# Claude knowledge quiz mod (`task-quiz`)

A Claude Code mod that shows you a random practice question in a band above the prompt every time you start a task. The quiz is for you alone: your prompt reaches the model unchanged, nothing about the quiz enters the model's context, and the question is drawn only after your task has started, so it never delays or blocks it.

It covers seven exam profiles, with a timed mock exam for each. All 1,246 questions are bundled; the mod fetches nothing at run time.

## Exams

| Id | Exam | Guide | Real exam | Questions |
| --- | --- | --- | --- | --- |
| `ccdv-f-2026-07` (default) | Developer – Foundations | July 2026 | 53 items | 176 |
| `ccdv-f` | Developer – Foundations | v1.1, from 7 December 2026 | 70 items | 200 |
| `ccdv-p` | Developer – Professional | v1.0, November 2026 | 70 items | 200 |
| `ccdv-p-hard` | Developer – Professional, hard set | v1.0, November 2026 | 70 items | 70 |
| `ccar-f` | Architect – Foundations | v1.0, July 2026 | 60 items | 200 |
| `ccar-p` | Architect – Professional | v1.1, from 7 December 2026 | 70 items | 200 |
| `ccao-f` | Associate – Foundations | v1.1, from 7 December 2026 | 70 items | 200 |

These are **not real exam questions** and are not endorsed by Anthropic. Check your exam's guide before relying on them:

- The five 200-question banks were written and reviewed by AI agents from the public exam guides and Anthropic's documentation (see [banks/README.md](banks/README.md)). 25 were first marked `unverified`; after a check against sources on 1 December 2026, two still were (`ccdv-p:172`, `ccar-f:049`). `ccdv-p:172` was reworded on 2 December so that it rests only on cited sources, which leaves `ccar-f:049`. The quiz does not label it. The review logs record what supports each of the others, including a few that rest on third-party pages or on inference.
- `ccdv-p-hard` is a harder set for the Developer – Professional exam: long scenarios where two options sound right and one stated fact rules the runner-up out, often with numbers to read (rate-limit headers, usage fields, cost per task). Claude wrote it from facts the `ccdv-p` bank already cites. Two separate reviewer agents then answered every question without seeing the key (69 of 70 matched, and the one miss turned out to be the reviewer's error) and checked the facts against the docs; the 23 fixes are in its `review-log.jsonl`. It holds exactly one mock's worth, so after `/quiz-exam ccdv-p-hard`, every `/quiz-mock` uses all 70 questions, in a new order.
- The **domain weights of the July profile are unofficial**, taken from a third-party prep site. They only affect how a July mock is split.

## Install

In a Claude Code terminal session:

```
/plugin install task-quiz --marketplace Nomad06/claude-knowledge-quiz-mod
```

Answer `y` to add the marketplace, pick a scope (user scope first), and set the `every` option if you like. The next task you start shows a question.

From a local clone instead: `git clone https://github.com/Nomad06/claude-knowledge-quiz-mod`, then from inside it run `claude plugin marketplace add .` and `/plugin install task-quiz@task-quiz`.

## Using it

- Start any task: a question appears above the prompt, header first (domain, then the practice set or, for other exams, the skill, and **Pick 2** when two answers are needed).
- Pick-1 questions grade on click. Pick-2 questions: toggle two options, then **Submit**; only the exact correct pair counts.
- After grading you see ✓/✗ on your choices, → on a correct option you missed, the explanation, and **Next question** / **Dismiss**.
- Options are reshuffled every time a question is shown.
- Each exam keeps its own deck across sessions, so nothing repeats until every question has been shown.
- The status line reads `Quiz <correct>/<answered> · streak <n>`, plus the exam id when it isn't the July-guide one.

On the terminal and desktop the quiz draws in the band above the prompt. The Claude mobile app (and VS Code) has no such band, so there the quiz opens in a pane.

| Command | Does |
| --- | --- |
| `/quiz` | Show a question now (works even while paused, but not while a mock is running) |
| `/quiz-off`, `/quiz-on` | Pause or resume the per-task question |
| `/quiz-stats` | Overall accuracy and up to 3 weakest domains (5+ answers each) |
| `/quiz-exam [id]` | Choose the exam (no id: pick from a list). Stats and the deck are kept per exam |
| `/quiz-set <1-6\|all>` | Limit questions to one practice set (July-guide exam only) |
| `/quiz-mock [resume\|new]` | Timed mock of the chosen exam in its own pane. `resume` continues a saved one; `new` discards it |
| `/quiz-reset` | Clear the chosen exam's stats and deck |

Commands answer in the band and as toasts rather than as transcript text, so the model never reads them.

### Mock exam

`/quiz-mock` draws as many questions as the chosen exam has, split across domains by weight, with 120 minutes on the clock. A mock keeps its exam even if you choose another one while it is unfinished.

- Keys while the pane has focus: `a`–`d` answer, `p` previous, `n` next, `f` flag, `r` review.
- **Review** shows a grid of every question (● answered, ◐ one of two, · unanswered, ⚑ flagged); press one to jump to it, or **Submit exam**. Submitting with unanswered questions asks first; they count as wrong.
- Nothing is graded until you submit or time runs out. The result shows percent correct, the 72% pass marker and each domain. The real exam reports a scaled score (pass: 720 of 1,000), so the marker is only a guide. There is no per-question review.
- Every question is scored, including exams that leave some items unscored. Architect – Foundations mocks draw from all scenarios, not the 4 of 6 a real sitting gets.

Every answer is saved, so `/quiz-mock resume` works after a restart. The clock runs only while the mock is open: **Pause and close**, or closing the pane, stops it. A computer left asleep with the mock open counts that time. A restart can give back up to 30 seconds.

There is one saved mock. Resuming it in a second session stops it in the first. Per-task practice is paused in the session running the mock, and mock answers don't count towards `/quiz-stats`.

## Upgrading from 0.2.0

Your deck and stats carry over to the July profile. The old copies stay in the store until you run `/quiz-reset` on that exam.

**Option** `every` (default 1): show a question on every Nth task. Set it in `/config` or at install.

## Development

`hooks/mock.ts` holds the mock's pure logic and `hooks/mock-pane.tsx` its timer and pane. Question banks live in `banks/<exam>/` (`questions.jsonl`, `guide.json`). The mod can't load JSON, so after editing one run `python3 scripts/generate_banks.py` and commit both it and `hooks/banks/`.

```
claude plugin validate .
claude plugin test .
tsc -p .            # once Claude Code has loaded the mod and laid .claude-plugin/types/
```
