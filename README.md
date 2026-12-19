# Bench

**Job kits for Claude Code.** See every skill, plugin and MCP server you have, then load
only the ones a job needs. Each new chat starts lighter, and the agent still knows the
other tools exist.

> Status: v0.1, early. Claude Code only. Tested on Windows 11 with Claude Code 2.1.x.

## Why

Every skill you install adds its name and description to every new chat. With 100+ skills,
that is thousands of tokens before you type a word, and the agent has to pick from a long list.

Bench puts your tools into **kits** (film, website, data…). Pick a kit, and:

- tools in the kit are **on** (fully loaded),
- tools in no picked kit are **name only** (the agent sees the name and can suggest them),
- tools on your **off** list stay **off**.

## How it works

Bench is a small command-line tool. It uses Claude Code's own switches in your user
`~/.claude/settings.json`:

- `skillOverrides` (on / name-only / off) for skills in `~/.claude/skills`
- `enabledPlugins` (true / false) for plugins

Only the values of those two keys change. Bench saves the file again as formatted JSON
with the same indent, line endings and BOM, so spacing inside the file can move, but every
other setting keeps its value. A change applies in your **next new chat** (Claude Code
reads settings when a chat starts).

## Install

Needs Node.js 20 or newer. Bench is not on npm yet. From this folder:

```sh
npm install -g .
bench help
```

Or run it without installing: `node bin/bench.mjs help`.

## Quick start

```sh
bench scan                    # see what you have (read-only)
bench kits init --dry-run     # preview starter kits
bench kits init               # write ~/.bench/kits.json
bench use video --dry-run     # preview the changes
bench use video               # switch (backs up settings first)
bench skill install           # optional: the tiny Bench skill for the agent
```

Then open a new chat.

## Commands

| Command | What it does |
|---|---|
| `bench scan [--json] [--no-page]` | List every skill, plugin and MCP server with its state and a rough token cost. Writes `~/.bench/catalog.json` and a local page `~/.bench/catalog.html`. Read-only. |
| `bench find <words>` | Find a tool: its id, state and the kits that hold it. |
| `bench kits init [--dry-run] [--force]` | Make starter kits from what you have. Never overwrites your kits file unless `--force` (then it backs it up). |
| `bench kits list` | Show your kits. |
| `bench use <kit…> [--dry-run] [--verbose]` | Switch to these kits. `core` alone = only the always-on tools. `all` = every kit. |
| `bench status` | One line: which kit is on, and whether settings changed outside Bench. |
| `bench doctor` | Check settings, the kits file and backups. |
| `bench doctor --restore` | Put back the settings from before the last change. Run it again to undo the restore. |
| `bench doctor --restore <file>` | Put back a file from `~/.bench/backups/`. Any other file needs `--force`. |
| `bench doctor --restore --original` | Put back the settings from before Bench's first change. |
| `bench skill install [--command "<cmd>"] [--dry-run] [--force]` | Add the tiny Bench skill to `~/.claude/skills/bench`. |

## The kits file

`~/.bench/kits.json`. Kits are lists of **exact tool ids**, as `bench scan` and
`bench find` show them:

```json
{
  "version": 1,
  "core": ["skill:bench", "skill:find-skills"],
  "kits": {
    "video": { "label": "Video and film", "tools": ["skill:storyboard", "plugin:watch@claude-video"] },
    "website": { "label": "Websites and UI", "tools": ["skill:frontend-design"] }
  },
  "off": ["skill:old-experiment"]
}
```

- `core` is always on. The Bench skill itself is always on.
- `off` stays off, unless a kit you pick names the tool.
- A skill in no list becomes name only when you use a kit.
- A skill you set to `off` yourself stays off, unless a kit you pick names it.
- A skill you set to `user-invocable-only` is never changed.
- A plugin in no list is never touched. A plugin installed for one project only is shown, never switched.

`bench kits init` makes a first version by matching whole words in each skill's name and
description. Plugins go in only if your settings already turn them on or off. It is only a start: move ids between lists as you like. Bench never rewrites
this file on its own.

## The Bench skill

`bench skill install` adds a short skill that tells the agent to:

1. run `bench status` at the start of a work task,
2. use `bench find` when a tool is missing,
3. tell you which `bench use <kit>` command to run.

The skill **never switches kits on its own.** You run the command, then open a new chat.

## Safety

- Only `skillOverrides` and `enabledPlugins` in your **user** settings file are changed.
- Every change can be previewed with `--dry-run` and is backed up first (`~/.bench/backups/`, last 20 kept). The settings from before Bench's first change are kept apart and never deleted.
- Backups are copies of `settings.json`, so they can hold API keys from its `env` block. Bench makes them readable by you only (on macOS and Linux). Treat the folder like the settings file.
- Files are written in one step (temp file + rename), so a crash never leaves half a file. Bench follows a symlinked `settings.json` to its real file, keeps its file mode, and retries if Windows has it locked for a moment.
- Bench stops if `settings.json` is not valid JSON or has a shape it does not know. It also checks, just before saving, that nobody changed the file while it worked. A very short gap remains, so avoid switching kits while another tool edits settings.
- `bench scan` reads only the **names** and transport type of MCP servers. It never reads their commands, URLs, environment variables or headers.
- No network. No telemetry. Nothing is installed from a URL.

## Limits

- **claude.ai skills and connectors** (synced from your claude.ai account) cannot be switched by a script. Bench shows them as `fixed`.
- **MCP servers** have no global on/off switch in Claude Code. Bench lists them as `fixed`.
- **Plugin skills** follow their plugin: switch the plugin, not the skill.
- If organisation (managed) settings or a project's `.claude/settings*.json` also set these keys, they can win. Bench warns you when it finds them.
- Token numbers are estimates (about 4 characters per token).

## Undo

```sh
bench doctor --restore             # put back the settings from before the last change
bench doctor --restore --original  # put back the settings from before Bench
```

To stop using Bench: restore the original, delete `~/.claude/skills/bench` and `~/.bench`, then
`npm uninstall -g bench`.

## Settings locations

Change where Bench looks with environment variables (useful for tests):
`BENCH_HOME`, `BENCH_CLAUDE_DIR`, `BENCH_CLAUDE_JSON`, `BENCH_DATA_DIR`, `BENCH_KITS`,
`BENCH_MANAGED_SETTINGS`.

## Tests

```sh
npm test
```

Tests run on a fake home folder in your temp directory. They never touch your real settings.

## Roadmap

- Hermes Agent adapter
- Per-project kits
- Usage counts from local logs ("unused in 30 days")
