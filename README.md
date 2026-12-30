# kittmux-agents

A workflow pack for kittmux: it takes a change from the proposal to the archive, following kittmux's
own `AGENTS.md`. Agents do the work, `npm test` and a second AI check it, and a person approves at each gate. It was
created from agent-kit's template, and runs on a copy of its engine.

## Who does what

![The flow in three stages: agree on the proposal, do each task, and approve and close. A person decides at steps 3 and 8](docs/img/flow.svg)

agent-kit's engine makes the flow be followed, and has no agents. This pack has three:

| Agent | What it does | What it doesn't do |
|---|---|---|
| `kittmux-planner` | Writes the proposal and its tasks with OpenSpec, and archives the change at the end | Write code or tests |
| `kittmux-tester` | Writes a task's test before its code, and shows that it fails for the right reason | Touch `src/` or `bin/`, or commit |
| `kittmux-dev` | Writes the code until `npm test` passes, and commits it with its test | Touch `test/` |

The tester and the dev are separate on purpose: whoever writes the code can't change the test to make it pass.

Who else takes part:

- **You** approve the proposal and the merge.
- **The orchestrator** is your Claude Code session, with the `kittmux-flow` skill. It hands out the work and asks you, but
  doesn't do an agent's work.
- **The engine** (`govern.mjs`) is a script, not an AI. It says what comes next, runs `npm test`, and refuses to go on
  when something is missing.
- **agy** audits the proposal and each task. It only reads, from a throwaway copy.
- **`architecture-reviewer`** is kittmux's own, and optional. It reviews how the code is organised, only if you say yes.

Agents don't talk to each other. Each one leaves a report in `.agents/kittmux/`, and the engine asks for it before going on.

The diagram is made from `docs/img/flow.json` with [svg-flow-studio](https://github.com/TomasAlvarez78/svg-flow-studio).

## The flow

| Phase | Who | If it goes wrong |
|---|---|---|
| Proposal | `kittmux-planner` | |
| Proposal audit | agy | back to the proposal |
| ◆ Approve the proposal | a person | back to the proposal |
| Each task: failing test | `kittmux-tester` | |
| Each task: code, and one commit with both | `kittmux-dev` | |
| Each task: `npm test` | the engine | back to the code |
| Each task: audit | agy | back to the code |
| ◆ Approve merging | a person | back to the tasks |
| Archive | `kittmux-planner` | |

There are two lanes. `change` runs all of it. `fix`, for what brings back something a spec already says, runs only one task
and the last gate. After two KO in a row that went back by themselves, the next one waits for a person.

The flow ends with the change archived on its branch. Merging and pushing are yours.

| Where | What |
|---|---|
| `.claude/skills/kittmux-flow/workflow.json` | The flow: its phases, gates, lanes and returns |
| `.claude/skills/kittmux-flow/SKILL.md` | What the orchestrator does with each phase |
| `.claude/skills/kittmux-flow/agy-audit.mjs` | Has agy audit a proposal or a task |
| `.claude/agents/` | The agents, one file each |
| `.claude/skills/kittmux-flow/engine/`, `lib/` | The copy of the engine. Don't edit it |
| `.claude/skills/kittmux-flow/agent-kit-LICENSE.txt` | agent-kit's license. Keep it |
| `scripts/sync-engine.mjs` | Updates that copy |
| `test/` | The pack's tests |

## Install it in kittmux

You need Node 24, git, `tar`, [OpenSpec](https://github.com/Fission-AI/OpenSpec) and Antigravity's CLI (`agy`), signed in.

1. Copy what is inside the pack's `.claude/agents/` and `.claude/skills/` next to what kittmux has there. It doesn't have to
   be committed: the commands run from the main folder, on the change's worktree.
2. Add `.agents/kittmux/`, where records and evidence go, to `.git/info/exclude`: it covers the worktrees too. A line in
   `.gitignore` does the same only once it is committed on `main`, because each change starts from there.

Then open Claude Code in kittmux and ask for a change or a fix with the `kittmux-flow` skill. **It spends credits**, of
Claude and of agy. To see where a change is:

```sh
node .claude/skills/kittmux-flow/board.mjs --project ../kittmux-<change> --terminal --once
```

## What agy gets

A throwaway copy made with `git archive`, always in plan mode and sandboxed: `AGENTS.md`, the OpenSpec config and specs, the
`extend-kittmux` skill, the change's folder, the user's request, the commit and the files it changes, and the output of the
tests. The list is kept in its evidence, with the answer. If agy gives no clear verdict, isn't there or fails, the change
stops and a person decides.

## Change the flow

Edit `workflow.json`, give each agent it names a file in `.claude/agents/`, and run `npm test`. All fields are in agent-kit's
`openspec/specs/workflow-format/spec.md`. Three things to know:

- `evidenceScopes` says which files each agent's evidence depends on. When one of them changes, that evidence is out of date
  and the next gate refuses it. That is why the dev never changes `test/`.
- `freeze.allowed` lets the archive move the change after the last gate. Any other file that changes then shows in
  `govern.mjs audit`.
- No field turns off the fixed rules: only a person approves a gate, no push, `--force` or `reset --hard`, no commits on
  protected branches, and evidence is never deleted.

## Tests

```sh
npm test
```

They take made-up changes through both lanes, with rejections, a real worktree and the commands of `SKILL.md` as they are
written. No AI tool runs: agy is a stand-in.

## Update the engine

```sh
node scripts/sync-engine.mjs
npm test
```

It copies what the last commit of agent-kit has, from `../agent-kit`, from the folder in the `AGENT_KIT` variable, or
from the one given with `--kit <folder>`. A test compares the copy with that commit; it is skipped where agent-kit isn't
found. If it isn't in `../agent-kit`, set `AGENT_KIT`: the test doesn't know what `--kit` said.

## License

Copyright 2026 Tomas Alvarez. kittmux-agents is under the [Apache License 2.0](LICENSE): anyone can use, change and share
it, also in commercial work, keeping the license and the notices, and marking the files they changed.

It was started from [agent-kit](https://github.com/TomasAlvarez78/agent-kit)'s template, whose files were changed here, and
has a copy of its engine. agent-kit is under the same license, and `agent-kit-LICENSE.txt` goes with that copy wherever
the pack is installed.
