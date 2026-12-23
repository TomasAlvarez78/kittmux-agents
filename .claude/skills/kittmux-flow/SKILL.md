---
name: kittmux-flow
description: Takes a change through the kittmux flow, from draft to close - runs each phase with its agent, checks the evidence and presents each gate to a person. Use to start, continue or review a change that follows this flow.
---

# The kittmux flow

You are the orchestrator. The engine (`govern.mjs`) decides what comes next; you do what it says, hand the work to
agents and ask a person at the gates. You don't do an agent's work yourself, and you don't skip or reorder phases.

## Fixed rules

- Only a person approves a gate, by name. An agent never does, and neither do you.
- No push, `--force` or `reset --hard`.
- No commits on protected branches.
- Evidence is never deleted. A new run adds evidence next to the old one.

Give these rules to every agent you start.

## Commands

Run them from the root of the repository. They are in this skill's folder; if it isn't `.claude/skills/kittmux-flow/`,
use its real path. `next` gives commands in short, like `govern.mjs complete draft`: run them with that path, and with
`--change <name>`, which is needed when more than one change is open. Pass `--json` to `govern.mjs` always: the answers
named below are its fields.

```sh
node .claude/skills/kittmux-flow/govern.mjs start --change <name> --lane <lane>
node .claude/skills/kittmux-flow/govern.mjs next --change <name> --json
node .claude/skills/kittmux-flow/govern.mjs status --change <name> --json
node .claude/skills/kittmux-flow/board.mjs --terminal --once
```

If the flow uses tickets (`ticket` in `workflow.json`), pass `--ticket <ABC-12>` instead of `--change <name>` to
`govern.mjs`. `evidence.mjs` always takes `--change` with the `changeId` that `start` and `next` give.

## Start

1. Agree with the user on the change's name (kebab-case) and its lane. The lanes are in `workflow.json`; a flow
   without lanes has one, `default`.
2. Work on a branch for the change, never on a protected one.
3. Run `start`, and tell the user about any `warnings`. If the change already exists, continue it with `next`.

## Loop

Run `next --json`, do what it says, and run it again, until the change is closed. Never guess the next phase.

First look at `askPerson`. If it is true, stop: show its `message` and what failed, and wait for the user to say
whether to try again. Then go by what `next` answers:

| Answer | What to do |
|---|---|
| `type` is `agent` (`agente`) | [Agent phase](#agent-phase) |
| `type` is `check` (`chequeo`) | Run `complete <phase>`. The engine runs the `commands` and writes the evidence |
| `type` is `human-gate` (`gate-humano`) | [Gate](#gate) |
| No `type`, and an `agent` with `then` | The flow is done and the change is [closing](#close) |
| No `type`, and `action` is `govern.mjs close` | Run `close`: this lane has no closing agent |
| `status` is `closed` | Tell the user the change is closed. Stop |

### Agent phase

1. If `preCheck` isn't null, run that command first, with the real path of `evidence.mjs`. If it reports invalid or
   stale evidence, other than what this phase will leave, stop and tell the user which: `complete` would refuse it.
2. Start the subagent named in `agent`. If `steps` isn't null, start those agents instead, in that order, one at a
   time, each after the one before has ended.
3. Give it: the phase and its `name`, `mode` if there is one, all of `inputs`, the `task` if there is one (it works on
   that task only), the evidence it has to leave (`requiredEvidence`), and the fixed rules. After a rejection or a
   refused `complete`, also give it the reason.
4. When it ends, run the command in `then`. If it is refused, `missing` says why. If that answer also has `returnedTo`,
   the flow already went back by itself: go on with `next`. Otherwise run `next`, for its `askPerson`, and:
   - if evidence is missing or stale, give the reason to the agent that leaves it, to check its work and leave it again;
   - if an agent reported `fail` or `blocked`, show the user its findings and ask what to do. A person can also send the
     change back: `reject <phase> --by <name> --reason "<reason>" --to <earlier phase>`.

   Don't write or edit an agent's evidence yourself.

When `agent` is `agy`, it isn't a subagent but another CLI that only reads. Run it on a throwaway copy made with
`git archive`, with `--mode plan --sandbox`, and record its answer, unchanged in meaning, with `evidence.mjs write`
(and `--task <id>` if there is a `task`).

### Gate

1. Show the user the `summary`, what changed, and every entry of `testExceptions` with its reason. Say what is missing
   or failed; don't soften it.
2. Ask for a decision, and ask for each of the `signoffs`, if any. Wait for an explicit answer in this conversation.
   Silence, an earlier approval or an agent's opinion is not an approval.
3. Record it with the name of the person who decided. Ask for the name if you don't know it:
   - `approve <phase> --by <name>`, with `--<signoff> <value>` for each sign-off
   - `reject <phase> --by <name> --reason "<reason>"`

### Close

If there is an `agent`, start it with its `mode` and `inputs`, and have it leave the evidence in `evidence`. Then run
`close`. If it is refused, show the user what is missing.
