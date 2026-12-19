---
name: bench
description: Job kits switcher. At the start of a work task, or when a needed skill shows by name only, run bench status and suggest the right kit. Never switches on its own.
---

# Bench (job kits)

Bench decides which skills and plugins load in new chats. Some skills show as a
name only: you can see them, but their instructions are not loaded.

## When to use
- At the start of a work task (skip for quick questions).
- When the task needs a skill that shows by name only, or a tool you cannot find.

## Steps
1. Run `{{BENCH}} status`. It prints one line: the kits that are on.
2. If the task needs a tool you do not have, run `{{BENCH}} find <words>`.
   It shows the tool id, its state and which kits hold it.
3. If a different kit is needed, tell the user in one line:
   "This job needs the <kit> kit. Run `{{BENCH}} use <kit>`, then open a new chat."
   You may show the preview with `{{BENCH}} use <kit> --dry-run`.

## Rules
- Never run `bench use` or `bench doctor --restore` unless the user says yes in chat.
- Never edit `settings.json` or the kits file by hand to switch tools.
- A switch starts only in the next new chat. Say so.
- Tools marked "fixed" (claude.ai skills, MCP servers) cannot be switched by Bench.
