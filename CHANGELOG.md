# Changelog

All notable changes to Vulcan are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- `llms.txt`: index of the docs, protocol and code for AI assistants and LLM crawlers ([llmstxt.org](https://llmstxt.org)).
- `docs/ARCHITECTURE.md`: roles, phases, messages, gates, failure handling, diagram.
- Frontmatter on every agent and skill; `scripts/validate-definitions.mjs` checks it and feature specs against the protocol in `CLAUDE.md`.
- `scripts/validate-messages.mjs`: checks a `messages.jsonl` audit trail (schemas, sequencing, gate respected).
- `node:test` suite and `npm run check`; CI runs the new validators and tests.

### Fixed
- Frontmatter and JSONL parsers ignore a leading UTF-8 BOM, so specs and audit trails saved from Windows editors still parse.
- Feature-spec lint rejects empty or non-string required fields (`title: ""`, `feature: 123`, a bare `feature:` map) instead of treating them as present.
- `validate-definitions.mjs` exits 2 with a usage/root error instead of throwing when the path is missing, a file, or given extra arguments; `validate-messages.mjs` treats leading-dash args as flags (exit 2) rather than as file names.
- `validate-messages.mjs` rejects `SHIP_DONE` when an assigned expert never sent `IMPLEMENTATION_DONE`, and requires `files_created` / `files_modified` to be arrays of strings.
- `validate-messages.mjs` no longer crashes when `issues`/`findings` is not an array or holds non-object items; it reports them as errors.
- `validate-messages.mjs` rejects a `FEATURE_PLAN` whose `agents_needed` is not a non-empty array of known experts (a string was silently split into characters).
- `validate-messages.mjs` flags any message logged after `SHIP_DONE`.
- `validate-definitions.mjs` reports a malformed agent frontmatter instead of crashing the whole run.
- Frontmatter parser keeps commas inside quoted list items (`["a, b"]` is one item) and reports unterminated quotes.
- Frontmatter parser rejects duplicate and empty keys instead of silently keeping the last value.
- `validate-messages.mjs` fails an empty `messages.jsonl` (it used to pass with 0 messages) and reports a missing file instead of throwing.

### Changed
- README rewritten in English, problem-first, with run and verify sections.
- `validate-index.sh` matches entries by file path instead of bare name.
- Sample spec moved to `examples/conductor-phase1-run/feature.md`, next to the run it produced.

### Removed
- Duplicate root `CODEOWNERS` and `.github/SUPPORT.md` (merged into root `SUPPORT.md`).

### Added (earlier)
- `SECURITY.md`, `CONTRIBUTING.md`, `.editorconfig`, and `.gitignore` for repo hygiene.
- Quickstart section in README pointing to `CLAUDE.md` and `templates/` for faster onboarding.
