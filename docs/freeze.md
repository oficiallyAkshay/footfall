# Contract freeze

Date: 2026-12-05

Contract version: `1.3`.

Result: no major. A fresh reader ran the contract-lock review on `src/contract/adapter.md` and `src/contract/output.md` together and found no major.

The ids below are the texts at version `1.3` (see 2026-12-19). Each id is the `git hash-object` output for the file:

| Document | Content id |
|---|---|
| `src/contract/adapter.md` | `0adf966229b00a6019c8abbb29eddc35994ec486` |
| `src/contract/output.md` | `dc38725e9df15b96725fc1cc1ad4b4b37872b23a` |

2026-12-19, version `1.3`: after the release of 2026-12-07 the preset files and the default `show_at` values are Stable, so the changes made after the freeze raise the contract version of both documents to `1.3`. A preset holds no threshold: the preset `show_at` key is gone, and every shape uses the default `show_at` values of `output.md`, which equal the removed preset values, so no output changes. The totals workflow runs once a week and by hand. Config schema, numbers file and State keep their versions (`1.1`, `1.1`, `1.0`). A fresh reader ran the contract-lock review again on the changes since `1.2` and found no major.

2026-12-21, still version `1.3`: the `footer` row of `output.md` changed, an Experimental member. On a numbers file that cannot be read, the footer shows `Numbers: could not load` in place of fixed floors.

Version `1.2` changes these members of `1.1`. Config schema `1.1`: the keys `shape` and `order`; a `metrics` entry that is not an object and a `label` that is not a non-empty string are refused. Numbers file `1.1`: the optional key `hidden`; real numbers and labels are written ahead of floors in display order; a kept entry takes `hidden` and its place from the run that keeps it. Adapters: the optional `repository` key of the `ecosystems` slice; `github.release_downloads` only when a published release carries files. New and Experimental: the preset files and the shape detection rules. State stays `1.0`.

Earlier rounds of this review found majors, which were fixed before the round above. That round left minors that change no output of a shipped preset. One of them was older than this version: `docs/spec.md` marked the Action inputs Experimental until the first release, while the two documents marked them Stable. The spec now marks them Stable as well.

Version `1.1` changed these members of `1.0`: the default `clonometer_branch` is `badges`; a store branch of `main` is refused; a thrown run-level code fails its source as `ADAPTER_ERROR`; `forgetFlip` and `resetState` are marked Stable.

After this freeze, a change to a Stable member of either document bumps its version and runs the review again on the changed document.
