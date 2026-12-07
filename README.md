# Conclave

> Agent-orchestrated framework for **authorized, scope-bound** penetration testing.

Conclave coordinates a team of LLM agents through a real pentest: a lead agent
plans, a council of advisors (critic, security expert, prioritizer) reviews the
plan before any action, and worker agents run standard tools along the pentest
phases. A shared knowledge pool keeps every agent on the same state, so the
engagement reasons from findings instead of losing context.

The intelligence is in the planning, not in new attack code. Conclave
orchestrates established tools (nmap, httpx, nuclei, ffuf, whatweb); it ships
no exploits of its own.

## Safety is built into the code, not the prompts

- **Scope guard.** Every action is checked against the engagement scope file
  (host, port, tool, action) before it runs. Anything not explicitly in scope
  is denied.
- **Human gate.** Intrusive actions (exploitation, writes, brute force) never
  run automatically. They require documented approval.
- **Phase enforcement.** A phase starts only once its prerequisites are done,
  and a tool runs only in the phase it belongs to.
- **No shell injection.** Tools run via fixed argument arrays, never a shell.
- **Audit log.** Every decision is recorded with target, tool, action and reason.

## Authorization

Conclave is for systems you are explicitly authorized to test. Out of the box
the scope is restricted to `localhost`. For any real engagement, each target
requires written authorization with a defined scope and time window, configured
per engagement. You are responsible for holding that authorization.

## How it works

Lead plan → council review → consolidated plan → knowledge pool → worker runs
a phase through the scope-guarded tool runner → results back into the pool →
report.

```
orchestrator.js        the loop that ties everything together
agents/lead.js         derives the per-phase task list from scope + methodology
agents/council.js      critic, security expert, prioritizer review the plan
agents/worker.js       runs the next task via the guarded tool runner
agents/parser.js       condenses raw tool output before it enters the pool
agents/report.js       builds the report from the knowledge pool
lib/pool.js            knowledge pool (Postgres in prod, in-memory for dev)
lib/tree.js            renders the pentesting task tree
guard/scope-guard.js   hard scope enforcement, checked before every action
tools/toolrunner.js    safe tool execution (execFile, no shell)
config/scope.json      authorized scope (localhost out of the box)
config/methodology.json pentest phases and ordering
```

State lives in a **pentesting task tree** (goal → host → service → task), so the
lead plans from structure instead of a flat list and does not lose context over
a long engagement. A dedicated parsing step condenses verbose tool output before
it reaches the pool.

The agent action space is deterministic: the lead can only generate tasks over
in-scope hosts, ports and tools. The LLM reasons about order and findings, it
never invents a target. Non-intrusive phases run autonomously; exploitation is a
gate and never runs without approval.

### Quick demo

Runs the full loop against `localhost` without an API key or network (mock LLM):

```bash
npm run demo
cat out/report.md
```

See [`SETUP.md`](./SETUP.md) for the real setup and the tool runner, and
[`HANDOVER.md`](./HANDOVER.md) for the operating rules.

## License

TODO: choose a license (MIT is common; or AGPL if you want changes shared back).
