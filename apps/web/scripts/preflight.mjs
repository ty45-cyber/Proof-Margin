#!/usr/bin/env node
/**
 * PolicyProof · read-only pre-flight gate.
 *
 * Verifies the third-party Cerebr TapeOut infrastructure before any wallet is
 * created or any gas is spent. No private key, wallet connection or transaction
 * is required.
 *
 * Usage:
 *   cd apps/web
 *   npm run verify
 *   RPC_URL=https://rpc.xlayer.tech npm run verify
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, defineChain, formatUnits, http, parseAbi } from "viem";

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, "..");

function readEnvFile(file) {
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(
    fs.readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#") && line.includes("="))
      .map((line) => {
        const i = line.indexOf("=");
        return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
      })
  );
}

const env = { ...readEnvFile(path.join(appRoot, ".env")), ...process.env };

const RPC = env.RPC_URL || "https://rpc.xlayer.tech";
const PROCESSOR = env.VITE_PROCESSOR_ADDRESS || "0xB04EB79D1A5EECaabAAfF7B77d7c27578EE693FF";
const FACTORY = env.VITE_GUARD_FACTORY_ADDRESS || "0xA9C1bE1C0bE9D75688B2E33A728f4ce92C3938Fd";
const CIRCUIT_ID = BigInt(env.VITE_CIRCUIT_ID || "39");
const WALLET = env.VITE_GUARDED_WALLET_ADDRESS || "";

const TOKENS = [
  { label: "USD₮0", address: "0x779Ded0c9e1022225f8E0630b35a9b54bE713736" },
  { label: "USDT (legacy)", address: "0x1E4a5963aBFD975d8c9021ce480b42188849D41d" },
];

const chain = defineChain({
  id: 196,
  name: "X Layer",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});

const client = createPublicClient({ chain, transport: http(RPC, { timeout: 20_000 }) });

const circuitsAbi = parseAbi([
  "function circuitInfo(uint256 id) view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount)",
  "function eval(uint256 id, bytes inputs) view returns (bytes)",
]);
const factoryAbi = parseAbi(["function circuits() view returns (address)"]);
const erc20Abi = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
]);
const walletAbi = parseAbi([
  "function owner() view returns (address)",
  "function operator() view returns (address)",
  "function policyCircuit() view returns (uint256)",
  "function caps(address token) view returns (uint256 perTxCap, uint256 dailyCap, bool set)",
  "function spent24h(address token) view returns (uint256)",
  "function windowResetsAt(address token) view returns (uint256)",
]);

const rows = [];
const record = (name, ok, detail) => rows.push({ name, ok, detail });
const short = (value) => (value.length > 18 ? `${value.slice(0, 8)}…${value.slice(-6)}` : value);

function print() {
  console.log("");
  console.log("PolicyProof pre-flight · X Layer");
  console.log(`RPC: ${RPC}`);
  console.log("");
  for (const row of rows) {
    console.log(`${row.ok ? "PASS" : "FAIL"}  ${row.name}${row.detail ? ` — ${row.detail}` : ""}`);
  }
  const failed = rows.filter((row) => !row.ok);
  console.log("");
  console.log(failed.length === 0 ? `All ${rows.length} checks passed.` : `${failed.length} of ${rows.length} checks failed.`);
}

try {
  const chainId = await client.getChainId();
  record("Network is X Layer (196)", chainId === 196, `chainId=${chainId}`);

  const info = await client.readContract({
    address: PROCESSOR,
    abi: circuitsAbi,
    functionName: "circuitInfo",
    args: [CIRCUIT_ID],
  });
  const [nIn, nOut, nState, elements] = info;
  record(
    `Circuit #${CIRCUIT_ID} is a 3-input, 1-output, 0-state combinational circuit`,
    Number(nIn) === 3 && Number(nOut) === 1 && Number(nState) === 0,
    `nIn=${nIn} nOut=${nOut} nState=${nState} elements=${elements}`
  );

  const vectors = Array.from({ length: 8 }, (_, v) => v);
  const evaluated = await Promise.all(
    vectors.map(async (v) => {
      const vecHex = `0x${v.toString(16).padStart(2, "0")}`;
      const raw = await client.readContract({
        address: PROCESSOR,
        abi: circuitsAbi,
        functionName: "eval",
        args: [CIRCUIT_ID, vecHex],
      });
      return { v, vecHex, raw, allowed: (parseInt(raw.slice(2, 4), 16) & 1) === 1 };
    })
  );
  const matrix = evaluated.map((row) => `${row.vecHex}:${row.allowed ? 1 : 0}`).join(" ");
  record(
    "Truth table is exactly A ∧ B ∧ C (only 0x07 allows)",
    evaluated.every((row) => row.allowed === (row.v === 7)),
    matrix
  );

  const factoryCircuits = await client.readContract({
    address: FACTORY,
    abi: factoryAbi,
    functionName: "circuits",
  });
  record(
    "GuardFactory is wired to the selected processor",
    factoryCircuits.toLowerCase() === PROCESSOR.toLowerCase(),
    short(factoryCircuits)
  );

  for (const token of TOKENS) {
    try {
      const [symbol, decimals] = await Promise.all([
        client.readContract({ address: token.address, abi: erc20Abi, functionName: "symbol" }),
        client.readContract({ address: token.address, abi: erc20Abi, functionName: "decimals" }),
      ]);
      record(`Token ${token.label} metadata`, true, `${symbol} · ${decimals} decimals · ${short(token.address)}`);
    } catch (error) {
      record(`Token ${token.label} metadata`, false, error instanceof Error ? error.message : String(error));
    }
  }

  if (WALLET) {
    try {
      const [owner, operator, policyCircuit] = await Promise.all([
        client.readContract({ address: WALLET, abi: walletAbi, functionName: "owner" }),
        client.readContract({ address: WALLET, abi: walletAbi, functionName: "operator" }),
        client.readContract({ address: WALLET, abi: walletAbi, functionName: "policyCircuit" }),
      ]);
      record(
        "Configured GuardedWallet uses Circuit #39",
        policyCircuit === CIRCUIT_ID,
        `circuit=${policyCircuit} owner=${short(owner)} operator=${short(operator)}`
      );

      const token = TOKENS[0].address;
      const [caps, spent, resetsAt] = await Promise.all([
        client.readContract({ address: WALLET, abi: walletAbi, functionName: "caps", args: [token] }),
        client.readContract({ address: WALLET, abi: walletAbi, functionName: "spent24h", args: [token] }),
        client.readContract({ address: WALLET, abi: walletAbi, functionName: "windowResetsAt", args: [token] }),
      ]);
      record(
        "Configured GuardedWallet has caps for the default token",
        caps[2],
        caps[2]
          ? `perTx=${formatUnits(caps[0], 6)} daily=${formatUnits(caps[1], 6)} spent=${formatUnits(spent, 6)} reset=${resetsAt}`
          : "caps not set"
      );
    } catch (error) {
      record("Configured GuardedWallet reads", false, error instanceof Error ? error.message : String(error));
    }
  }
} catch (error) {
  record("Pre-flight execution", false, error instanceof Error ? error.message : String(error));
}

print();
process.exitCode = rows.some((row) => !row.ok) ? 1 : 0;
