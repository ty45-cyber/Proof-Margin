import asyncio
import json
import os
import edge_tts

VOICE = "en-US-AndrewNeural"
RATE = "+3%"

SEGMENTS = [
    (
        "s1",
        "Autonomous agents now move real money on X Layer. A guard can block a bad payment, but teams still can't answer: is the policy wired correctly, why did this transfer pass or fail, and can I prove it later? PolicyProof is the assurance layer for that gap.",
    ),
    (
        "s2",
        "PolicyProof is a developer verification console built on Cerebr circuit thirty-nine, the TapeOut processor, and the existing GuardFactory on X Layer. Seven read-only checks cover network, circuit metadata, factory linkage, guard policy, token decimals, and an exhaustive eight-vector truth table. Verification is seven of seven; only input zero-x-zero-seven allows. Execution is separate: caps and funding are live, and the operator key is deliberately absent, which is reviewer mode.",
    ),
    (
        "s3",
        "In the Execution Inspector, PolicyProof reads caps, spent, and balance, then packs the three policy bits, calls previewInputs, and independently evaluates circuit thirty-nine. An allowlisted recipient at half a USDT gives input zero-x-zero-seven, verdict one: allow. Change only the recipient to the burn address, and bit zero drops: zero-x-zero-six, verdict zero, reject. Before any money moves.",
    ),
    (
        "s4",
        "Previews are not proof. A blocked spend is still a mined transaction: it returns false and emits Blocked, without reverting. The Transaction Evidence Verifier decodes the receipt itself. Here is the allowed transfer: zero-x-zero-seven, verdict one, Spent. And the blocked transfer: zero-x-zero-six, verdict zero, Blocked. It works on any GuardedWallet, so a reviewer can audit an agent without owning its keys.",
    ),
    (
        "s5",
        "The core workflow is regression testing. The guided suite covers authorized spend, unapproved recipient, over-cap, and an adaptive daily-limit test that consumes the remaining allowance before probing again. Each step records preview and authoritative event side by side, then exports JSON. This run stays read-only: executing A through D needs a funded guard and the operator key. Setup is where an owner deploys a guard, allowlists recipients, sets caps, and appoints the agent.",
    ),
    (
        "s6",
        "The limitations are honest: circuit thirty-nine, the processor, and the guard contracts are NetLayer's, not ours. The contracts are unaudited. Scope is controlled ERC-20 transfers, not arbitrary calls. And the daily window is twenty-five hourly buckets, not an exact twenty-four hours. The upside is a repeatable release gate: verify, preview, test, and prove from receipts. Teams pay for hosted regression runs, evidence retention, and launch-review reports. PolicyProof, live at policyproof-gamma dot vercel dot app.",
    ),
]


async def main():
    root = os.path.dirname(os.path.abspath(__file__))
    audio_dir = os.path.join(root, "audio")
    os.makedirs(audio_dir, exist_ok=True)
    manifest = []
    for name, text in SEGMENTS:
        out = os.path.join(audio_dir, f"{name}.mp3")
        srt = os.path.join(audio_dir, f"{name}.srt")
        words = []
        for attempt in range(4):
            try:
                comm = edge_tts.Communicate(text, VOICE, rate=RATE, boundary="WordBoundary")
                words = []
                with open(out, "wb") as f:
                    async for chunk in comm.stream():
                        if chunk["type"] == "audio":
                            f.write(chunk["data"])
                        elif chunk["type"] == "WordBoundary":
                            words.append(
                                {
                                    "offset": chunk["offset"] / 10_000,
                                    "duration": chunk["duration"] / 10_000,
                                    "text": chunk["text"],
                                }
                            )
                if os.path.getsize(out) > 1000:
                    break
            except Exception as exc:
                print(f"{name}: attempt {attempt + 1} failed: {exc}")
                await asyncio.sleep(1.5)
        manifest.append({"name": name, "text": text, "file": out, "words": words})
        print(f"{name}: {len(words)} words")
    with open(os.path.join(root, "narration.json"), "w", encoding="utf-8") as f:
        json.dump({"voice": VOICE, "rate": RATE, "segments": manifest}, f, indent=2)
    print("wrote narration.json")


if __name__ == "__main__":
    asyncio.run(main())
