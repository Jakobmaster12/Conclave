# Conclave

> **An agent-orchestrated framework for authorized, scope-bound penetration testing and bug bounty reconnaissance.**

Conclave coordinates a team of LLM agents throughout a penetration testing engagement. A lead agent develops the testing plan, a council of advisors reviews it before execution, and specialized worker agents execute established security tools across the different testing phases.

A shared knowledge pool maintains engagement state and findings, allowing agents to continuously refine their plans based on collected intelligence rather than losing context between phases.

The intelligence lies in the planning and orchestration, not in developing new attack code. Conclave integrates established security tools such as `nmap`, `httpx`, `nuclei`, `ffuf`, `whatweb`, and `sqlmap`. It also includes a strict, double-gated exploit registry.

**Conclave does not include custom exploits.**

---

## Security by Design

Safety is enforced through code-level controls rather than relying on LLM instructions alone.

- **Scope Enforcement:** Every action is validated against the engagement scope before execution. Checks include hosts, ports, tools, and permitted actions. CIDR ranges and wildcards are supported. Anything outside the explicitly defined scope is denied.
- **Human Approval:** Intrusive actions, including `nuclei` and `ffuf`, require documented human approval for each action. Every exploit requires individual approval per CVE.
- **Double-Gated Exploitation:** An exploit can only execute when all three conditions are met:
  1. The target and exploit are permitted by the engagement scope.
  2. The agent has explicitly proposed the exploit.
  3. A human has approved the proposal.
- **Phase Enforcement:** Testing phases can only start once their prerequisites are satisfied. Each tool is restricted to its designated phase.
- **Safe Process Execution:** All tools are executed through Node.js `execFile` with fixed argument arrays. Shell execution is never used.
- **Audit Logging:** Every decision is recorded in `out/audit.json`, including the target, tool, action, and reason.

## Authorization

Conclave is designed exclusively for systems you are explicitly authorized to test.

By default, the scope is restricted to `localhost`. For real-world engagements and bug bounty programs, every target must have documented authorization or be covered by a published program policy.

Each engagement must explicitly define:

- Authorized hosts and ports
- Permitted tools and actions
- Testing time window
- Rate limits
- Authorization documentation

**Conclave will not scan any target unless it is explicitly configured in `engagements/<name>.json`.**

This is intentional.

---

## Architecture

Conclave follows a closed-loop agent orchestration model:

```text
Lead Agent
    |
    v
Council Review
    |
    v
Consolidated Testing Plan
    |
    v
Knowledge Pool
    |
    v
Worker Executes Testing Phase
    |
    v
Scope-Guarded Tool Runner
    |
    v
Results Parsed and Stored
    |
    v
Knowledge Pool Updated
    |
    v
Re-planning
    |
    +----> Optional Exploit Proposal
    |             |
    |             v
    |       Human Approval
    |             |
    |             v
    |       Exploit Execution
    |
    v
Final Report
```

### Core Components

| Component | Responsibility |
|---|---|
| `orchestrator.js` | Main execution loop, phase management, and approval gates |
| `agents/lead.js` | Generates phase-specific task lists based on scope and methodology |
| `agents/council.js` | Critic, security expert, and prioritizer review and evaluate the proposed plan |
| `agents/worker.js` | Executes the next assigned task through the guarded tool runner |
| `agents/exploit-worker.js` | Proposes and executes exploits after the required approvals |
| `agents/parser.js` | Condenses raw tool output before adding it to the knowledge pool |
| `agents/report.js` | Generates the final penetration testing report |
| `lib/pool.js` | Shared knowledge pool (PostgreSQL in production, in-memory in development) |
| `lib/tree.js` | Renders the hierarchical penetration testing task tree |
| `guard/scope-guard.js` | Enforces engagement scope before every action |
| `tools/toolrunner.js` | Executes security tools safely using `execFile` |
| `tools/exploits/registry.js` | Whitelist of predefined exploits; no Metasploit integration |
| `scripts/approve.js` | CLI interface for approving gates and exploit proposals |
| `config/scope.json` | Default scope configuration (`localhost`) |
| `engagements/_template.json` | Template for configuring individual engagements |

### Knowledge Management

Engagement state is maintained in a hierarchical penetration testing task tree:

```text
Goal
 └── Host
      └── Service
           └── Task
```

This structure allows the lead agent to plan based on the current state of the engagement rather than relying on a flat list of tasks.

A dedicated parsing stage reduces verbose tool output before it enters the shared knowledge pool, keeping the information relevant and manageable across longer engagements.

### Deterministic Agent Action Space

The agent action space is deliberately constrained.

- The lead agent can only generate tasks for in-scope hosts, ports, and permitted tools.
- LLM agents determine testing priorities and execution order, but cannot independently introduce new targets.
- Non-intrusive phases can execute autonomously.
- Intrusive actions require explicit, per-action human approval.
- Exploit execution always requires the complete double-approval process.

---

## Quick Demo

Conclave includes a local demonstration that executes the complete orchestration loop against `localhost`.

The demo uses a mock LLM and requires neither an API key nor external network access.

```bash
npm install
npm run demo
```

View the generated report:

```bash
cat out/report.md
```

---

## Real Engagement Setup

### 1. Create an Engagement

Copy the provided template:

```bash
cp engagements/_template.json engagements/2026-12-kunde.json
```

### 2. Configure the Scope

Edit the engagement configuration and define:

- Authorized hosts and ports
- Permitted tools
- Rate limits
- Testing time window
- Authorization documentation

CIDR ranges and wildcard domains are supported, for example:

```text
10.0.0.0/24
*.kunde.de
```

### 3. Start the Engagement

```bash
CONCLAVE_ENGAGEMENT=2026-12-kunde node orchestrator.js
```

### 4. Approve Actions

When the orchestrator pauses for an approval gate or exploit proposal, review and approve it explicitly.

Example:

```bash
node scripts/approve.js gate_xxxxxxxx \
  --by "Max Mustermann" \
  --reason "Customer authorization confirmed"
```

### 5. Resume Execution

```bash
CONCLAVE_ENGAGEMENT=2026-12-kunde node orchestrator.js
```

For additional configuration details, tool installation instructions, and operational guidelines, see:

- `SETUP.md`
- `HANDOVER.md`

---

## Bug Bounty Usage

Conclave can also be used for authorized bug bounty reconnaissance and testing.

However, translating the program's rules into an engagement configuration is the responsibility of the operator.

Before running an engagement:

1. Include only hosts explicitly listed as in scope by the bug bounty program.
2. Configure `max_rate_per_sec` according to the program's rate limits.
3. Remove any tools or actions prohibited by the program.
4. Do not run automated scanning if the program explicitly forbids it.
5. Reference the program's policy URL in `authorization_doc`.

**Conclave enforces the scope you configure. It does not independently retrieve, interpret, or validate bug bounty policies.**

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

The following tools are recommended for real engagements:

| Tool | Purpose |
|---|---|
| `nmap` | Network and service discovery |
| `whatweb` | Web technology fingerprinting |
| `httpx` | HTTP probing and service identification |
| `nuclei` | Vulnerability scanning |
| `ffuf` | Web content discovery |
| `curl` | HTTP requests and response inspection |
| `sqlmap` | SQL injection verification (approval required) |
| PostgreSQL | Persistent knowledge pool for multi-engagement environments |

---

## License

Conclave is released under the [MIT License](LICENSE).

Copyright (c) 2026 Jakob Weilhartner.