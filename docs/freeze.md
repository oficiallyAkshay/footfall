# Contract freeze

Date: 2026-12-05

Contract version: `1.3` for `adapter.md`, `1.6` for `output.md`.

Result: no major. A fresh reader ran the contract-lock review on `src/contract/adapter.md` and `src/contract/output.md` together and found no major.

The ids below are the current texts (see the dated notes). Each id is the `git hash-object` output for the file:

| Document | Content id |
|---|---|
| `src/contract/adapter.md` | `d91e69b19a287c27430db31633d03362570ffa64` |
| `src/contract/output.md` | `bfe3e124c7cc79a0295ad187b8aa3ebd14d74137` |

2026-12-19, version `1.3`: after the release of 2026-12-07 the preset files and the default `show_at` values are Stable, so the changes made after the freeze raise the contract version of both documents to `1.3`. A preset holds no threshold: the preset `show_at` key is gone, and every shape uses the default `show_at` values of `output.md`, which equal the removed preset values, so no output changes. The totals workflow runs once a week and by hand. Config schema, numbers file and State keep their versions (`1.1`, `1.1`, `1.0`). A fresh reader ran the contract-lock review again on the changes since `1.2` and found no major.

2026-12-21, still version `1.3`: the `footer` row of `output.md` changed, an Experimental member. On a numbers file that cannot be read, the footer shows `Numbers: could not load` in place of fixed floors.

2026-12-21, `output.md` version `1.4`: the `Repositories` row of the totals file changed. The totals file has been Stable since the release of 2026-12-07, so `output.md` raises its contract version to `1.4`. The `rule` text of the `repositories` total now names how many repositories the config lists ("of 9 listed"); the count, the keys and their meanings do not change, so the totals file stays version `1.0`. `adapter.md` stays `1.3`. A fresh reader ran the contract-lock review on this change and found no major. A test now fails when a contract file differs from its id here.

2026-12-22, `output.md` still version `1.4`: the totals paragraph of `output.md` names the workflow that publishes the totals file. The Pages workflow now runs the totals script before each deploy and the totals workflow is gone; the file, its keys and its exit codes do not change.

2026-12-22, `output.md` version `1.5`: the default of the `label` key of the numbers file changed. A metric with no `label` in the config is now written with its plain name (the Default labels list of `output.md`, for example `Page views, 14 days`), not with its metric name, and `render` shows that plain name for a metric whose label is missing or equal to its metric name. The keys and the meaning of `label` (the text the bar shows) do not change, so the numbers file stays version `1.1`. `adapter.md` stays `1.3`.

2026-12-22, `output.md` version `1.6`: the `render` and `footer` rows changed. When every metric they could show is stale, they show `Numbers not updated since <generated>.` in place of nothing (the bar) or an empty row (the footer). The numbers file and State do not change, so they keep their versions; `adapter.md` stays `1.3`.

2026-12-22, versions unchanged (`adapter.md` `1.3`, `output.md` `1.6`): the five Stability rows that said "Experimental until the first release, then Stable" now say Stable, with no before-release clause. The release of 2026-12-07 already made those members Stable, so no member, key or output changes.

Version `1.2` changes these members of `1.1`. Config schema `1.1`: the keys `shape` and `order`; a `metrics` entry that is not an object and a `label` that is not a non-empty string are refused. Numbers file `1.1`: the optional key `hidden`; real numbers and labels are written ahead of floors in display order; a kept entry takes `hidden` and its place from the run that keeps it. Adapters: the optional `repository` key of the `ecosystems` slice; `github.release_downloads` only when a published release carries files. New and Experimental: the preset files and the shape detection rules. State stays `1.0`.

Earlier rounds of this review found majors, which were fixed before the round above. That round left minors that change no output of a shipped preset. One of them was older than this version: `docs/spec.md` marked the Action inputs Experimental until the first release, while the two documents marked them Stable. The spec now marks them Stable as well.

Version `1.1` changed these members of `1.0`: the default `clonometer_branch` is `badges`; a store branch of `main` is refused; a thrown run-level code fails its source as `ADAPTER_ERROR`; `forgetFlip` and `resetState` are marked Stable.

After this freeze, a change to a Stable member of either document bumps its version and runs the review again on the changed document.
