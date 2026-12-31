# The landscape: what already exists

Surveyed on 2026-10-27; four tools added on 2026-10-29. On 2026-12-02, OpenSpec was found to be
spec-anchored and Tessl to aim at it, and Spec Kit was checked again in its own repository. The tools of spec-driven development change from
month to month, and this survey is not exhaustive.

## The vocabulary

Birgitta Böckeler (martinfowler.com, October 2025) divides spec-driven development into three
levels:

- **spec-first** — a specification is written before the code and guides one change; it is not
  kept afterwards;
- **spec-anchored** — the specification is kept and maintained for the life of the system, and the
  code is held to it;
- **spec-as-source** — the specification is what people maintain, and the code is produced from it.

SpecSheriff is spec-anchored with mechanical enforcement, and spec-as-source in part: the types,
the RuntimeChecks that check data at run time, and any registry that the code reads as data are
generated from the specification.

## What exists

| Family | Examples | What they share with SpecSheriff | What they lack |
|---|---|---|---|
| Spec-driven toolkits for coding agents | GitHub Spec Kit, Kiro (AWS), OpenSpec, BMAD-METHOD, Tessl | a specification written before the code, guiding an agent | the specification is markdown; no binding of each symbol of the code or each test to a rule; no mechanical gate on a commit. Kiro and BMAD-METHOD are spec-first in practice: their specifications cover one feature or one change and are not maintained once the feature or the change is done. In Spec Kit, each team chooses what happens to a feature's specification once the feature is delivered. Spec Kit's documentation describes four ways of handling that specification, and names none of them as the default. One of these ways, the living spec, keeps each feature's `spec.md` as the contract that the code is held to. That way is spec-anchored. Nothing in Spec Kit checks that a team keeps to the way that the team chose. The workflow bundled with Spec Kit pauses for a person to approve or reject the whole specification, and then the whole plan. Nothing ties the person's decision to the text that the person approved or rejected. The statements about Spec Kit in this cell were checked at commit 8b2ac90 of github/spec-kit on 2026-12-02. OpenSpec is spec-anchored. When a change is archived, its edits to the requirements are merged into the specification of the system, in `openspec/specs/` (checked on openspec.dev on 2026-12-02). Tessl aims to be spec-anchored and explores spec-as-source (Böckeler, 2025) |
| Requirements traceability from regulated industries | OpenFastTrace, StrictDoc, Doorstop, Sphinx-Needs, BMW Lobster, mantra | permanent identifiers, links, tags in code and tests, coverage reports; Doorstop's review stamp, which is cleared when an item's text changes, is the same idea as an owner's approval | built for human audit rather than for agents; no reviewer judging what the code does against the rules; no doctrine of how a rule is written; no split between a technology-free base and a replaceable technical appendix |
| Recent research and small projects | Spec Growth Engine (H. Grabowski, arXiv 2606.27045 and 2610.11725, 2026); LiveSpec; KeelSpec | a machine-readable spec graph; contract kept apart from design; the agent's context scoped to an ownership path; a deterministic drift gate as a git hook (Spec Growth Engine). `@spec` anchors in code and an LLM review of plans (LiveSpec). Typed artefacts, cross-references and a CI gate on drift (KeelSpec) | code is held to the graph through its import graph, not through per-declaration tags (Spec Growth Engine); specifications are markdown per feature, and the LLM reviews the plan rather than the code against the rules (LiveSpec); no binding of code or tests to rules (KeelSpec) |

Added on 2026-10-29, each read at its own source that day:

| Tool | What it shares with SpecSheriff | What it lacks |
|---|---|---|
| Qodo Merge (PR-Agent), its ticket compliance | a model judges a pull request against the ticket it names | the result is a label or findings on the pull request, advisory: no source describes it blocking a merge; no ids, no approval of the ticket's text, no tags, no deterministic check |
| SpecGate | a sign-off holding a SHA-256 hash of the specification's text, which goes stale when the text is edited; tests carrying the id of the requirement they verify; a deterministic check in CI that fails on a requirement with no test or a dangling tag | the sign-off covers a change, not each rule; ids come from headings, so they are not permanent; code is mapped by path globs, not tagged; no hook at an edit or a commit; no reviewer |
| SpecDrive | ids never reused or renumbered; `@spec` tags in tests and in the main modules of the code; a deterministic check of coverage and of orphan tags | not every symbol is tagged, and the code's tags are not checked; the check runs only when the agent's skill runs it, with no hook; approval is given in conversation and recorded nowhere; no reviewer |
| Spec Trace, a community extension of Spec Kit | requirement ids in the specification, tests citing them, orphan tests found | tests only, not code; its matrix is produced by the agent following prompts, and nothing shipped checks it; no approval, no hook, no reviewer |

## Where SpecSheriff differs

The parts exist separately, some of them for decades, and no source found holds them together:
rule nodes with permanent ids, each approved by one of its owners and a draft again after a change to
its wording; every symbol of the code and every test bound to a rule by its id; deterministic checks at
each edit an agent makes and at every commit; and the three parts below. SpecGate comes nearest on an
approval tied to the text and a deterministic gate, SpecDrive on permanent ids tagged into code
and tests, Qodo on a model judging a change against its requirement.

1. **An independent reviewer as a gate on every commit that carries out a step of a task**, deliberately given nothing from the session
   that wrote the code: only the change, the task file with the step, and the text of the rules that bear on the commit. It refuses a
   commit whose code does something that none of its rules states, or leaves out what the step requires,
   naming the rule and the line of code. Of the reviews described in this survey, two come nearest to SpecSheriff's reviewer.
   Qodo's review reads the ticket rather than rules, on the pull request, and only advises. Spec Kit's
   converge step has the coding agent itself compare the code with the feature's specification, and
   also look for code that the specification does not call for. The step never refuses a commit: it adds a
   task for each difference it finds between the code and the specification.
2. **A doctrine of how a rule is written**, each item derived from a way requirements were seen to
   decay silently: a count in prose that goes stale, a figure measured on one instance, a general
   word without its object, a rule written against a name rather than a property, an allow-list
   where a deny-list was needed.
3. **A technology-free base specification beside a replaceable technical appendix**, so that the
   same rules can be implemented on another stack, or with another look, without editing a rule.

## Sources

- [Understanding Spec-Driven-Development: Kiro, spec-kit, and Tessl](https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html) — B. Böckeler, martinfowler.com
- [The Spec Growth Engine](https://arxiv.org/pdf/2606.27045) and [Implementing the Spec Growth Engine](https://arxiv.org/abs/2610.11725) — H. Grabowski, arXiv; [grabow/spec-growth-engine](https://github.com/grabow/spec-growth-engine)
- [julien-m/livespec](https://github.com/julien-m/livespec)
- [Tech-Res-Group/keelspec](https://github.com/Tech-Res-Group/keelspec)
- [Best Spec-Driven Development Tools for AI Coding in 2026](https://www.augmentcode.com/tools/best-spec-driven-development-tools) — Augment Code
- [Spec-Driven Development in 2026](https://dev.to/krlz/spec-driven-development-in-2026-what-it-is-the-tooling-and-how-teams-actually-use-it-2fk2) — DEV Community
- [Spec Kit vs Kiro vs Tessl](https://particula.tech/blog/spec-driven-development-tools-spec-kit-vs-kiro-vs-tessl) — particula.tech
- [cameronsjo/spec-compare](https://github.com/cameronsjo/spec-compare)
- [OpenFastTrace user guide](https://github.com/itsallcode/openfasttrace/blob/main/doc/user_guide.md)
- [StrictDoc user guide](https://strictdoc.readthedocs.io/en/stable/strictdoc_01_user_guide.html)
- [RTEMS — requirements tooling](https://docs.rtems.org/docs/6.2/eng/req/tooling.html) (an evaluation of Doorstop and others)
- [bmw-lobster-tool-cpp](https://pypi.org/project/bmw-lobster-tool-cpp), [mantra](https://lib.rs/crates/mantra)
- [Qodo — ticketing integrations](https://docs.qodo.ai/install-and-configure/integrations/ticketing-integrations), [qodo-ai/pr-agent](https://github.com/qodo-ai/pr-agent)
- [fpavia111-creator/specgate](https://github.com/fpavia111-creator/specgate)
- [junov/SpecDrive](https://github.com/junov/SpecDrive)
- [Quratulain-bilal/spec-kit-trace](https://github.com/Quratulain-bilal/spec-kit-trace), listed in [Spec Kit's catalog of extensions](https://github.com/github/spec-kit)
