# PolicyProof — submission notes

## One line

A developer assurance console for autonomous ERC-20 spending agents: verify the policy circuit, preview every decision, execute a guided A–D test suite, and prove the result from on-chain events on X Layer.

## Submission fields

| Field | Content |
| --- | --- |
| Product | **PolicyProof** |
| Target users | Developers and operators of autonomous ERC-20 treasury, payroll and payment agents |
| Network | **X Layer Mainnet (Chain ID 196)** |
| TapeOut processor | `0xB04EB79D1A5EECaabAAfF7B77d7c27578EE693FF` |
| Policy circuit | **Cerebr #39** — 3-input AND, 1 output, 0 state |
| Enforcement integration | Existing **GuardFactory** `0xA9C1bE1C0bE9D75688B2E33A728f4ce92C3938Fd`, deploying `GuardedWallet` instances |
| New product work | Split pre-flight readiness (verification vs. execution), truth-table explorer, execution inspector, preview-vs-authoritative evidence, dynamic A–D suite, receipt verifier, JSON export |
| Access link | **https://policyproof-gamma.vercel.app/** — public, no wallet needed for reviewer mode |
| Demo video | **`[video URL]`** — 2–3 min, script in `DEMO_SCRIPT.md` |
| Source | available on request (deployed build loaded from `apps/web`) |
| Revenue model | Free local/self-hosted console; paid team plan for hosted regression runs, evidence retention and audit exports; paid one-off policy certification for agent launches |
| Third-party dependency | Circuit #39, the TapeOut processor and the guard contracts are **NetLayer Labs · Cerebr**, not PolicyProof |

## Target users, reach and business model

**Primary users.** Small teams deploying autonomous payment/treasury agents that move ERC-20 tokens: agent builders, DeFi treasury operators, payroll and procurement automation teams.

**How we reach them.** X Layer/OKX and TapeOut developer channels, the Cerebr/NetLayer community, hackathon and demo-day exposure, direct outreach to teams already deploying `GuardedWallet`, and open-source distribution of the console and pre-flight script.

**Why they pay.** An agent that moves money needs evidence, not just logs. PolicyProof turns "the guard should block that" into a repeatable pre-flight + regression report and a receipt bundle that a treasury reviewer, auditor or counterparty can verify without holding the wallet keys. The paid value is time saved on policy QA, reduced risk of a misconfigured cap, and portable evidence for launch reviews.

**Revenue model.**
- **Free / open source:** local console and CLI pre-flight.
- **Team plan (recurring):** hosted scenario runs, saved suites per guard, scheduled re-checks after cap changes, evidence retention and export.
- **Launch review (one-off):** a signed policy-verification report for a team about to fund an agent.

**Why users keep using it.** Every new guard, cap change or agent release creates a new regression surface. The suite and evidence export become part of the release checklist, which is naturally recurring.

## Submission readiness

| Item | Status |
| --- | --- |
| TapeOut circuit + X Layer usage | ✅ processor, circuit #39, `GuardFactory` |
| Product description, users, revenue | ✅ this file |
| Public access link | ✅ https://policyproof-gamma.vercel.app/ (checked live, console clean) |
| 2–3 min demo video | ❌ record using `DEMO_SCRIPT.md` |
| Own live A–D transaction evidence | ⚠️ runner is live; this recording uses reviewer mode + the Cerebr reference receipts |
| Google Form submitted | ❌ submit before `2026-12-07 23:59 UTC` |

## What was reused vs. what is new

### Reused (not claimed as new)
- TapeOut processor and `eval()` at `0xB04E…93FF`
- Policy circuit **#39** and its tape-out
- `GuardFactory` and `GuardedWallet` enforcement contracts
- The deployed guard semantics: allowlist + per-tx cap + 25-hourly-bucket daily cap, fail-closed

### New during the event
- `apps/web` React/viem console
- On-chain pre-flight script (`npm run verify`) covering chain, metadata, all 8 truth-table vectors, factory linkage and token decimals
- **Execution Inspector**: `previewInputs()` + independent `eval(39)` preview next to authoritative `Spent` / `Blocked` events
- **Pre-flight Go/No-Go** readiness panel
- **Guided A–D suite** that dynamically consumes the remaining daily allowance, records preview and actual side by side, and reports pass/fail per step
- **Transaction Evidence Verifier** that decodes any `GuardedWallet` receipt, including third-party evidence
- JSON evidence export
- Setup flow for `create`, `setAllowed`, `setCaps`, funding and spend, with owner/operator role checks and dynamic token decimals

## Why it is distinct from the existing Cerebr guard UI

The existing Cerebr app already creates and uses a guarded wallet. PolicyProof does not recreate that interface. It answers the developer question *“is the policy itself doing what I think it is doing?”*:

1. It proves the circuit exhaustively (8/8 vectors) before any funds move.
2. It shows the exact packed input byte and circuit verdict for each proposed transfer.
3. It pairs that preview with the authoritative event from the same transaction.
4. It runs an adaptive test suite that still produces a meaningful daily-limit test after earlier spends.
5. It verifies receipts from any guard, so a reviewer can audit evidence without owning the wallet.
6. It exports a reproducible evidence bundle.

## Live pre-flight evidence (verified 2026-12-07)

| Check | Result |
| --- | --- |
| Chain ID | `196` |
| `circuitInfo(39)` | `3` inputs, `1` output, `0` state, `4` elements |
| Truth table | only `0x07 → 0x01`; all other 7 vectors `→ 0x00` |
| `GuardFactory.circuits()` | `0xB04EB79D1A5EECaabAAfF7B77d7c27578EE693FF` (match) |
| USD₮0 `0x779D…3736` | symbol `USD₮0`, 6 decimals |
| Legacy USDT `0x1E4a…D41d` | symbol `USDT`, 6 decimals |

Reproduce:

```bash
cd apps/web
npm run verify
```

Reference guard evidence used by the receipt verifier (public, Cerebr-owned):

- allowed spend: `0xc756ea686f15e1c7fccd19c05d4a7aa55405b9aa0404322dabbd61b0f03c8bf5`
- blocked spend: `0xeda469ea906d8d1d82bba0f6891abf157f4d6b9d7402334b01c397e4b34687a4`

## Demo script (about 3 minutes)

The public link opens in **reviewer mode** with the Cerebr reference guard loaded: verification `7/7`, execution `2/3` (only the operator key is absent). That is the recorded path.

1. **Problem + pre-flight** — open https://policyproof-gamma.vercel.app/. Show `Verification 7/7`, the circuit metadata, factory→processor match and the 8/8 truth table.
2. **TapeOut usage** — point at processor `0xB04E…93FF`, circuit **#39**, `GuardFactory` `0xA9C1…38Fd`, chain 196. Run `npm run verify` for the 6/6 terminal gate.
3. **Preview** — allowlisted recipient `0xc742AdA2872a042dD36D2E706907b4036968960C`, `0.50` → `0x07 → 0x01`. Change to `0x…dEaD` → `0x06 → 0x00`.
4. **Authoritative evidence** — Transaction Evidence Verifier → **Allowed spend** (`0xc756ea…`, `0x07 → 0x01`, `Spent`) and **Blocked spend** (`0xeda469…`, `0x06 → 0x00`, `Blocked`).
5. **Suite** — Scenarios tab: Test A preview `0x07`, B `0x06`, C `0x05`, then the adaptive Test D row. Be explicit that the funded A–D run needs the operator key; the console is read-only by design for reviewers.
6. **Users + business model** — reading/engineering teams funding payment and treasury agents; free console, paid hosted regression runs, evidence retention and launch-review reports.
7. **Export + close** — Export Evidence JSON and state the access link.

If a funded owner/operator key becomes available before recording, run the suite live and use the hashes in the table below; otherwise do not fake a spend.

## Live evidence to capture during the demo

The public reference receipts are already live. Fill the top rows only if you run your own funded guard:

| Item | Link |
| --- | --- |
| GuardedWallet address | `[wallet]` |
| Factory `create` transaction | `[tx-create]` |
| Test A · allowed `Spent` | `[tx-A]` |
| Test B · blocked recipient | `[tx-B]` |
| Test C · blocked per-tx | `[tx-C]` |
| Test D · blocked daily | `[tx-D]` |
| Exported evidence JSON | attach to submission |

Circuit / factory links are already live:

- Processor: `https://www.okx.com/web3/explorer/xlayer/address/0xB04EB79D1A5EECaabAAfF7B77d7c27578EE693FF`
- GuardFactory: `https://www.okx.com/web3/explorer/xlayer/address/0xA9C1bE1C0bE9D75688B2E33A728f4ce92C3938Fd`
- Circuit #39 tape-out: `https://www.okx.com/web3/explorer/xlayer/tx/0x9dd0e4f8ede3919627a67b3ba50810252c8b754cb5b2515deb8d425ca313fd7f`

## Honesty and limitations

- PolicyProof did **not** create circuit #39, the processor, `GuardFactory` or `GuardedWallet`.
- The product scope is controlled ERC-20 transfers; it does not support DEX swaps or arbitrary contract calls.
- The guard contracts are third-party and have not been independently audited by PolicyProof. Use test-sized funds.
- Blocked spends are mined transactions emitting `Blocked`; the UI never treats transaction success alone as payment approval.
- The rolling daily window is 25 hourly buckets (spend counts for ~24–25 hours), not an exact 24-hour timer.
- USD₮0 and legacy USDT are different contracts with 6 decimals each. Token addresses, not symbols, are authoritative.
