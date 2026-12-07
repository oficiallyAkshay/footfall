# Footfall: project brief

Problem: small developers build public repositories and rarely measure or show who uses them. No tool shows delivered value for a repository that has no package on a registry.

What Footfall does:

- It reads public sources (GitHub, a Clonometer ledger, a JSON address) and writes the numbers to one file on a branch of the project's own repository.
- A strip on the project's site shows the numbers.
- A count under its threshold shows as a floor ("< N"). From the threshold on, the real number shows.
- A new source or a custom metric joins the same file through an adapter file or a config entry. No core change is needed.

How it ships: a GitHub Action and a library function. No package, no hosting, no LLM.

Language: Node with no dependencies. Tests run with `node --test`.

Audience: indie developers who want to show the value of their work gently. The tool teaches what makes a repository valuable and gives a quick, modular start. It does not rank projects by size.

Stages and their owners: Carve (core and adapters), Enrich (writer, Action script, strip widget), Freeze (contract review), Presets, Assemble (manifest, licence, security policy), Workflows, README, Logo, Counter, Site, integration test, release prep.

Names fixed for later tickets: the page shell is `src/widget/shell.js`; the Action script is `src/action.js`. Both are exempt from the changed-line rule in `ci`.
