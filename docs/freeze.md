# Contract freeze

Date: 2026-12-05

Contract version: `1.2`.

Result: no major. A fresh reader ran the contract-lock review on `src/contract/adapter.md` and `src/contract/output.md` together and found no major.

The reader read these exact texts. Each id is the `git hash-object` output for the file:

| Document | Content id |
|---|---|
| `src/contract/adapter.md` | `7039c8758f5d66d212154c520d76d289284eb3d8` |
| `src/contract/output.md` | `88dc4a0e6f0206225bddf4954d54c41789829d73` |

Version `1.2` changes these members of `1.1`. Config schema `1.1`: the keys `shape` and `order`; a `metrics` entry that is not an object and a `label` that is not a non-empty string are refused; a preset `show_at` comes before the per-metric default. Numbers file `1.1`: the optional key `hidden`; real numbers and labels are written ahead of floors in display order; a kept entry takes `hidden` and its place from the run that keeps it. Adapters: the optional `repository` key of the `ecosystems` slice; `github.release_downloads` only when a published release carries files. New and Experimental: the preset files and the shape detection rules. State stays `1.0`.

Earlier rounds of this review found majors, which were fixed before the round above. That round left minors that change no output of a shipped preset. One of them was older than this version: `docs/spec.md` marked the Action inputs Experimental until the first release, while the two documents marked them Stable. The spec now marks them Stable as well.

Version `1.1` changed these members of `1.0`: the default `clonometer_branch` is `badges`; a store branch of `main` is refused; a thrown run-level code fails its source as `ADAPTER_ERROR`; `forgetFlip` and `resetState` are marked Stable.

After this freeze, a change to a Stable member of either document bumps its version and runs the review again on the changed document.
