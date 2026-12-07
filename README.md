# PolicyProof

**Developer testing, simulation and verification console for autonomous ERC-20 spending agents on X Layer.**

PolicyProof is built on top of the already-deployed **Cerebr** guard infrastructure by **NetLayer Labs**. It does not create a new circuit or a new guard protocol. It makes the existing policy enforceable, inspectable and testable:

- exhaustive on-chain truth-table verification of **Circuit #39**
- live preview of the three policy bits before a spend
- authoritative **`Spent` / `Blocked`** evidence parsed from transaction receipts
- a guided **Tests A–D** suite that adapts to the remaining daily allowance
- a receipt verifier for any `GuardedWallet` transaction
- a JSON evidence export for reviews and submissions

**Live app:** <https://policyproof-gamma.vercel.app/> · Network: **X Layer Mainnet (196)**. Runs read-only with no wallet; execution needs the operator key.

---

## Reused infrastructure (third-party, not ours)

| Component | Address / value |
| --- | --- |
| TapeOut processor | `0xB04EB79D1A5EECaabAAfF7B77d7c27578EE693FF` |
| Policy circuit | **#39** — 3-input AND (`A ∧ B ∧ C`) |
| GuardFactory | `0xA9C1bE1C0bE9D75688B2E33A728f4ce92C3938Fd` |
| Circuit tape-out | [`0x9dd0e4…313fd7f`](https://www.okx.com/web3/explorer/xlayer/tx/0x9dd0e4f8ede3919627a67b3ba50810252c8b754cb5b2515deb8d425ca313fd7f) |
| Source / docs | [NetLayer Labs · Cerebr](https://github.com/NetLayerLabs/Cerebr) |

The circuit's three inputs are derived by `GuardedWallet` itself:

| Bit | Meaning | Required |
| --- | --- | --- |
| `bit 0` | recipient is allowlisted | yes |
| `bit 1` | `amount <= perTxCap` | yes |
| `bit 2` | `spent24h + amount <= dailyCap` | yes |

All three must pass. `GuardedWallet.spend()` fails closed: a policy failure emits `Blocked` and returns `false` without reverting. The daily window is **25 hourly buckets**, so a spend is counted for roughly 24–25 hours.

---

## Live pre-flight result (2026-12-07)

The reproducible gate is `npm run verify`. Current result against X Layer:

```text
PASS  Network is X Layer (196) — chainId=196
PASS  Circuit #39 is a 3-input, 1-output, 0-state combinational circuit — nIn=3 nOut=1 nState=0 elements=4
PASS  Truth table is exactly A ∧ B ∧ C (only 0x07 allows)
      0x00:0 0x01:0 0x02:0 0x03:0 0x04:0 0x05:0 0x06:0 0x07:1
PASS  GuardFactory is wired to the selected processor — 0xB04EB7…E693FF
PASS  Token USD₮0 metadata — USD₮0 · 6 decimals
PASS  Token USDT (legacy) metadata — USDT · 6 decimals
```

This confirms the circuit metadata, the AND truth table and the factory linkage **before** any wallet is created. The two token contracts on X Layer both use 6 decimals but are different assets; confirm the address, not the symbol.

A public reference pair of Cerebr guard transactions is wired into the **Transaction Evidence Verifier**:

- allowed: `0xc756ea…8bf5`
- blocked: `0xeda469…87a4`

Both are live on-chain examples, not PolicyProof transactions.

---

## What PolicyProof adds

### 1. Execution Inspector
Select any `GuardedWallet` and token. The console reads `owner`, `operator`, `policyCircuit`, `caps`, `spent24h`, `windowResetsAt` and the wallet balance, then previews a transfer with `previewInputs()` and an independent `eval(39, inputs)` call. It clearly separates the preview from the authoritative `spend()` event and warns when the wallet balance would make an approved transfer revert.

### 2. Pre-flight Readiness — verification vs. execution
The panel is split so a reviewer can audit without keys:

- **Verification (7, read-only):** network, circuit metadata, factory→processor linkage, 8/8 truth table, guard loaded, guard policy is #39, token decimals.
- **Execution (3, operator):** valid caps, funded guard, operator key connected.

`Verification 7/7` is the Go/No-Go gate for reviewing or accepting a guard. `Execution 2/3` with only the operator missing is **reviewer mode** — the full inspector, previews, suite previews, verifier and export still work. Connect the operator key to execute spends.

### 3. Guided policy suite (Tests A–D)
A single run executes the real scenarios from the operator wallet:

| Test | Expected | What it proves |
| --- | --- | --- |
| A · authorized payment | `Spent` | all three bits pass |
| B · unauthorized recipient | `Blocked` | bit 0 independently blocks |
| C · over per-tx cap | `Blocked` | bit 1 independently blocks |
| D · daily limit exhausted | `Blocked` | bit 2 blocks after the remaining allowance is consumed |

Test D is dynamic: the runner reads the current `spent24h`, consumes the **remaining** daily allowance in per-tx-sized steps, then probes again. It therefore produces the expected `Blocked` result even if earlier demo spends already counted against the cap. Each step records the preview (`inputs` + verdict) next to the actual event, so a preview/actual mismatch is visible.

### 4. Transaction Evidence Verifier
Paste any transaction hash. The console decodes every `Spent` / `Blocked` event emitted by any `GuardedWallet`, including wallets not selected in the console. This is useful for reviewing an agent's history and for checking third-party evidence.

### 5. Evidence export
One click exports the circuit metadata, 8/8 truth table, suite results, recent events and the inspected transaction as JSON.

---

## Quick start

```bash
cd apps/web
npm install
npm run verify     # read-only on-chain pre-flight, no wallet or gas
npm run dev        # open the Vite URL
```

Optional: copy `.env.example` to `.env` and set `VITE_GUARDED_WALLET_ADDRESS` to preselect an existing guard.

### Live demo path

**Reviewer mode (no wallet, what the public link demonstrates):**

1. **Pre-flight** — the reference guard loads at `0xC64F…3c36`; verification is `7/7`, the 8/8 truth table passes, and `npm run verify` reproduces it.
2. **Preview** — enter the allowlisted recipient `0xc742AdA2872a042dD36D2E706907b4036968960C` at `0.50`: packed input `0x07`, verdict `0x01`. Change it to `0x…dEaD`: `0x06 → 0x00`.
3. **Suite previews** — Tests B and C preview `0x06 → 0x00` and `0x05 → 0x00` on-chain.
4. **Evidence** — decode the reference `Spent` (`0xc756ea…`) and `Blocked` (`0xeda469…`) receipts, then export JSON.

**Operator mode (requires the operator key and a funded guard):**

1. **Create & Configure Wallet** — connect the **owner** wallet, enter a separate **operator** address, set `1.00` per-tx / `2.00` daily and deploy through `GuardFactory.create()`.
2. **Allowlist & fund** — `setAllowed(recipient, true)` as owner, then transfer a small test amount of the chosen ERC-20 directly to the new GuardedWallet.
3. **Run the suite** — connect the **operator** wallet and run Tests A–D. Approve each transaction. Blocked steps are mined transactions that emit `Blocked`, not reverts.
4. **Verify evidence** — inspect each receipt in the Transaction Evidence Verifier and export the JSON.

> The wallet-specific steps require funded owner and operator keys. They are performed from the UI; no private key is ever entered into or stored by PolicyProof.

---

## Architecture

```text
apps/web/
  src/App.tsx        console UI: inspector, suite, truth table, setup, verifier
  src/policySdk.ts   viem reads/writes, ABI, event decoding, truth-table eval
  scripts/preflight.mjs
  .env.example
```

- **Reads:** `circuitInfo`, `netlist`, `eval`, `GuardFactory.circuits`, `GuardedWallet.*`, ERC-20 metadata
- **Writes:** `GuardFactory.create`, `setAllowed`, `setCaps`, ERC-20 `transfer`, `spend` (operator only)
- **Evidence:** `Spent` / `Blocked` decoded from receipts; a mined transaction is never treated as approval on status alone

---

## Security & limitations

- **Scope:** controlled ERC-20 transfers through the existing `GuardedWallet`. No DEX swaps, arbitrary calls or selector policies.
- **Blocked semantics:** `Blocked` is a successful EVM transaction with `approved = false`; inspect the event.
- **Rolling window:** 25 hourly buckets, not an exact-to-the-second 24-hour expiry.
- **Third-party contracts:** Circuit #39 and the guard contracts belong to NetLayer Labs and have not been independently audited by PolicyProof. Use test-sized funds.
- **Tokens:** USD₮0 and legacy USDT are different contracts with the same 6 decimals; select by address.
- **Not claimed as ours:** Circuit #39, the processor, `GuardFactory` and `GuardedWallet`.

## Submission

See [`SUBMISSION.md`](./SUBMISSION.md) for the hackathon fields, new-work statement, demo script and evidence checklist.
