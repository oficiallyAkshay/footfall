# Adoption plan: Clonometer first, then Ensemble and Pierless

Footfall reads the Clonometer ledger. If Footfall shows one wrong count, every site that uses it shows that count. So adoption runs in two steps. The first step uses one repository. The second step starts only when the first step has proved the counts.

Only our own repositories and our own data are used. No person is contacted.

## Step 1: Clonometer alone, two weeks

Before the first run, check that the `clonometer_branch` and `clonometer_file` settings name the branch and file where Clonometer writes its ledger. The rules for both settings are in `src/contract/adapter.md`.

1. Add the Footfall workflow to Clonometer, then run it once by hand with `workflow_dispatch` (the action has no preview input). Compare the numbers file on the store branch with the Clonometer ledger one time. This is the smallest first step.
2. If the two agree, leave the workflow on its daily schedule (`cron`) on Clonometer.
3. Each day for two weeks, read the counts and compare each one with the Clonometer ledger value for the same day.

| Footfall count | Ledger value |
|---|---|
| `clonometer.clones_7d` | `last7` |
| `clonometer.clones_total` | `total` |
| `clonometer.unique_cloners` | `window.uniques` |

A count passes when it equals the ledger value for that day. A count that shows as a floor ("< N") passes when the ledger value for that day is under N. Footfall does not write the real value of a floor, so the ledger is the only place to check it. A count that is missing from the numbers file does not pass.

Step 1 is done after 14 days in a row in which every count passes. One day with a count that does not pass stops the step. Find the cause, fix it, and start the 14 days again.

## Step 2: Ensemble and Pierless

Step 2 starts only when Step 1 is done. Add the Footfall workflow to Ensemble and to Pierless, with the same settings as Clonometer. Check the first run on each repository against its own source numbers.

## Test condition

- For two weeks, each Footfall count equals the Clonometer ledger value for the same day.
- Only our own repositories and data are used.
- No person is contacted.

## Undo

- Remove the Footfall workflow from the repository.
- Delete the numbers branch of that repository. The default name is `footfall`.

Footfall only reads the Clonometer ledger branch and never writes to it. An undo does not change the ledger.
