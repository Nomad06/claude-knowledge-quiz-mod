# Claude knowledge quiz mod (`task-quiz`)

A Claude Code mod that shows you a random practice question in a band above the prompt every time you start a task. The quiz is for you alone: your prompt reaches the model unchanged, nothing about the quiz enters the model's context, and the question is drawn only after your task has started, so it never delays or blocks it.

176 questions across six practice sets are bundled with the mod (the July-guide profile); it fetches nothing at run time. Five more exam banks are bundled; `/quiz-exam` chooses between the six.

## Install

In a Claude Code terminal session:

```
/plugin install task-quiz --marketplace Nomad06/claude-knowledge-quiz-mod
```

Answer `y` to add the marketplace, pick a scope (user scope first), and set the `every` option if you like. The next task you start shows a question.

From a local copy instead: `claude plugin marketplace add ./task-quiz`, then `/plugin install task-quiz@task-quiz`.

## Using it

- Start any task: a question appears above the prompt, header first (domain, set, and **Pick 2** when two answers are needed).
- Pick-1 questions grade on click. Pick-2 questions: toggle two options, then **Submit**; only the exact correct pair counts.
- After grading you see ✓/✗ on your choices, → on a correct option you missed, the explanation, and **Next question** / **Dismiss**.
- Options are reshuffled every time a question is shown.
- A deck of question ids is kept across sessions, so nothing repeats until every question has been shown.
- The status line reads `Quiz <correct>/<answered> · streak <n>`, plus the exam id when it isn't the July-guide one.

On the terminal and desktop the quiz draws in the band above the prompt. The Claude mobile app (and VS Code) has no such band, so there the quiz opens in a pane.

| Command | Does |
| --- | --- |
| `/quiz` | Show a question now (works even while paused) |
| `/quiz-off`, `/quiz-on` | Pause or resume the per-task question |
| `/quiz-stats` | Overall accuracy and up to 3 weakest domains (5+ answers each) |
| `/quiz-exam [id]` | Choose the exam (no id: pick from a list). Stats and the deck are kept per exam |
| `/quiz-set <1-6\|all>` | Limit questions to one practice set (July-guide exam only) |
| `/quiz-mock [resume\|new]` | Timed mock of the chosen exam in its own pane. `resume` continues a saved one; `new` discards it |
| `/quiz-reset` | Clear the chosen exam's stats and deck |

Commands answer in the band and as toasts rather than as transcript text, so the model never reads them.

### Mock exam

`/quiz-mock` draws as many questions as the real exam has, split across domains by weight, with 120 minutes on the clock. Move with Previous and Next, flag questions, and jump around from the Review grid. Nothing is graded until you submit (or time runs out); the result shows percent correct, the 72% pass marker and each domain.

Every answer is saved, so `/quiz-mock resume` works after a restart. The clock runs only while the mock is open: closing or pausing it stops the time. Per-task practice is paused in the session running the mock. Mock answers don't count towards `/quiz-stats`.

**Option** `every` (default 1): show a question on every Nth task. Set it in `/config` or at install.

## Development

Question banks live in `banks/<exam>/` (`questions.jsonl`, `guide.json`). The mod can't load JSON, so after editing one run `python3 scripts/generate_banks.py` and commit both it and `hooks/banks/`.

```
claude plugin validate .
claude plugin test .
tsc -p .            # once Claude Code has loaded the mod and laid .claude-plugin/types/
```
