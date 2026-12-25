# Atlas

README.md has the commands. `pnpm verify` runs the type check, unit tests, and build together.

## Finishing the job

- When this thread has an open PR, every follow-up change belongs in it. Commit it, push it to the PR's branch, and update the description if it no longer matches. The user reviews the Vercel preview, which only shows pushed commits, so a local edit looks like nothing happened. This is standing permission to commit and push to that branch. It is not permission to merge.
- If the checkout is on another thread's branch or has changes you did not make, work in a new worktree from `origin/main`.

## Data sync

"Run a data sync and MyPriors update" means one PR with both:

1. Branch from the latest `origin/main`, then run `pnpm data:refresh`. (`pnpm data:sync` opens its own benchmarks-only PR, so use it only when MyPriors was not asked for.)
2. Download `https://mypriors.com/api/snapshot?view=core` and `?view=benchmark` to a temp folder, then run `python3 -I scripts/refresh-mypriors.py src/data core.json benchmark.json`. It prints anything that needs a decision.
3. Run `pnpm verify`, then open the PR with the `file-pr` skill. A sync request includes opening the PR.

Name every added and removed model in both the PR and your reply, by display name as `data:refresh` prints it ("GLM-5.4", not `glm-5-4`), plus any score or price change worth knowing. Do not add models to the lists below unless asked.

## Model lists

- `src/default-selected.ts`: models that start switched on. Frontier in the picker currently reuses this list, so "off by default" also drops a model from Frontier. Split the two lists if the user only asked for one.
- `notableFamilies` in `src/model-presentation.ts`: the Notable list.
