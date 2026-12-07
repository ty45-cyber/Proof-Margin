# PolicyProof — 2:30 demo video script

**Live app:** https://policyproof-gamma.vercel.app/  
Record at 1080p, browser zoom 110–125%, no bookmarks bar. Keep the cursor visible.

The public build opens in **reviewer mode** with the Cerebr reference guard loaded: verification `7/7`, execution `2/3` (caps `1.00 / 5.00 USDT`, balance `2.00 USDT`, only the operator key absent). Do not fake a spend — reviewer mode is the product.

Judging criteria to hit out loud: **problem, core demo, target users + business model, TapeOut usage**.

## Before recording (2 minutes)

1. Open https://policyproof-gamma.vercel.app/ and wait for `Verification 7/7`.
2. Confirm the reference wallet `0xC64F…3c36` is selected and token is **USDT (Legacy X Layer)**.
3. Keep a terminal ready with `cd apps/web; npm run verify` already run once (6/6 pass).
4. Have the allowlisted recipient copied: `0xc742AdA2872a042dD36D2E706907b4036968960C`.
5. Close other tabs and any wallet popup. No keys or seed phrases on screen.

---

## 0:00–0:20 · Problem

**Screen:** top of the app, pre-flight panel.

**Say:**
> "Autonomous agents now move real ERC-20 funds on X Layer. The guard can block a bad payment, but operators still can't answer three questions: is the policy circuit wired correctly, why did this exact transfer pass or fail, and can I prove it after the fact? PolicyProof is the assurance console for that gap."

## 0:20–0:45 · TapeOut usage + pre-flight

**Screen:** point at **Pre-flight Readiness**.

**Say:**
> "The guard is Cerebr circuit #39 on the TapeOut processor at 0xB04E…93FF, enforced through the existing GuardFactory on X Layer 196. PolicyProof doesn't reimplement it — it proves it. Verification is seven read-only checks: chain 196, circuit metadata, factory-to-processor linkage, the loaded guard, its policy, and token decimals. Execution is separate: live caps and a funded guard are already green; only the operator key is absent, which is exactly reviewer mode."

**Action:** Scroll to the truth table or switch to Scenarios after this beat; show `8/8 vectors`.

## 0:45–1:05 · Preview before money moves

**Screen:** Execution Inspector. Paste the allowlisted recipient, amount `0.50`.

**Say:**
> "Before a spend, PolicyProof packs the three policy bits — recipient allowlisted, per-tx cap, 25-bucket daily cap — calls the wallet's previewInputs and independently evaluates circuit 39. This is the exact input byte, the exact verdict, and the live caps, spend and balance."

**Action:** Show `0x07 → 0x01 → ALLOW`. Then change recipient to `0x000000000000000000000000000000000000dEaD`.

**Say:**
> "Change only the recipient and the first bit drops: `0x06 → 0x00 → REJECT`, before any money moves."

## 1:05–1:35 · Authoritative evidence

**Screen:** Transaction Evidence Verifier → **Allowed spend**, then **Blocked spend**.

**Say:**
> "Previews are not proof. A blocked spend is a mined transaction that returns false and emits Blocked — it does not revert. PolicyProof reads the receipt itself. Here is the allowed transfer: input 0x07, verdict 0x01, Spent. Here is the blocked transfer: input 0x06, verdict 0x00, Blocked. It works on any GuardedWallet, so a reviewer can audit an agent without owning its keys."

## 1:35–2:05 · Guided A–D suite + truth table

**Screen:** Scenarios tab. Point at Tests A–D and the 8/8 table.

**Say:**
> "The core workflow is a repeatable policy regression suite. Test A proves an authorized payment is Spent. Test B proves an unapproved recipient is Blocked. Test C proves an over-cap transaction is Blocked. Test D is adaptive: it reads the remaining daily allowance, consumes it, then proves the next 0.01 is Blocked. Preview and actual event are recorded side by side and export as JSON. The same screen re-evaluates all eight input vectors on-chain — only 0x07 allows."

**Action:** Click **Preview On-Chain** on Test B (`0x06 → 0x00`), then Test C (`0x05 → 0x00`). Do **not** click Run Full Policy Suite — it needs the operator key.

## 2:05–2:20 · Users and business model

**Screen:** SUBMISSION.md "Target users, reach and business model".

**Say:**
> "Users are teams shipping payment, treasury and payroll agents — the people who fund a guard. The free console and pre-flight script drive adoption. The paid product is hosted regression runs, evidence retention and a launch-review report: recurring because every cap change and agent release re-opens the same risk."

## 2:20–2:30 · Close

**Screen:** Export Evidence JSON, then the live URL.

**Say:**
> "PolicyProof: verify the guard, preview the decision, test the policy, and prove it from X Layer receipts. It's live at policyproof-gamma.vercel.app."

---

## Recording checklist

- [ ] 1080p, zoom 110–125%, no bookmarks bar
- [ ] `Verification 7/7` visible
- [ ] `npm run verify` terminal shows 6/6 pass for 3–5 seconds
- [ ] Allowlisted preview `0x07 → 0x01`
- [ ] Blocked preview `0x06 → 0x00`
- [ ] Test B `0x06`, Test C `0x05`
- [ ] Blocked and allowed receipts both decoded
- [ ] JSON export downloaded on camera
- [ ] Say "TapeOut circuit #39", "X Layer 196", "GuardFactory", "target users", "business model"
- [ ] Live URL spoken or on screen
- [ ] Under 3:00
