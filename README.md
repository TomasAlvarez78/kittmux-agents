# kittmux-agents

The `kittmux` workflow pack: a flow that takes a change through phases done by agents, with gates that a person
decides. It was created from agent-kit's template, and runs on a copy of its engine.

| Where | What |
|---|---|
| `.claude/skills/kittmux-flow/workflow.json` | The flow: its phases, gates, lanes and returns |
| `.claude/skills/kittmux-flow/SKILL.md` | What the orchestrator does with each phase |
| `.claude/agents/` | The agents, one file each |
| `.claude/skills/kittmux-flow/engine/`, `lib/` | The copy of the engine. Don't edit it |
| `scripts/sync-engine.mjs` | Updates that copy |
| `test/` | The pack's tests |

## Install it in a repository

Copy the pack's `.claude/` folder into the repository. If it already has one, copy what is inside `agents/` and
`skills/` next to what is there. Then add `.agents/kittmux/` to its `.gitignore`: that is where records and evidence go.

In Claude Code, ask for a change with the `kittmux-flow` skill. The commands also work by hand, from the root of the
repository and on a branch for the change:

```sh
node .claude/skills/kittmux-flow/govern.mjs start --change first-change --lane default
node .claude/skills/kittmux-flow/govern.mjs next --change first-change
node .claude/skills/kittmux-flow/board.mjs --terminal --once
```

## Change the flow

Edit `workflow.json`, give each agent it names a file in `.claude/agents/`, and run `npm test`. What an author changes
most:

| Field | What it does |
|---|---|
| `phases`, `returns` | The steps, and where a rejection goes back to |
| `lanes` | Shorter or longer versions of the flow, for different kinds of change |
| `ticket` | `true` when every change has a ticket, like `DEMO-1` |
| `sdd` | `"none"` here. `"openspec"` when changes are written with OpenSpec |
| `tests`, `unit` | Failing test first, and one round per task (only with `sdd` `"openspec"`). Both need phases for it |
| `auditor`, `checks` | Who audits, and the commands that decide by themselves |
| `close` | Who closes a change, and what must be there |
| `language` | Language of the engine's messages and of what agents write: `"en"` or `"es"` |

All fields are in agent-kit's `openspec/specs/workflow-format/spec.md`. No field turns off the fixed rules: only a
person approves a gate, no push, `--force` or `reset --hard`, no commits on protected branches, and evidence is never deleted.

## Tests

```sh
npm test
```

They take a made-up change through every lane, doing what `next` says, so they follow the flow when it changes. No AI
tool runs. Two things depend on your project, and need lines of your own in `test/pack.test.js`, in `makeRepo` or `walk`:

- what the commands of `check` phases need to pass, like a `package.json` for `npm test`;
- the files that `close.check` looks for.

## Update the engine

```sh
node scripts/sync-engine.mjs
npm test
```

It copies what the last commit of agent-kit has, from `../agent-kit`, from the folder in the `AGENT_KIT` variable, or
from the one given with `--kit <folder>`. A test compares the copy with that commit; it is skipped where agent-kit isn't
found. If it isn't in `../agent-kit`, set `AGENT_KIT`: the test doesn't know what `--kit` said.
