import {
  createPublicClient, decodeEventLog, defineChain, fallback, formatUnits, http, parseAbi,
  type Address, type Hex, type Log, type PublicClient,
} from "viem";

// ── X Layer Mainnet (Chain ID 196) ─────────────────────────────────────────
export const xlayer = defineChain({
  id: 196,
  name: "X Layer",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://xlayer.drpc.org", "https://xlayerrpc.okx.com"] },
  },
  blockExplorers: {
    default: { name: "OKLink", url: "https://www.oklink.com/xlayer" },
  },
});

export const EXPLORER_TX  = "https://www.oklink.com/xlayer/tx/";
export const EXPLORER_ADR = "https://www.oklink.com/xlayer/address/";

export const KNOWN_TOKENS: { label: string; address: Address; note: string }[] = [
  {
    label: "USD₮0 (Tether Omnichain)",
    address: "0x779Ded0c9e1022225f8E0630b35a9b54bE713736",
    note: "Official USD₮0 on X Layer (6 decimals)",
  },
  {
    label: "USDT (Legacy X Layer)",
    address: "0x1E4a5963aBFD975d8c9021ce480b42188849D41d",
    note: "Legacy bridged USDT on X Layer (6 decimals)",
  },
];

// Public evidence published by NetLayer Labs in the Cerebr Accelerate notes.
// Used only as read-only reference material in the transaction verifier.
export const CEREBR_REFERENCE = {
  wallet: "0xC64Fb666f3B1bED6Cd39A21FA6E4163b98d83c36" as Address,
  allowedTx:
    "0xc756ea686f15e1c7fccd19c05d4a7aa55405b9aa0404322dabbd61b0f03c8bf5" as Hex,
  blockedTx:
    "0xeda469ea906d8d1d82bba0f6891abf157f4d6b9d7402334b01c397e4b34687a4" as Hex,
} as const;

// ── ABIs (matched 1:1 to ICerebrCircuits, GuardFactory, GuardedWallet) ─────
export const PROCESSOR_ABI = parseAbi([
  "function circuitInfo(uint256 id) view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount)",
  "function eval(uint256 id, bytes inputs) view returns (bytes)",
  "function netlist(uint256 id) view returns (bytes)",
  "function ownerOf(uint256 id) view returns (address)",
]);

export const GUARD_FACTORY_ABI = parseAbi([
  "function circuits() view returns (address)",
  "function create(address operator, uint256 policyCircuit, address token, uint256 perTxCap, uint256 dailyCap) returns (address wallet)",
  "function walletsOf(address owner) view returns (address[])",
  "event Created(address indexed wallet, address indexed owner, address indexed operator)",
]);

export const GUARDED_WALLET_ABI = parseAbi([
  "function circuits() view returns (address)",
  "function owner() view returns (address)",
  "function operator() view returns (address)",
  "function policyCircuit() view returns (uint256)",
  "function allowed(address to) view returns (bool)",
  "function caps(address token) view returns (uint256 perTxCap, uint256 dailyCap, bool set)",
  "function spent24h(address token) view returns (uint256)",
  "function windowResetsAt(address token) view returns (uint256)",
  "function previewInputs(address token, address to, uint256 amount) view returns (uint8 bits)",
  "function setAllowed(address to, bool ok)",
  "function setCaps(address token, uint256 perTxCap_, uint256 dailyCap_)",
  "function clearCaps(address token)",
  "function setOperator(address operator_)",
  "function withdraw(address token, uint256 amount)",
  "function spend(address token, address to, uint256 amount) returns (bool approved)",
  "event Spent(address indexed token, address indexed to, uint256 amount, bytes inputs)",
  "event Blocked(address indexed token, address indexed to, uint256 amount, bytes inputs, bytes verdict)",
  "event AllowedSet(address indexed to, bool ok)",
  "event CapsSet(address indexed token, uint256 perTxCap, uint256 dailyCap)",
]);

export const ERC20_ABI = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function transfer(address to, uint256 amount) returns (bool)",
]);

// ── Types ──────────────────────────────────────────────────────────────────
export interface CircuitMeta {
  nIn: number;
  nOut: number;
  nState: number;
  gateCount: number;
  factoryCircuits: Address;
  factoryMatchesProcessor: boolean;
  netlistHex: Hex;
}

export interface TruthRow {
  vec: number;
  vecHex: Hex;
  recipientOk: boolean;
  perTxOk: boolean;
  dailyOk: boolean;
  rawVerdict: Hex;
  allowed: boolean;
}

export interface TokenMeta {
  address: Address;
  symbol: string;
  decimals: number;
  walletBalance: bigint;
}

export interface WalletSnapshot {
  address: Address;
  owner: Address;
  operator: Address;
  policyCircuit: bigint;
  circuits: Address;
  caps: { perTxCap: bigint; dailyCap: bigint; set: boolean };
  spent24h: bigint;
  windowResetsAt: bigint;
  token: TokenMeta;
}

export interface PreviewEvaluation {
  bits: number;
  vecHex: Hex;
  recipientOk: boolean;
  perTxOk: boolean;
  dailyOk: boolean;
  circuitVerdictHex: Hex;
  circuitAllowed: boolean;
  capsSet: boolean;
  recipientNonZero: boolean;
  overallAllowed: boolean;
}

export interface WalletEventItem {
  kind: "Spent" | "Blocked";
  token: Address;
  to: Address;
  amount: bigint;
  inputs: Hex;
  verdict?: Hex;
  txHash: string;
  blockNumber: bigint;
}

// ── Public client factory with fallback RPCs ───────────────────────────────
export function makePublicClient(primaryRpc?: string, fallbackRpc?: string): PublicClient {
  const urls = [
    primaryRpc || "https://xlayer.drpc.org",
    fallbackRpc || "https://xlayerrpc.okx.com",
  ].filter((u, i, arr) => Boolean(u) && arr.indexOf(u) === i);

  return createPublicClient({
    chain: xlayer,
    transport: fallback(urls.map((u) => http(u, { timeout: 10_000 }))),
  }) as PublicClient;
}

// ── Bit helpers (matches GuardedWallet._bits) ──────────────────────────────
export function decodeInputBits(bits: number) {
  return {
    bits,
    vecHex: `0x${(bits & 0xff).toString(16).padStart(2, "0")}` as Hex,
    recipientOk: (bits & 1) !== 0,
    perTxOk: (bits & 2) !== 0,
    dailyOk: (bits & 4) !== 0,
  };
}

// ── Circuit & Factory verification ─────────────────────────────────────────
export async function readCircuitAndFactory(
  client: PublicClient,
  processor: Address,
  factory: Address,
  circuitId: bigint
): Promise<CircuitMeta> {
  const [info, factoryCircuits, netlistHex] = await Promise.all([
    client.readContract({
      address: processor, abi: PROCESSOR_ABI, functionName: "circuitInfo", args: [circuitId],
    }) as Promise<[number, number, number, number]>,
    client.readContract({
      address: factory, abi: GUARD_FACTORY_ABI, functionName: "circuits",
    }) as Promise<Address>,
    client.readContract({
      address: processor, abi: PROCESSOR_ABI, functionName: "netlist", args: [circuitId],
    }) as Promise<Hex>,
  ]);

  return {
    nIn: Number(info[0]),
    nOut: Number(info[1]),
    nState: Number(info[2]),
    gateCount: Number(info[3]),
    factoryCircuits,
    factoryMatchesProcessor: factoryCircuits.toLowerCase() === processor.toLowerCase(),
    netlistHex,
  };
}

export async function evaluateTruthTable(
  client: PublicClient,
  processor: Address,
  circuitId: bigint
): Promise<TruthRow[]> {
  const vectors = [0, 1, 2, 3, 4, 5, 6, 7];
  const outputs = await Promise.all(
    vectors.map(async (v) => {
      const vecHex = `0x${v.toString(16).padStart(2, "0")}` as Hex;
      const raw = (await client.readContract({
        address: processor, abi: PROCESSOR_ABI, functionName: "eval", args: [circuitId, vecHex],
      })) as Hex;
      return { v, vecHex, raw };
    })
  );

  return outputs.map(({ v, vecHex, raw }) => {
    const firstByte = raw && raw.length >= 4 ? parseInt(raw.slice(2, 4), 16) : 0;
    return {
      vec: v,
      vecHex,
      recipientOk: (v & 1) !== 0,
      perTxOk: (v & 2) !== 0,
      dailyOk: (v & 4) !== 0,
      rawVerdict: raw,
      allowed: (firstByte & 1) === 1,
    };
  });
}

// ── GuardFactory reads ─────────────────────────────────────────────────────
export async function readWalletsOf(
  client: PublicClient,
  factory: Address,
  owner: Address
): Promise<Address[]> {
  return (await client.readContract({
    address: factory, abi: GUARD_FACTORY_ABI, functionName: "walletsOf", args: [owner],
  })) as Address[];
}

export async function readAllowed(
  client: PublicClient,
  wallet: Address,
  to: Address
): Promise<boolean> {
  return (await client.readContract({
    address: wallet, abi: GUARDED_WALLET_ABI, functionName: "allowed", args: [to],
  })) as boolean;
}

// ── Token & GuardedWallet reads ────────────────────────────────────────────
export async function readTokenMetadata(
  client: PublicClient,
  token: Address,
  holder?: Address
): Promise<TokenMeta> {
  const [symbol, decimals, walletBalance] = await Promise.all([
    client.readContract({ address: token, abi: ERC20_ABI, functionName: "symbol" }) as Promise<string>,
    client.readContract({ address: token, abi: ERC20_ABI, functionName: "decimals" }) as Promise<number>,
    holder
      ? (client.readContract({ address: token, abi: ERC20_ABI, functionName: "balanceOf", args: [holder] }) as Promise<bigint>)
      : Promise.resolve(0n),
  ]);
  return { address: token, symbol, decimals: Number(decimals), walletBalance };
}

export async function readWalletSnapshot(
  client: PublicClient,
  wallet: Address,
  token: Address
): Promise<WalletSnapshot> {
  const [owner, operator, policyCircuit, circuits, capsTuple, spent24h, windowResetsAt, tokenMeta] =
    await Promise.all([
      client.readContract({ address: wallet, abi: GUARDED_WALLET_ABI, functionName: "owner" }) as Promise<Address>,
      client.readContract({ address: wallet, abi: GUARDED_WALLET_ABI, functionName: "operator" }) as Promise<Address>,
      client.readContract({ address: wallet, abi: GUARDED_WALLET_ABI, functionName: "policyCircuit" }) as Promise<bigint>,
      client.readContract({ address: wallet, abi: GUARDED_WALLET_ABI, functionName: "circuits" }) as Promise<Address>,
      client.readContract({ address: wallet, abi: GUARDED_WALLET_ABI, functionName: "caps", args: [token] }) as Promise<[bigint, bigint, boolean]>,
      client.readContract({ address: wallet, abi: GUARDED_WALLET_ABI, functionName: "spent24h", args: [token] }) as Promise<bigint>,
      client.readContract({ address: wallet, abi: GUARDED_WALLET_ABI, functionName: "windowResetsAt", args: [token] }) as Promise<bigint>,
      readTokenMetadata(client, token, wallet),
    ]);

  return {
    address: wallet,
    owner,
    operator,
    policyCircuit,
    circuits,
    caps: { perTxCap: capsTuple[0], dailyCap: capsTuple[1], set: capsTuple[2] },
    spent24h,
    windowResetsAt,
    token: tokenMeta,
  };
}

export async function previewTransferPolicy(
  client: PublicClient,
  wallet: Address,
  processor: Address,
  circuitId: bigint,
  token: Address,
  recipient: Address,
  amount: bigint,
  capsSet: boolean
): Promise<PreviewEvaluation> {
  const bits = Number(
    await client.readContract({
      address: wallet,
      abi: GUARDED_WALLET_ABI,
      functionName: "previewInputs",
      args: [token, recipient, amount],
    })
  );
  const decoded = decodeInputBits(bits);
  const circuitVerdictHex = (await client.readContract({
    address: processor,
    abi: PROCESSOR_ABI,
    functionName: "eval",
    args: [circuitId, decoded.vecHex],
  })) as Hex;

  const firstByte = circuitVerdictHex.length >= 4 ? parseInt(circuitVerdictHex.slice(2, 4), 16) : 0;
  const circuitAllowed = (firstByte & 1) === 1;
  const recipientNonZero = recipient !== "0x0000000000000000000000000000000000000000";

  return {
    ...decoded,
    circuitVerdictHex,
    circuitAllowed,
    capsSet,
    recipientNonZero,
    overallAllowed: circuitAllowed && capsSet && recipientNonZero,
  };
}

// ── Chunked eth_getLogs (respects 100-block free-tier RPC limit) ───────────
export async function fetchWalletEvents(
  client: PublicClient,
  wallet: Address,
  totalBlocks = 360n
): Promise<WalletEventItem[]> {
  const latest = await client.getBlockNumber();
  const start = latest > totalBlocks ? latest - totalBlocks : 0n;
  const chunkSize = 90n;
  const chunks: { from: bigint; to: bigint }[] = [];
  for (let from = start; from <= latest; from += chunkSize + 1n) {
    const to = from + chunkSize > latest ? latest : from + chunkSize;
    chunks.push({ from, to });
  }

  const spentEvent = parseAbi(["event Spent(address indexed token, address indexed to, uint256 amount, bytes inputs)"])[0];
  const blockedEvent = parseAbi(["event Blocked(address indexed token, address indexed to, uint256 amount, bytes inputs, bytes verdict)"])[0];

  const allLogs: WalletEventItem[] = [];
  await Promise.all(
    chunks.map(async ({ from, to }) => {
      try {
        const [spentLogs, blockedLogs] = await Promise.all([
          client.getLogs({ address: wallet, event: spentEvent, fromBlock: from, toBlock: to }),
          client.getLogs({ address: wallet, event: blockedEvent, fromBlock: from, toBlock: to }),
        ]);

        for (const l of spentLogs as Log[]) {
          const a = (l as unknown as { args: { token: Address; to: Address; amount: bigint; inputs: Hex } }).args;
          allLogs.push({
            kind: "Spent",
            token: a.token,
            to: a.to,
            amount: a.amount,
            inputs: a.inputs,
            txHash: l.transactionHash ?? "",
            blockNumber: l.blockNumber ?? 0n,
          });
        }
        for (const l of blockedLogs as Log[]) {
          const a = (l as unknown as { args: { token: Address; to: Address; amount: bigint; inputs: Hex; verdict: Hex } }).args;
          allLogs.push({
            kind: "Blocked",
            token: a.token,
            to: a.to,
            amount: a.amount,
            inputs: a.inputs,
            verdict: a.verdict,
            txHash: l.transactionHash ?? "",
            blockNumber: l.blockNumber ?? 0n,
          });
        }
      } catch {
        // Ignore single chunk failure if RPC transiently rate-limits
      }
    })
  );

  return allLogs.sort((a, b) => (b.blockNumber > a.blockNumber ? 1 : b.blockNumber < a.blockNumber ? -1 : 0));
}

export function parseSpendLogsFromReceipt(
  logs: readonly Log[],
  wallet: Address
): WalletEventItem | null {
  for (const log of logs) {
    if (log.address.toLowerCase() !== wallet.toLowerCase()) continue;
    try {
      const decoded = decodeEventLog({
        abi: GUARDED_WALLET_ABI,
        data: log.data,
        topics: log.topics,
      });
      if (decoded.eventName === "Spent") {
        const args = decoded.args as { token: Address; to: Address; amount: bigint; inputs: Hex };
        return {
          kind: "Spent",
          token: args.token,
          to: args.to,
          amount: args.amount,
          inputs: args.inputs,
          txHash: log.transactionHash ?? "",
          blockNumber: log.blockNumber ?? 0n,
        };
      }
      if (decoded.eventName === "Blocked") {
        const args = decoded.args as { token: Address; to: Address; amount: bigint; inputs: Hex; verdict: Hex };
        return {
          kind: "Blocked",
          token: args.token,
          to: args.to,
          amount: args.amount,
          inputs: args.inputs,
          verdict: args.verdict,
          txHash: log.transactionHash ?? "",
          blockNumber: log.blockNumber ?? 0n,
        };
      }
    } catch {
      // Non-matching log
    }
  }
  return null;
}

/**
 * Decode every authoritative Spent / Blocked event in a transaction receipt.
 * The wallet address is taken from the emitting contract, so this works for any
 * GuardedWallet, not only the one currently selected in the console.
 */
export async function inspectGuardEventsFromReceipt(
  client: PublicClient,
  hash: Hex
): Promise<(WalletEventItem & { wallet: Address })[]> {
  const receipt = await client.getTransactionReceipt({ hash });
  const out: (WalletEventItem & { wallet: Address })[] = [];

  for (const log of receipt.logs) {
    try {
      const decoded = decodeEventLog({
        abi: GUARDED_WALLET_ABI,
        data: log.data,
        topics: log.topics,
      });
      if (decoded.eventName !== "Spent" && decoded.eventName !== "Blocked") continue;

      const args = decoded.args as {
        token: Address; to: Address; amount: bigint; inputs: Hex; verdict?: Hex;
      };
      out.push({
        kind: decoded.eventName,
        wallet: log.address,
        token: args.token,
        to: args.to,
        amount: args.amount,
        inputs: args.inputs,
        verdict: args.verdict,
        txHash: log.transactionHash ?? hash,
        blockNumber: log.blockNumber ?? 0n,
      });
    } catch {
      // Not a GuardedWallet event.
    }
  }

  return out;
}

export function fmt(val: bigint, decimals: number, dp = 2): string {
  const num = Number(formatUnits(val, decimals));
  return Number.isFinite(num) ? num.toFixed(dp) : formatUnits(val, decimals);
}

export function short(s: string, head = 6, tail = 4): string {
  return s && s.length > head + tail + 2 ? `${s.slice(0, head)}…${s.slice(-tail)}` : s;
}
