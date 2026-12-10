# PentestAgent

> **An AI-powered penetration testing framework that plans, coordinates, and executes authorized security assessments.**

PentestAgent brings multiple AI agents together to support the penetration testing process. Instead of relying on a single agent to handle everything, each agent has a specific role.

A lead agent creates the testing plan, a council of advisors reviews it, and specialized worker agents carry out the actual testing using established security tools. All agents share a common knowledge pool, so findings from earlier steps can influence what happens next.

The goal is to make penetration testing more structured and efficient through intelligent planning and coordination. PentestAgent does not reinvent existing security tools or generate custom attack code. It builds on tools such as `nmap`, `httpx`, `nuclei`, `ffuf`, `whatweb`, and `sqlmap`, while keeping their execution under strict control.

**No custom exploits. No uncontrolled scanning. Every action stays within the defined scope.**

---

## Security by Design

PentestAgent is built around one principle: security controls should be enforced by the code itself, not just by instructions given to an AI model.

Every action must pass a scope check before execution. This includes the target host, port, tool, and requested action. CIDR ranges and wildcard domains are supported, but anything outside the configured scope is rejected.

Actions that could have a significant impact on a target require explicit human approval. This includes tools such as `nuclei` and `ffuf`. Exploit execution has an additional approval process: the target must be in scope, an agent must explicitly propose the exploit, and a human must approve that specific proposal.

Testing phases also follow a defined order. A phase cannot start until its prerequisites have been met, and tools can only be used in their designated phases.

To keep execution predictable, tools are launched through Node.js `execFile` using fixed argument arrays. Shell execution is never used. All relevant decisions and actions are recorded in `out/audit.json`, including the target, tool, action, and reason.

## Authorization and Scope

PentestAgent is designed exclusively for systems you have explicit permission to test.

By default, the scope is restricted to `localhost`. Before using the framework in a real engagement or bug bounty program, you must configure the authorized targets and document the permission to test them.

Each engagement defines its own hosts, ports, permitted tools, rate limits, testing window, and authorization documentation.

Targets can be defined using individual addresses, CIDR ranges, or wildcard domains.

**PentestAgent will not scan a target unless it is explicitly configured in `engagements/<name>.json`.**

This is a deliberate security restriction, not an optional feature.

---

## Architecture

PentestAgent uses a continuous planning and feedback loop. Agents plan the work, execute approved tasks, analyze the results, and update their shared knowledge before deciding what to do next.

The overall workflow looks like this:

```text
Lead Agent creates a testing plan
              |
              v
       Council reviews it
              |
              v
      Consolidated test plan
              |
              v
       Shared knowledge pool
              |
              v
      Worker executes a task
              |
              v
       Scope-guarded tool runner
              |
              v
       Results are analyzed
              |
              v
       Knowledge pool updated
              |
              v
          Re-planning
              |
              +----> Exploit proposal
              |             |
              |             v
              |       Human approval
              |             |
              |             v
              |       Exploit execution
              |
              v
          Final report
```

### Core Components

| Component | Responsibility |
|---|---|
| `orchestrator.js` | Controls the execution loop, testing phases, and approval gates |
| `agents/lead.js` | Creates testing tasks based on the scope and methodology |
| `agents/council.js` | Reviews plans through a critic, security expert, and prioritizer |
| `agents/worker.js` | Executes assigned tasks using the guarded tool runner |
| `agents/exploit-worker.js` | Proposes and executes exploits after the required approvals |
| `agents/parser.js` | Processes tool output before storing relevant findings |
| `agents/report.js` | Generates the final penetration testing report |
| `lib/pool.js` | Manages shared engagement knowledge (PostgreSQL in production, in-memory in development) |
| `lib/tree.js` | Renders the hierarchical testing task tree |
| `guard/scope-guard.js` | Checks every action against the configured engagement scope |
| `tools/toolrunner.js` | Runs security tools safely using `execFile` |
| `tools/exploits/registry.js` | Maintains the predefined exploit whitelist |
| `scripts/approve.js` | Provides the CLI interface for approving actions and exploit proposals |
| `config/scope.json` | Defines the default scope (`localhost`) |
| `engagements/_template.json` | Template for configuring new engagements |

### Shared Knowledge Pool

One of the main ideas behind PentestAgent is that agents should work with the same engagement context.

Findings are organized in a hierarchical task tree:

```text
Goal
 └── Host
      └── Service
           └── Task
```

This gives the lead agent a structured overview of what has already been tested, what has been discovered, and what still needs attention.

Raw tool output can be very verbose, so a dedicated parser extracts and condenses relevant information before it enters the knowledge pool. This keeps the shared context useful throughout longer engagements.

### Controlled Agent Actions

The agents are intentionally limited in what they can do. They can prioritize tasks, adjust testing strategies, and decide which permitted action should come next, but they cannot introduce new targets or bypass the configured scope.

Non-intrusive testing phases can run autonomously once their prerequisites are satisfied. More intrusive actions require explicit approval for each action. Exploit execution always follows the full approval process.

This keeps the framework flexible enough for AI-driven planning while maintaining predictable execution.

---

## Quick Demo

PentestAgent includes a local demo that runs the complete orchestration workflow against `localhost`.

It uses a mock LLM, so you can explore how the agents interact without an API key or external network access.

```bash
npm install
npm run demo
```

Once the demo finishes, you can inspect the generated report:

```bash
cat out/report.md
```

---

## Running a Real Engagement

### 1. Create an Engagement

Start by copying the provided template:

```bash
cp engagements/_template.json engagements/2026-12-kunde.json
```

### 2. Configure the Scope

Edit the new engagement file and define the targets and permissions for the assessment.

This includes authorized hosts and ports, permitted tools, rate limits, the testing time window, and the authorization document.

For example, the following target formats are supported:

```text
10.0.0.0/24
*.kunde.de
```

Only targets explicitly included in the configuration can be tested.

### 3. Start the Engagement

```bash
CONCLAVE_ENGAGEMENT=2026-12-kunde node orchestrator.js
```

### 4. Review and Approve Actions

Whenever an approval gate is reached, the orchestrator pauses and waits for a human decision.

For example:

```bash
node scripts/approve.js gate_xxxxxxxx \
  --by "Max Mustermann" \
  --reason "Customer authorization confirmed"
```

Exploit proposals require their own individual approval.

### 5. Resume Execution

After reviewing the pending actions, start the orchestrator again:

```bash
CONCLAVE_ENGAGEMENT=2026-12-kunde node orchestrator.js
```

For additional configuration details, tool installation instructions, and operational guidelines, see:

- `SETUP.md`
- `HANDOVER.md`

---

## Bug Bounty Usage

PentestAgent can also support authorized bug bounty reconnaissance and testing.

However, the operator is responsible for translating the bug bounty program's rules into the engagement configuration. The framework enforces the scope you provide, but it does not independently retrieve or interpret program policies.

Before starting a bug bounty engagement:

1. Include only targets explicitly listed as in scope.
2. Configure `max_rate_per_sec` according to the program's rate limits.
3. Disable tools or actions that are not permitted.
4. Do not run automated scans if the program prohibits them.
5. Reference the program's policy URL in `authorization_doc`.

**The framework enforces your configuration. It does not replace the operator's responsibility to verify authorization.**

---

## Requirements

### Mandatory

- Node.js >= 18
- `ipaddr.js`

Install dependencies:

```bash
npm install
```

### Optional Security Tools

The following tools can be integrated for real-world engagements:

| Tool | Purpose |
|---|---|
| `nmap` | Network and service discovery |
| `whatweb` | Web technology fingerprinting |
| `httpx` | HTTP probing and service identification |
| `nuclei` | Vulnerability scanning |
| `ffuf` | Web content discovery |
| `curl` | HTTP requests and response inspection |
| `sqlmap` | SQL injection verification (approval required) |
| PostgreSQL | Persistent knowledge storage for multi-engagement environments |

---

## License

PentestAgent is released under the [MIT License](LICENSE).

Copyright (c) 2026 Jakob Weilhartner.