# Agent evals

Each scenario replays a failure that kept coming up in real Atlas threads. A run is a real `claude -p` session on your subscription, working in a private copy of the repo with a fake GitHub, fake T3 Code tools, and recorded upstream data.

```sh
node evals/run.ts --config candidate --only env-check --model claude-haiku-5-5   # first, after any sandbox change
node evals/run.ts --config baseline --n 3 --model claude-haiku-5-5 --effort medium
node evals/run.ts --config candidate --n 3 --only followup-push,data-sync         # Opus 5.6, low effort
```

`--max-usage 0.9` stops new runs once the 5-hour window reaches 90%. Haiku costs about $0.02 a run, Opus about $0.50, so iterate on Haiku and confirm on Opus. `--keep` leaves the sandbox on disk.

## What you can edit

Everything the agent sees is in `evals/configs/<name>/`. Copy a folder to try an idea.

| File | What it is |
| --- | --- |
| `global.md` | Global instructions (`~/.codex/AGENTS.md`) |
| `system.md` | The text T3 Code appends to the system prompt |
| `skills/` | Skills |
| `tools.json` | T3 tool names, descriptions, and schemas |
| `settings.json` | Claude Code settings |
| `repo/` | Files committed on top of the repo: `AGENTS.md`, scripts |
| `local/` | Untracked files placed in `.local/` |

Configs, results, and `evidence.md` are gitignored because this repo is public and they hold personal config.

## Adding a scenario

Add an entry to `scenarios.ts`: a prompt, an optional `setup`, and a `grade` that reads the final Git and PR state. Check state rather than wording where you can. Before trusting a failure, read the transcript in `evals/results/` and make sure the sandbox did not cause it.

## Limits

- The OS sandbox blocks the network, writes outside the run, and reads of your real config. Chromium cannot start in it, so nothing here tests visual work.
- Delegates are scripted. `council-once` tests how the council is run, not the quality of reviews.
