import { useCallback, useEffect, useState } from "react";
import {
  createWalletClient, custom, formatUnits, isAddress, parseUnits,
  type Address, type Hex,
} from "viem";
import {
  CEREBR_REFERENCE, ERC20_ABI, EXPLORER_ADR, EXPLORER_TX, GUARD_FACTORY_ABI, GUARDED_WALLET_ABI,
  KNOWN_TOKENS, evaluateTruthTable, fetchWalletEvents, fmt, inspectGuardEventsFromReceipt,
  makePublicClient, parseSpendLogsFromReceipt, previewTransferPolicy, readAllowed,
  readCircuitAndFactory, readTokenMetadata, readWalletSnapshot, readWalletsOf, short, xlayer,
  type CircuitMeta, type PreviewEvaluation, type TruthRow,
  type WalletEventItem, type WalletSnapshot,
} from "./policySdk";
import "./index.css";

const ENV = import.meta.env;
const PROCESSOR = (ENV.VITE_PROCESSOR_ADDRESS || "0xB04EB79D1A5EECaabAAfF7B77d7c27578EE693FF") as Address;
const FACTORY   = (ENV.VITE_GUARD_FACTORY_ADDRESS || "0xA9C1bE1C0bE9D75688B2E33A728f4ce92C3938Fd") as Address;
const CIRCUIT_ID = BigInt(ENV.VITE_CIRCUIT_ID || "39");
const DEFAULT_TOKEN = (ENV.VITE_DEFAULT_TOKEN_ADDRESS || KNOWN_TOKENS[0].address) as Address;
const DEFAULT_WALLET = (ENV.VITE_GUARDED_WALLET_ADDRESS || "") as string;
const UNAPPROVED_DEMO_ADDR = "0x000000000000000000000000000000000000dEaD" as Address;
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as Address;

type Tab = "inspector" | "scenarios" | "setup";
type Expected = "Spent" | "Blocked";

interface ScenarioResult {
  id: string;
  label: string;
  expected: Expected;
  preview?: PreviewEvaluation;
  actual?: WalletEventItem | null;
  txHash?: string;
  passed?: boolean;
  error?: string;
}

interface SuiteStep {
  id: string;
  label: string;
  expected: Expected;
  amount: string;
  to: Address;
  preview?: PreviewEvaluation;
  actual?: WalletEventItem | null;
  txHash?: string;
  passed?: boolean;
  previewMatched?: boolean;
  error?: string;
}

interface SuiteState {
  running: boolean;
  steps: SuiteStep[];
  summary?: { kind: "ok" | "error" | "warn"; text: string };
}

interface InspectState {
  events: (WalletEventItem & { wallet: Address })[];
  token?: { symbol: string; decimals: number };
  error?: string;
}

const minBig = (...values: bigint[]): bigint =>
  values.reduce((a, b) => (a < b ? a : b));

const isTxHash = (value: string): value is Hex => /^0x[0-9a-fA-F]{64}$/.test(value);

const I = {
  Shield: () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>,
  Zap: () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>,
  Activity: () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>,
  Check: () => <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>,
  X: () => <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>,
  Wallet: () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 3H8a2 2 0 0 0-2 2v2h12V5a2 2 0 0 0-2-2z"/></svg>,
  Link: () => <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>,
  Refresh: () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>,
  Layers: () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>,
  Search: () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>,
  Settings: () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>,
};

function getEthereum() {
  const eth = (window as unknown as { ethereum?: { request(...a: unknown[]): Promise<unknown> } }).ethereum;
  if (!eth) throw new Error("No EVM browser wallet detected (install OKX Wallet or MetaMask).");
  return eth;
}

async function getXLayerWalletClient() {
  const eth = getEthereum();
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xc4" }] });
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    if (code === 4902) {
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [{
          chainId: "0xc4",
          chainName: "X Layer Mainnet",
          nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
          rpcUrls: ["https://xlayer.drpc.org", "https://xlayerrpc.okx.com"],
          blockExplorerUrls: ["https://www.oklink.com/xlayer"],
        }],
      });
    } else {
      throw err;
    }
  }
  const client = createWalletClient({ chain: xlayer, transport: custom(eth) });
  const [account] = await client.requestAddresses();
  return { client, account };
}

export function App() {
  const [tab, setTab] = useState<Tab>("inspector");
  const [account, setAccount] = useState<Address | "">("");

  // ── Core addresses ───────────────────────────────────────────────────────
  const [walletAddr, setWalletAddr] = useState<string>(DEFAULT_WALLET);
  const [ownerLookup, setOwnerLookup] = useState<string>("");
  const [ownedWallets, setOwnedWallets] = useState<Address[]>([]);
  const [tokenAddr, setTokenAddr] = useState<string>(DEFAULT_TOKEN);

  // ── On-chain telemetry ───────────────────────────────────────────────────
  const [chainId, setChainId] = useState<number | null>(null);
  const [circuitMeta, setCircuitMeta] = useState<CircuitMeta | null>(null);
  const [truthRows, setTruthRows] = useState<TruthRow[]>([]);
  const [snapshot, setSnapshot] = useState<WalletSnapshot | null>(null);
  const [events, setEvents] = useState<WalletEventItem[]>([]);

  // ── Inspector inputs & preview ───────────────────────────────────────────
  const [recipient, setRecipient] = useState<string>("");
  const [amountStr, setAmountStr] = useState<string>("0.50");
  const [preview, setPreview] = useState<PreviewEvaluation | null>(null);
  const [lastOutcome, setLastOutcome] = useState<{ txHash: string; item: WalletEventItem | null } | null>(null);

  // ── Transaction evidence verifier ────────────────────────────────────────
  const [inspectHash, setInspectHash] = useState<string>("");
  const [inspectState, setInspectState] = useState<InspectState | null>(null);

  // ── Setup & Factory inputs ───────────────────────────────────────────────
  const [newOperator, setNewOperator] = useState<string>("");
  const [newPerTx, setNewPerTx] = useState<string>("1");
  const [newDaily, setNewDaily] = useState<string>("2");
  const [allowTarget, setAllowTarget] = useState<string>("");
  const [fundAmt, setFundAmt] = useState<string>("2.5");

  // ── Scenario Suite (Tests A-D) ───────────────────────────────────────────
  const [approvedRecip, setApprovedRecip] = useState<string>("");
  const [unapprovedRecip, setUnapprovedRecip] = useState<string>(UNAPPROVED_DEMO_ADDR);
  const [scenarios, setScenarios] = useState<Record<string, ScenarioResult>>({});
  const [suite, setSuite] = useState<SuiteState>({ running: false, steps: [] });

  // ── Status flags ─────────────────────────────────────────────────────────
  const [busy, setBusy] = useState<string>("");
  const [bannerMsg, setBannerMsg] = useState<{ kind: "ok" | "error" | "warn"; text: string } | null>(null);

  const pubClient = useCallback(
    () => makePublicClient(ENV.VITE_RPC_URL, ENV.VITE_FALLBACK_RPC_URL),
    []
  );

  // ── Verify Circuit #39 & GuardFactory linkage on mount ───────────────────
  const loadCircuit = useCallback(async () => {
    try {
      const client = pubClient();
      const [id, meta, rows] = await Promise.all([
        client.getChainId(),
        readCircuitAndFactory(client, PROCESSOR, FACTORY, CIRCUIT_ID),
        evaluateTruthTable(client, PROCESSOR, CIRCUIT_ID),
      ]);
      setChainId(id);
      setCircuitMeta(meta);
      setTruthRows(rows);
    } catch (e: unknown) {
      setBannerMsg({ kind: "error", text: e instanceof Error ? e.message : "Failed to verify Circuit #39 on X Layer" });
    }
  }, [pubClient]);

  useEffect(() => { loadCircuit(); }, [loadCircuit]);

  // Keep the connected account in sync with wallet switches.
  useEffect(() => {
    const eth = (window as unknown as {
      ethereum?: {
        on?: (event: string, cb: (accounts: string[]) => void) => void;
        removeListener?: (event: string, cb: (accounts: string[]) => void) => void;
      };
    }).ethereum;
    if (!eth?.on) return;
    const onAccounts = (accounts: string[]) => setAccount((accounts[0] as Address) ?? "");
    eth.on("accountsChanged", onAccounts);
    return () => eth.removeListener?.("accountsChanged", onAccounts);
  }, []);

  // ── Load GuardedWallet snapshot & recent events ──────────────────────────
  const refreshWallet = useCallback(async () => {
    if (!isAddress(walletAddr) || !isAddress(tokenAddr)) {
      setSnapshot(null);
      return;
    }
    setBusy("Loading wallet telemetry…");
    try {
      const client = pubClient();
      const [snap, evts] = await Promise.all([
        readWalletSnapshot(client, walletAddr as Address, tokenAddr as Address),
        fetchWalletEvents(client, walletAddr as Address, 360n),
      ]);
      setSnapshot(snap);
      setEvents(evts);
    } catch (e: unknown) {
      setBannerMsg({ kind: "error", text: e instanceof Error ? e.message : "Failed to read GuardedWallet state" });
    } finally {
      setBusy("");
    }
  }, [pubClient, walletAddr, tokenAddr]);

  useEffect(() => { refreshWallet(); }, [refreshWallet]);

  // ── Live previewInputs + Processor.eval whenever inputs change ───────────
  useEffect(() => {
    let cancelled = false;
    async function runPreview() {
      if (!snapshot || !isAddress(recipient) || !isAddress(tokenAddr)) {
        setPreview(null);
        return;
      }
      try {
        const amt = parseUnits(amountStr || "0", snapshot.token.decimals);
        const res = await previewTransferPolicy(
          pubClient(),
          snapshot.address,
          PROCESSOR,
          snapshot.policyCircuit,
          tokenAddr as Address,
          recipient as Address,
          amt,
          snapshot.caps.set
        );
        if (!cancelled) setPreview(res);
      } catch {
        if (!cancelled) setPreview(null);
      }
    }
    runPreview();
    return () => { cancelled = true; };
  }, [pubClient, snapshot, tokenAddr, recipient, amountStr]);

  // ── Wallet & Factory helpers ─────────────────────────────────────────────
  async function connectWallet() {
    setBannerMsg(null);
    try {
      const { account: addr } = await getXLayerWalletClient();
      setAccount(addr);
      if (!ownerLookup) setOwnerLookup(addr);
      await loadWalletsForOwner(addr);
    } catch (e: unknown) {
      setBannerMsg({ kind: "error", text: e instanceof Error ? e.message : "Wallet connection failed" });
    }
  }

  async function loadWalletsForOwner(addrToCheck: string) {
    if (!isAddress(addrToCheck)) return;
    try {
      const list = await readWalletsOf(pubClient(), FACTORY, addrToCheck as Address);
      setOwnedWallets(list);
      if (list.length > 0 && !walletAddr) {
        setWalletAddr(list[list.length - 1]);
      }
    } catch (e: unknown) {
      setBannerMsg({ kind: "error", text: e instanceof Error ? e.message : "Failed to query GuardFactory.walletsOf" });
    }
  }

  // ── Execute GuardedWallet.spend() ────────────────────────────────────────
  async function executeSpendRaw(toAddr: Address, amount: bigint) {
    const { client, account: caller } = await getXLayerWalletClient();
    setAccount(caller);
    const hash = await client.writeContract({
      address: walletAddr as Address,
      abi: GUARDED_WALLET_ABI,
      functionName: "spend",
      account: caller,
      chain: xlayer,
      args: [tokenAddr as Address, toAddr, amount],
    });
    const receipt = await pubClient().waitForTransactionReceipt({ hash });
    const parsed = parseSpendLogsFromReceipt(receipt.logs, walletAddr as Address);
    return { hash, parsed };
  }

  async function executeSpend(toAddr: Address, amountText: string, decimals: number) {
    return executeSpendRaw(toAddr, parseUnits(amountText || "0", decimals));
  }

  async function handleInspectorSpend() {
    if (!snapshot || !isAddress(recipient)) return;
    setBannerMsg(null);
    setBusy("Submitting GuardedWallet.spend()…");
    try {
      const { hash, parsed } = await executeSpend(recipient as Address, amountStr, snapshot.token.decimals);
      setLastOutcome({ txHash: hash, item: parsed });
      if (parsed?.kind === "Spent") {
        setBannerMsg({ kind: "ok", text: `Transaction approved on-chain (Spent event emitted, inputs=${parsed.inputs}).` });
      } else if (parsed?.kind === "Blocked") {
        setBannerMsg({
          kind: "warn",
          text: `Transaction mined and BLOCKED on-chain (Blocked event emitted, inputs=${parsed.inputs}, verdict=${parsed.verdict ?? "0x"}). No tokens transferred.`,
        });
      } else {
        setBannerMsg({ kind: "ok", text: `Transaction mined: ${hash}` });
      }
      await refreshWallet();
    } catch (e: unknown) {
      setBannerMsg({ kind: "error", text: e instanceof Error ? e.message : "spend() transaction failed" });
    } finally {
      setBusy("");
    }
  }

  // ── Factory: create GuardedWallet ────────────────────────────────────────
  async function handleCreateWallet() {
    if (!isAddress(newOperator) || !isAddress(tokenAddr)) {
      setBannerMsg({ kind: "error", text: "Enter a valid operator address and token address." });
      return;
    }
    if (newOperator.toLowerCase() === ZERO_ADDRESS) {
      setBannerMsg({ kind: "error", text: "The operator must be a real address; a zero operator can never call spend()." });
      return;
    }
    setBannerMsg(null);
    setBusy("Deploying GuardedWallet via GuardFactory.create()…");
    try {
      const { client, account: owner } = await getXLayerWalletClient();
      setAccount(owner);
      const tMeta = await readTokenMetadata(pubClient(), tokenAddr as Address);
      const perTxCap = parseUnits(newPerTx || "0", tMeta.decimals);
      const dailyCap = parseUnits(newDaily || "0", tMeta.decimals);
      const hash = await client.writeContract({
        address: FACTORY,
        abi: GUARD_FACTORY_ABI,
        functionName: "create",
        account: owner,
        chain: xlayer,
        args: [newOperator as Address, CIRCUIT_ID, tokenAddr as Address, perTxCap, dailyCap],
      });
      await pubClient().waitForTransactionReceipt({ hash });
      const list = await readWalletsOf(pubClient(), FACTORY, owner);
      setOwnedWallets(list);
      setOwnerLookup(owner);
      if (list.length > 0) {
        const created = list[list.length - 1];
        setWalletAddr(created);
        setBannerMsg({ kind: "ok", text: `Created GuardedWallet ${created} (token ${tMeta.symbol}, decimals=${tMeta.decimals}).` });
      }
      setTab("inspector");
    } catch (e: unknown) {
      setBannerMsg({ kind: "error", text: e instanceof Error ? e.message : "GuardFactory.create() failed" });
    } finally {
      setBusy("");
    }
  }

  // ── Owner actions: setAllowed, setCaps, fund ERC20, withdraw ─────────────
  async function handleSetAllowed(ok: boolean) {
    if (!isAddress(walletAddr) || !isAddress(allowTarget)) return;
    setBannerMsg(null);
    setBusy(`Updating allowlist (${ok ? "allow" : "revoke"})…`);
    try {
      const { client, account: caller } = await getXLayerWalletClient();
      setAccount(caller);
      const hash = await client.writeContract({
        address: walletAddr as Address,
        abi: GUARDED_WALLET_ABI,
        functionName: "setAllowed",
        account: caller,
        chain: xlayer,
        args: [allowTarget as Address, ok],
      });
      await pubClient().waitForTransactionReceipt({ hash });
      setBannerMsg({ kind: "ok", text: `Allowlist updated for ${short(allowTarget)} -> ${ok ? "ALLOWED" : "REVOKED"}.` });
      if (ok && !recipient) setRecipient(allowTarget);
      if (ok && !approvedRecip) setApprovedRecip(allowTarget);
      await refreshWallet();
    } catch (e: unknown) {
      setBannerMsg({ kind: "error", text: e instanceof Error ? e.message : "setAllowed() failed" });
    } finally {
      setBusy("");
    }
  }

  async function handleSetCaps() {
    if (!isAddress(walletAddr) || !isAddress(tokenAddr)) return;
    setBannerMsg(null);
    setBusy("Updating token caps…");
    try {
      const { client, account: caller } = await getXLayerWalletClient();
      setAccount(caller);
      const tMeta = await readTokenMetadata(pubClient(), tokenAddr as Address);
      const hash = await client.writeContract({
        address: walletAddr as Address,
        abi: GUARDED_WALLET_ABI,
        functionName: "setCaps",
        account: caller,
        chain: xlayer,
        args: [tokenAddr as Address, parseUnits(newPerTx || "0", tMeta.decimals), parseUnits(newDaily || "0", tMeta.decimals)],
      });
      await pubClient().waitForTransactionReceipt({ hash });
      setBannerMsg({ kind: "ok", text: `Updated caps for ${tMeta.symbol}: ${newPerTx} per-tx / ${newDaily} daily.` });
      await refreshWallet();
    } catch (e: unknown) {
      setBannerMsg({ kind: "error", text: e instanceof Error ? e.message : "setCaps() failed" });
    } finally {
      setBusy("");
    }
  }

  async function handleFundWallet() {
    if (!isAddress(walletAddr) || !isAddress(tokenAddr)) return;
    setBannerMsg(null);
    setBusy("Transferring tokens to GuardedWallet…");
    try {
      const { client, account: caller } = await getXLayerWalletClient();
      setAccount(caller);
      const tMeta = await readTokenMetadata(pubClient(), tokenAddr as Address);
      const hash = await client.writeContract({
        address: tokenAddr as Address,
        abi: ERC20_ABI,
        functionName: "transfer",
        account: caller,
        chain: xlayer,
        args: [walletAddr as Address, parseUnits(fundAmt || "0", tMeta.decimals)],
      });
      await pubClient().waitForTransactionReceipt({ hash });
      setBannerMsg({ kind: "ok", text: `Funded GuardedWallet with ${fundAmt} ${tMeta.symbol}.` });
      await refreshWallet();
    } catch (e: unknown) {
      setBannerMsg({ kind: "error", text: e instanceof Error ? e.message : "Token transfer failed" });
    } finally {
      setBusy("");
    }
  }

  // ── Scenario Suite (Tests A-D) ───────────────────────────────────────────
  const scenarioDefs = [
    { id: "A", label: "Test A · Authorized Payment",      to: approvedRecip,   amount: "0.50", expected: "Spent" as const,   desc: "Approved recipient, within the per-tx and daily caps" },
    { id: "B", label: "Test B · Unauthorized Recipient",  to: unapprovedRecip, amount: "0.50", expected: "Blocked" as const, desc: "Unapproved recipient → bit 0 = 0 → Blocked" },
    { id: "C", label: "Test C · Excessive Transaction",   to: approvedRecip,   amount: "1.50", expected: "Blocked" as const, desc: "Exceeds the per-tx cap → bit 1 = 0 → Blocked" },
    { id: "D", label: "Test D · Daily Limit Exhausted",   to: approvedRecip,   amount: "0.01", expected: "Blocked" as const, desc: "The guided suite consumes the remaining daily cap, then probes again" },
  ];

  async function previewScenario(s: typeof scenarioDefs[number]) {
    if (!snapshot || !isAddress(s.to)) return;
    try {
      const amt = parseUnits(s.amount, snapshot.token.decimals);
      const pv = await previewTransferPolicy(
        pubClient(), snapshot.address, PROCESSOR, snapshot.policyCircuit,
        tokenAddr as Address, s.to as Address, amt, snapshot.caps.set
      );
      setScenarios((prev) => ({
        ...prev,
        [s.id]: { ...prev[s.id], id: s.id, label: s.label, expected: s.expected, preview: pv, error: undefined },
      }));
    } catch (e: unknown) {
      setScenarios((prev) => ({
        ...prev,
        [s.id]: { ...prev[s.id], id: s.id, label: s.label, expected: s.expected, error: e instanceof Error ? e.message : "Preview failed" },
      }));
    }
  }

  async function runSuiteStep(
    steps: SuiteStep[],
    id: string,
    label: string,
    to: Address,
    amount: bigint,
    expected: Expected,
    snap: WalletSnapshot,
    update: () => void
  ): Promise<boolean> {
    let pv: PreviewEvaluation | undefined;
    try {
      pv = await previewTransferPolicy(
        pubClient(), snap.address, PROCESSOR, snap.policyCircuit,
        tokenAddr as Address, to, amount, snap.caps.set
      );
    } catch {
      // Preview is best-effort; the spend event remains authoritative.
    }

    const step: SuiteStep = {
      id,
      label,
      expected,
      amount: `${formatUnits(amount, snap.token.decimals)} ${snap.token.symbol}`,
      to,
      preview: pv,
    };

    try {
      const { hash, parsed } = await executeSpendRaw(to, amount);
      const passed = parsed?.kind === expected;
      const previewMatched = pv ? pv.overallAllowed === (expected === "Spent") : undefined;
      steps.push({ ...step, actual: parsed, txHash: hash, passed, previewMatched });
      update();
      return passed;
    } catch (e: unknown) {
      steps.push({ ...step, error: e instanceof Error ? e.message : "Transaction failed", passed: false });
      update();
      return false;
    }
  }

  async function runFullSuite() {
    if (!snapshot || suite.running) return;
    if (!isAddress(approvedRecip) || !isAddress(unapprovedRecip)) {
      setBannerMsg({ kind: "error", text: "Set both the approved and unapproved recipient addresses first." });
      return;
    }

    const steps: SuiteStep[] = [];
    const update = () => setSuite({ running: true, steps: [...steps] });
    setBannerMsg(null);
    setSuite({ running: true, steps: [] });

    try {
      const client = pubClient();
      let snap = await readWalletSnapshot(client, walletAddr as Address, tokenAddr as Address);

      if (!snap.caps.set) throw new Error("No caps are configured for this token. Configure them in Setup first.");
      if (!account || account.toLowerCase() !== snap.operator.toLowerCase()) {
        throw new Error(`Connect the operator wallet (${short(snap.operator)}) to run spends. The owner is not allowed to call spend().`);
      }
      if (snap.caps.perTxCap === 0n || snap.caps.dailyCap === 0n) throw new Error("Per-tx and daily caps must both be greater than zero.");

      const [approvedOk, unapprovedOk] = await Promise.all([
        readAllowed(client, snap.address, approvedRecip as Address),
        readAllowed(client, snap.address, unapprovedRecip as Address),
      ]);
      if (!approvedOk) throw new Error("The approved recipient is not allowlisted. Call setAllowed(recipient, true) as the owner.");
      if (unapprovedOk) throw new Error("The unapproved recipient is currently allowlisted; Test B would not block. Revoke it first.");

      const dec = snap.token.decimals;
      const perTx = snap.caps.perTxCap;
      const daily = snap.caps.dailyCap;
      const remaining = daily > snap.spent24h ? daily - snap.spent24h : 0n;

      if (remaining > 0n && snap.token.walletBalance < remaining) {
        throw new Error(
          `Fund the GuardedWallet with at least ${formatUnits(remaining, dec)} ${snap.token.symbol}. ` +
          `The suite must move the remaining daily allowance (${formatUnits(remaining, dec)}) to prove the limit is exhausted.`
        );
      }

      // A · Authorized payment. Leave room for the rest of the daily allowance.
      if (remaining === 0n) {
        steps.push({
          id: "A",
          label: "Test A · Authorized Payment (skipped)",
          expected: "Spent",
          amount: "0",
          to: approvedRecip as Address,
          error: "The 25-hour window is already exhausted. Wait for windowResetsAt, then run the suite again.",
          passed: false,
        });
        update();
      } else {
        const amountA = minBig(parseUnits("0.5", dec), perTx, remaining);
        await runSuiteStep(steps, "A", "Test A · Authorized Payment", approvedRecip as Address, amountA, "Spent", snap, update);
      }

      // B · Unauthorized recipient.
      const amountB = minBig(parseUnits("0.5", dec), perTx);
      await runSuiteStep(steps, "B", "Test B · Unauthorized Recipient", unapprovedRecip as Address, amountB, "Blocked", snap, update);

      // C · One base unit above the per-tx cap.
      await runSuiteStep(steps, "C", "Test C · Excessive Transaction", approvedRecip as Address, perTx + 1n, "Blocked", snap, update);

      // D · Consume whatever daily allowance remains, then probe again.
      snap = await readWalletSnapshot(client, walletAddr as Address, tokenAddr as Address);
      let spent = snap.spent24h;
      let guard = 0;
      while (spent < daily && guard < 12) {
        const left = daily - spent;
        const amount = minBig(perTx, left);
        if (amount === 0n) break;
        await runSuiteStep(
          steps, `D${guard + 1}`, `Test D · Consume daily allowance (${guard + 1})`,
          approvedRecip as Address, amount, "Spent", snap, update
        );
        snap = await readWalletSnapshot(client, walletAddr as Address, tokenAddr as Address);
        if (snap.spent24h <= spent) break;
        spent = snap.spent24h;
        guard++;
      }

      if (spent < daily) {
        throw new Error(
          `Could not exhaust the daily cap (${formatUnits(spent, dec)} of ${formatUnits(daily, dec)}). ` +
          "Use smaller demo caps so the guided suite needs at most 12 top-up spends."
        );
      }

      const probe = minBig(parseUnits("0.01", dec), perTx);
      await runSuiteStep(
        steps, "D-final", "Test D · Daily Limit Exhausted",
        approvedRecip as Address, probe > 0n ? probe : 1n, "Blocked", snap, update
      );

      const failed = steps.filter((s) => !s.passed);
      const passed = steps.length - failed.length;
      setSuite({
        running: false,
        steps: [...steps],
        summary: failed.length === 0
          ? { kind: "ok", text: `Policy suite PASS — ${passed}/${steps.length} scenarios matched the authoritative on-chain events.` }
          : { kind: "error", text: `Policy suite finished with ${failed.length} mismatch${failed.length === 1 ? "" : "es"}. Compare each preview with the wallet event above.` },
      });
    } catch (e: unknown) {
      setSuite({
        running: false,
        steps: [...steps],
        summary: { kind: "error", text: e instanceof Error ? e.message : "Suite failed" },
      });
    } finally {
      await refreshWallet();
    }
  }

  async function inspectTransaction(hashOverride?: string) {
    const hash = (hashOverride ?? inspectHash).trim();
    if (!isTxHash(hash)) {
      setInspectState({ events: [], error: "Enter a 32-byte transaction hash (0x + 64 hex characters)." });
      return;
    }
    setBusy("Reading transaction receipt…");
    setInspectState(null);
    try {
      const client = pubClient();
      const found = await inspectGuardEventsFromReceipt(client, hash);
      if (found.length === 0) {
        setInspectState({ events: [], error: "No Spent or Blocked event from a GuardedWallet was found in this transaction." });
        return;
      }
      const meta = await readTokenMetadata(client, found[0].token);
      setInspectState({ events: found, token: { symbol: meta.symbol, decimals: meta.decimals } });
    } catch (e: unknown) {
      setInspectState({ events: [], error: e instanceof Error ? e.message : "Could not read this transaction." });
    } finally {
      setBusy("");
    }
  }

  const truthTableOk =
    truthRows.length === 8 &&
    truthRows.every((row) => row.allowed === (row.vec === 7));

  function exportEvidenceJson() {
    const payload = {
      generatedAt: new Date().toISOString(),
      network: "X Layer Mainnet (196)",
      chainId,
      processor: PROCESSOR,
      circuitId: CIRCUIT_ID.toString(),
      guardFactory: FACTORY,
      guardedWallet: walletAddr,
      token: snapshot?.token ? { address: snapshot.token.address, symbol: snapshot.token.symbol, decimals: snapshot.token.decimals } : tokenAddr,
      circuitMeta,
      truthTableVerified8of8: truthTableOk,
      truthTable8of8: truthRows,
      scenarioPreviews: scenarios,
      suite,
      recentEvents: events.map((e) => ({ ...e, amount: e.amount.toString(), blockNumber: e.blockNumber.toString() })),
      transactionInspection: inspectState
        ? {
            ...inspectState,
            events: inspectState.events.map((e) => ({ ...e, amount: e.amount.toString(), blockNumber: e.blockNumber.toString() })),
          }
        : null,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `policyproof-evidence-${short(walletAddr || "circuit39")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const isOwner = Boolean(account && snapshot && account.toLowerCase() === snapshot.owner.toLowerCase());
  const isOperator = Boolean(account && snapshot && account.toLowerCase() === snapshot.operator.toLowerCase());
  const roleLabel = isOwner && isOperator ? "Owner + Operator" : isOwner ? "Owner" : isOperator ? "Operator (Agent)" : account ? "Observer" : "Not Connected";
  const decimals = snapshot?.token.decimals ?? 6;
  const resetDateText = snapshot && snapshot.windowResetsAt > 0n
    ? new Date(Number(snapshot.windowResetsAt) * 1000).toLocaleString()
    : "No spends in window";

  const amountBig = (() => {
    try { return parseUnits(amountStr || "0", decimals); } catch { return 0n; }
  })();
  const balanceOk = Boolean(snapshot && amountBig <= snapshot.token.walletBalance);
  const circuitOk = Boolean(circuitMeta && circuitMeta.nIn === 3 && circuitMeta.nOut === 1 && circuitMeta.nState === 0);
  const verificationChecks = [
    { label: "Network", ok: chainId === 196, detail: chainId ? `RPC chain ${chainId}` : "checking" },
    { label: "Circuit #39 metadata", ok: circuitOk, detail: circuitMeta ? `${circuitMeta.nIn} in · ${circuitMeta.nOut} out · ${circuitMeta.nState} state` : "checking" },
    { label: "Factory → Processor", ok: Boolean(circuitMeta?.factoryMatchesProcessor), detail: "GuardFactory.circuits()" },
    { label: "Truth table 8/8", ok: truthTableOk, detail: truthRows.length ? `${truthRows.length}/8 vectors` : "checking" },
    { label: "GuardedWallet loaded", ok: Boolean(snapshot), detail: walletAddr ? short(walletAddr) : "not set" },
    { label: "Wallet policy = #39", ok: Boolean(snapshot && snapshot.policyCircuit === CIRCUIT_ID), detail: snapshot ? `circuit ${snapshot.policyCircuit}` : "not loaded" },
    { label: "Token decimals", ok: Boolean(snapshot), detail: snapshot ? `${snapshot.token.symbol} · ${snapshot.token.decimals} dp` : "not loaded" },
  ];
  const verificationPassed = verificationChecks.filter((r) => r.ok).length;
  const verificationReady = verificationPassed === verificationChecks.length;

  const executionChecks = [
    {
      label: "Caps valid",
      ok: Boolean(snapshot?.caps.set && snapshot.caps.perTxCap > 0n && snapshot.caps.dailyCap > 0n),
      detail: snapshot?.caps.set
        ? `${fmt(snapshot.caps.perTxCap, decimals)} / ${fmt(snapshot.caps.dailyCap, decimals)} ${snapshot.token.symbol}`
        : "set in Setup",
    },
    {
      label: "Guard funded",
      ok: Boolean(snapshot && snapshot.token.walletBalance > 0n),
      detail: snapshot ? `${fmt(snapshot.token.walletBalance, decimals)} ${snapshot.token.symbol}` : "not loaded",
    },
    {
      label: "Operator connected",
      ok: isOperator,
      detail: isOperator ? short(account) : account ? `${short(account)} (not operator)` : "read-only reviewer",
    },
  ];
  const executionPassed = executionChecks.filter((r) => r.ok).length;
  const executionReady = executionPassed === executionChecks.length;
  const reviewerMode = verificationReady && !executionReady;

  return (
    <div className="layout">
      {/* ── Header ── */}
      <header className="header">
        <div className="header-brand">
          <div className="header-logo">PP</div>
          <div>
            <div className="header-title">PolicyProof · Execution Inspector</div>
            <div className="header-sub">Developer Testing &amp; Verification Console · Powered by Cerebr TapeOut #39</div>
          </div>
        </div>
        <div className="header-right">
          {busy && <span className="pill pill-blue"><span className="spinner" /> {busy}</span>}
          <span className={`pill ${circuitMeta?.factoryMatchesProcessor ? "pill-green" : "pill-yellow"}`}>
            {circuitMeta ? `Cerebr #${CIRCUIT_ID} · ${circuitMeta.nIn}in/${circuitMeta.nOut}out` : "Verifying Circuit…"}
          </span>
          <div className={`badge-network ${chainId && chainId !== 196 ? "badge-bad" : ""}`}>
            X Layer · {chainId ?? 196}{chainId === 196 ? " ✓" : ""}
          </div>
          {account ? (
            <button className="wallet-btn" onClick={connectWallet}>
              <span className="wallet-dot connected" />
              {short(account)} · <span style={{ color: "var(--accent2)" }}>{roleLabel}</span>
            </button>
          ) : (
            <button className="wallet-btn" onClick={connectWallet}>
              <span className="wallet-dot" /><I.Wallet /> Connect Wallet
            </button>
          )}
        </div>
      </header>

      <main className="main">
        {/* ── Status Banner ── */}
        {bannerMsg && (
          <div className={`banner ${bannerMsg.kind === "ok" ? "banner-ok" : bannerMsg.kind === "warn" ? "banner-warn" : "banner-error"}`}>
            <span style={{ flex: 1 }}>{bannerMsg.text}</span>
            <button className="btn btn-outline btn-sm" onClick={() => setBannerMsg(null)}>Dismiss</button>
          </div>
        )}

        {/* ── Pre-flight Readiness: verification vs execution ── */}
        <div className="card readiness-card">
          <div className="readiness-head">
            <div>
              <div className="card-title" style={{ marginBottom: 2 }}>
                <I.Shield /> Pre-flight Readiness
              </div>
              <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
                Verification is read-only and needs no wallet. Execution needs valid caps, a funded guard and the operator key.
              </div>
            </div>
            <div className="readiness-badges">
              <span className={`pill ${verificationReady ? "pill-green" : "pill-red"}`}>
                Verification {verificationPassed}/{verificationChecks.length}
              </span>
              <span className={`pill ${executionReady ? "pill-green" : "pill-yellow"}`}>
                Execution {executionPassed}/{executionChecks.length}
              </span>
            </div>
          </div>
          <div className="readiness-split">
            <section className="readiness-group">
              <div className="readiness-group-head">
                <span>Verification · reviewer mode</span>
                <span className={verificationReady ? "ok" : "warn"}>{verificationReady ? "READY" : "CHECK"}</span>
              </div>
              <div className="readiness-grid">
                {verificationChecks.map((r) => (
                  <div key={r.label} className={`readiness-item ${r.ok ? "pass" : "fail"}`}>
                    <span className="readiness-mark">{r.ok ? <I.Check /> : <I.X />}</span>
                    <span className="readiness-label">{r.label}</span>
                    <span className="readiness-detail">{r.detail}</span>
                  </div>
                ))}
              </div>
            </section>
            <section className="readiness-group">
              <div className="readiness-group-head">
                <span>Execution · operator mode</span>
                <span className={executionReady ? "ok" : "warn"}>{executionReady ? "READY" : "NOT READY"}</span>
              </div>
              <div className="readiness-grid">
                {executionChecks.map((r) => (
                  <div key={r.label} className={`readiness-item ${r.ok ? "pass" : "fail"}`}>
                    <span className="readiness-mark">{r.ok ? <I.Check /> : <I.X />}</span>
                    <span className="readiness-label">{r.label}</span>
                    <span className="readiness-detail">{r.detail}</span>
                  </div>
                ))}
              </div>
              {reviewerMode && (
                <div className="readiness-note">
                  <I.Search /> Reviewer mode is fully functional without keys. Connect the operator wallet to execute spends.
                </div>
              )}
            </section>
          </div>
          {!truthTableOk && truthRows.length > 0 && (
            <div className="banner banner-error" style={{ fontSize: 12 }}>
              Circuit truth table does not match the expected 3-input AND. Do not create or spend from a wallet until this is resolved.
            </div>
          )}
        </div>

        {/* ── GuardedWallet & Token Selector Strip ── */}
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="grid-2">
            <div className="field">
              <label>Target GuardedWallet Address (deployed via GuardFactory)</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  className="mono"
                  placeholder="0x… (paste GuardedWallet or create one in Setup tab)"
                  value={walletAddr}
                  onChange={(e) => setWalletAddr(e.target.value.trim())}
                />
                <button className="btn btn-outline btn-sm" onClick={refreshWallet} title="Refresh on-chain state">
                  <I.Refresh />
                </button>
              </div>
            </div>

            <div className="field">
              <label>ERC-20 Token (decimals fetched dynamically on-chain)</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  className="mono"
                  placeholder="0x…"
                  value={tokenAddr}
                  onChange={(e) => setTokenAddr(e.target.value.trim())}
                />
              </div>
              <div className="chip-row" style={{ marginTop: 4 }}>
                {KNOWN_TOKENS.map((t) => (
                  <button
                    key={t.address}
                    className={`chip ${tokenAddr.toLowerCase() === t.address.toLowerCase() ? "active" : ""}`}
                    onClick={() => setTokenAddr(t.address)}
                    title={t.note}
                  >
                    {t.label}
                  </button>
                ))}
                <button
                  className="chip"
                  title="Read-only view of the public GuardedWallet documented by NetLayer Labs. You are not its owner or operator."
                  onClick={() => {
                    setWalletAddr(CEREBR_REFERENCE.wallet);
                    setTokenAddr(KNOWN_TOKENS[1].address);
                  }}
                >
                  Cerebr reference wallet (read-only)
                </button>
              </div>
            </div>
          </div>

          {/* Lookup wallets by owner */}
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: 12, color: "var(--muted)" }}>Lookup owner wallets:</span>
            <input
              className="id-input mono"
              style={{ maxWidth: 360, fontSize: 12 }}
              placeholder="Owner address (0x…)"
              value={ownerLookup}
              onChange={(e) => setOwnerLookup(e.target.value.trim())}
            />
            <button className="btn btn-outline btn-sm" onClick={() => loadWalletsForOwner(ownerLookup)}>
              Load walletsOf()
            </button>
            {ownedWallets.map((w, idx) => (
              <button
                key={w}
                className={`chip mono ${walletAddr.toLowerCase() === w.toLowerCase() ? "active" : ""}`}
                onClick={() => setWalletAddr(w)}
              >
                #{idx + 1} {short(w)}
              </button>
            ))}
          </div>
        </div>

        {/* ── Navigation Tabs ── */}
        <div className="tabs">
          <button className={`tab-btn ${tab === "inspector" ? "active" : ""}`} onClick={() => setTab("inspector")}>
            <I.Shield /> Execution Inspector
          </button>
          <button className={`tab-btn ${tab === "scenarios" ? "active" : ""}`} onClick={() => setTab("scenarios")}>
            <I.Layers /> Scenarios (A–D) &amp; Truth Table
          </button>
          <button className={`tab-btn ${tab === "setup" ? "active" : ""}`} onClick={() => setTab("setup")}>
            <I.Settings /> Create &amp; Configure Wallet
          </button>
          <div style={{ flex: 1 }} />
          <button className="btn btn-outline btn-sm" onClick={exportEvidenceJson}>
            Export Evidence JSON
          </button>
        </div>

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* TAB 1: EXECUTION INSPECTOR                                          */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {tab === "inspector" && (
          <>
            {!snapshot && (
              <div className="banner banner-info">
                <span>
                  Enter an existing <strong>GuardedWallet</strong> address above (or switch to{" "}
                  <button className="chip active" onClick={() => setTab("setup")}>Create &amp; Configure Wallet</button>{" "}
                  to deploy one via GuardFactory). Circuit #39 truth-table verification is already live in the Scenarios tab.
                </span>
              </div>
            )}

            {/* Stats Row */}
            <div className="stats-row-4">
              <div className="stat-card">
                <div className="stat-label">Per-Tx Limit</div>
                <div className="stat-value accent">
                  {snapshot ? (snapshot.caps.set ? `${fmt(snapshot.caps.perTxCap, decimals)} ${snapshot.token.symbol}` : "No Caps Set") : "—"}
                </div>
                <div className="stat-sub">Bit 1: amount ≤ perTxCap</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Spent (25-Bucket Window) / Daily Cap</div>
                <div className="stat-value green">
                  {snapshot ? `${fmt(snapshot.spent24h, decimals)} / ${fmt(snapshot.caps.dailyCap, decimals)} ${snapshot.token.symbol}` : "—"}
                </div>
                <div className="stat-sub">25 hourly buckets (~24–25h rolling)</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">GuardedWallet Balance</div>
                <div className="stat-value yellow">
                  {snapshot ? `${fmt(snapshot.token.walletBalance, decimals)} ${snapshot.token.symbol}` : "—"}
                </div>
                <div className="stat-sub">Token decimals: {snapshot ? snapshot.token.decimals : "—"}</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Oldest Bucket Drop Time</div>
                <div className="stat-value" style={{ fontSize: 14, marginTop: 4 }}>{resetDateText}</div>
                <div className="stat-sub">windowResetsAt(token)</div>
              </div>
            </div>

            <div className="grid-2">
              {/* Left: GuardedWallet Role & Circuit Linkage */}
              <div className="card" style={{ display: "flex", flexDirection: "column", gap: 11 }}>
                <div className="card-title"><I.Settings /> On-Chain Wallet &amp; Circuit Linkage</div>
                <InfoRow label="Active Circuit" value={`Cerebr #${snapshot ? snapshot.policyCircuit.toString() : CIRCUIT_ID.toString()} (3-input AND)`} badge="pill-blue" />
                <InfoRow label="Processor" value={short(snapshot?.circuits || PROCESSOR)} mono href={`${EXPLORER_ADR}${snapshot?.circuits || PROCESSOR}`} />
                <InfoRow label="GuardFactory" value={short(FACTORY)} mono href={`${EXPLORER_ADR}${FACTORY}`} />
                <InfoRow label="GuardedWallet" value={snapshot ? short(snapshot.address) : "not selected"} mono href={snapshot ? `${EXPLORER_ADR}${snapshot.address}` : undefined} />
                <InfoRow label="Owner" value={snapshot ? short(snapshot.owner) : "—"} mono />
                <InfoRow label="Operator (Agent)" value={snapshot ? short(snapshot.operator) : "—"} mono />
                <InfoRow label="Your Role" value={roleLabel} badge={isOperator ? "pill-green" : isOwner ? "pill-blue" : "pill-yellow"} />
                <InfoRow
                  label="Factory → Processor"
                  value={circuitMeta?.factoryMatchesProcessor ? "Verified Match" : "Checking…"}
                  badge={circuitMeta?.factoryMatchesProcessor ? "pill-green" : "pill-yellow"}
                />
              </div>

              {/* Right: Preview vs Authoritative Execution */}
              <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div className="card-title"><I.Zap /> Transaction Evaluation &amp; Execution</div>

                <div className="field">
                  <label>Recipient Address (to)</label>
                  <input
                    className="mono"
                    placeholder="0x…"
                    value={recipient}
                    onChange={(e) => setRecipient(e.target.value.trim())}
                  />
                </div>
                <div className="field">
                  <label>Transfer Amount ({snapshot?.token.symbol ?? "token"})</label>
                  <input
                    placeholder="0.50"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                  />
                </div>

                {/* 3-Bit Simulation Preview */}
                {preview ? (
                  <>
                    <div className="checks-grid-4">
                      <CheckTile label="Bit 0 · Recipient Allowed" ok={preview.recipientOk} />
                      <CheckTile label="Bit 1 · Per-Tx Cap" ok={preview.perTxOk} />
                      <CheckTile label="Bit 2 · 25-Bucket Daily Cap" ok={preview.dailyOk} />
                      <CheckTile label="Wallet balance ≥ amount" ok={balanceOk} />
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, gap: 8, flexWrap: "wrap" }}>
                      <span style={{ color: "var(--muted)" }}>
                        Packed Input: <code className="mono">{preview.vecHex}</code> · Circuit #39 <code>eval()</code>:{" "}
                        <code className="mono">{preview.circuitVerdictHex}</code>
                      </span>
                      <span className={`pill ${preview.overallAllowed ? "pill-green" : "pill-red"}`}>
                        {preview.overallAllowed ? "1 · ALLOW (Preview)" : "0 · REJECT (Preview)"}
                      </span>
                    </div>
                    {!balanceOk && (
                      <div className="banner banner-warn" style={{ fontSize: 11.5 }}>
                        The policy may approve, but the GuardedWallet balance is below the transfer amount. The token transfer would revert. Fund the wallet first.
                      </div>
                    )}
                  </>
                ) : (
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>
                    Select a GuardedWallet and enter a valid recipient address to compute live on-chain <code>previewInputs()</code> + <code>eval(39, inputs)</code>.
                  </div>
                )}

                <div className="banner banner-warn" style={{ fontSize: 11.5 }}>
                  <span>
                    <strong>Preview vs Authoritative Decision:</strong> Above is a read-only simulation. Only{" "}
                    <code>GuardedWallet.spend()</code> emits authoritative <code>Spent</code> / <code>Blocked</code> events (blocked spends return <code>false</code> without reverting).
                  </span>
                </div>

                {!isOperator && snapshot && (
                  <div style={{ fontSize: 11.5, color: "var(--yellow)" }}>
                    Note: Connected wallet is not the designated <code>operator</code> ({short(snapshot.operator)}). Calling <code>spend()</code> from another address reverts <code>NotOperator()</code>.
                  </div>
                )}

                <button
                  className="btn btn-primary btn-full"
                  disabled={!snapshot || !isAddress(recipient) || Boolean(busy)}
                  onClick={handleInspectorSpend}
                >
                  <I.Zap /> Execute GuardedWallet.spend()
                </button>

                {lastOutcome && (
                  <div className={`banner ${lastOutcome.item?.kind === "Spent" ? "banner-ok" : "banner-warn"}`}>
                    <div style={{ display: "flex", flexDirection: "column", gap: 4, width: "100%" }}>
                      <div>
                        <strong>Authoritative On-Chain Outcome:</strong>{" "}
                        {lastOutcome.item ? lastOutcome.item.kind.toUpperCase() : "Mined"}
                        {lastOutcome.item && ` (inputs=${lastOutcome.item.inputs}${lastOutcome.item.verdict ? `, verdict=${lastOutcome.item.verdict}` : ""})`}
                      </div>
                      <a className="tx-link mono" href={`${EXPLORER_TX}${lastOutcome.txHash}`} target="_blank" rel="noreferrer">
                        {short(lastOutcome.txHash, 10, 8)} <I.Link />
                      </a>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Transaction Evidence Verifier */}
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="card-title"><I.Search /> Transaction Evidence Verifier</div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>
                Paste any transaction hash. The console reads the receipt and decodes the authoritative <code>Spent</code> or{" "}
                <code>Blocked</code> event emitted by a <code>GuardedWallet</code> — including wallets that are not selected above.
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input
                  className="mono"
                  style={{ flex: 1, minWidth: 280 }}
                  placeholder="0x… transaction hash"
                  value={inspectHash}
                  onChange={(e) => setInspectHash(e.target.value.trim())}
                />
                <button className="btn btn-primary" disabled={Boolean(busy)} onClick={() => inspectTransaction()}>
                  <I.Search /> Verify Receipt
                </button>
              </div>
              <div className="chip-row">
                <span style={{ fontSize: 11, color: "var(--muted)" }}>Cerebr reference evidence (read-only):</span>
                <button
                  className="chip"
                  onClick={() => { setInspectHash(CEREBR_REFERENCE.allowedTx); inspectTransaction(CEREBR_REFERENCE.allowedTx); }}
                >
                  Allowed spend
                </button>
                <button
                  className="chip"
                  onClick={() => { setInspectHash(CEREBR_REFERENCE.blockedTx); inspectTransaction(CEREBR_REFERENCE.blockedTx); }}
                >
                  Blocked spend
                </button>
              </div>

              {inspectState?.error && (
                <div className="banner banner-error" style={{ fontSize: 12 }}>{inspectState.error}</div>
              )}

              {inspectState?.events.map((ev, idx) => (
                <div key={`${ev.txHash}-${idx}`} className="inspect-result">
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span className={`pill ${ev.kind === "Spent" ? "pill-green" : "pill-red"}`}>{ev.kind.toUpperCase()}</span>
                    <span className="mono" style={{ fontSize: 12 }}>{short(ev.wallet)}</span>
                    <span style={{ fontSize: 12, color: "var(--muted)" }}>
                      {fmt(ev.amount, inspectState.token?.decimals ?? decimals)} {inspectState.token?.symbol ?? ""}
                    </span>
                    <a className="tx-link mono" style={{ fontSize: 11 }} href={`${EXPLORER_TX}${ev.txHash}`} target="_blank" rel="noreferrer">
                      {short(ev.txHash, 8, 6)} <I.Link />
                    </a>
                  </div>
                  <div className="mono" style={{ fontSize: 11.5, color: "var(--muted)", display: "flex", gap: 14, flexWrap: "wrap" }}>
                    <span>to={short(ev.to)}</span>
                    <span>inputs={ev.inputs}</span>
                    <span>verdict={ev.verdict ?? "0x01"}</span>
                    <span>block={ev.blockNumber.toString()}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Event Evidence Feed */}
            <div className="card">
              <div className="card-title">
                <I.Activity /> Authoritative On-Chain Event Evidence (Spent / Blocked)
                <span style={{ marginLeft: "auto", fontSize: 11, fontWeight: 400 }}>last 360 blocks · chunked</span>
              </div>
              {events.length > 0 ? (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Outcome</th>
                        <th>Recipient</th>
                        <th>Amount</th>
                        <th>Inputs</th>
                        <th>Verdict</th>
                        <th>Block</th>
                        <th>Explorer</th>
                      </tr>
                    </thead>
                    <tbody>
                      {events.map((ev, i) => (
                        <tr key={`${ev.txHash}-${i}`}>
                          <td>
                            <span className={`pill ${ev.kind === "Spent" ? "pill-green" : "pill-red"}`}>
                              {ev.kind.toUpperCase()}
                            </span>
                          </td>
                          <td className="mono">{short(ev.to)}</td>
                          <td>{fmt(ev.amount, decimals)} {snapshot?.token.symbol ?? ""}</td>
                          <td className="mono">{ev.inputs}</td>
                          <td className="mono">{ev.verdict ?? "0x01"}</td>
                          <td>{ev.blockNumber.toString()}</td>
                          <td>
                            <a className="tx-link mono" href={`${EXPLORER_TX}${ev.txHash}`} target="_blank" rel="noreferrer">
                              {short(ev.txHash, 8, 6)} <I.Link />
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div style={{ color: "var(--muted)", fontSize: 12.5 }}>
                  No <code>Spent</code> or <code>Blocked</code> events found in the last 360 blocks for this wallet.
                </div>
              )}
            </div>
          </>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* TAB 2: SCENARIO SUITE & TRUTH TABLE                                 */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {tab === "scenarios" && (
          <>
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div className="card-title"><I.Shield /> Live Agent Spending Suite (Tests A–D)</div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>
                Executes real <code>GuardedWallet.spend()</code> calls from the operator wallet. Each step records the on-chain
                preview (packed inputs + circuit verdict) before the transaction and the authoritative <code>Spent</code> /{" "}
                <code>Blocked</code> event after it. Blocked spends are mined transactions, not reverts.
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>Approved Recipient (Tests A, C, D)</label>
                  <input className="mono" placeholder="0x…" value={approvedRecip} onChange={(e) => setApprovedRecip(e.target.value.trim())} />
                </div>
                <div className="field">
                  <label>Unapproved Recipient (Test B)</label>
                  <input className="mono" placeholder="0x…" value={unapprovedRecip} onChange={(e) => setUnapprovedRecip(e.target.value.trim())} />
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <button
                  className="btn btn-primary"
                  disabled={!snapshot || !isOperator || suite.running || Boolean(busy)}
                  onClick={runFullSuite}
                >
                  {suite.running ? <span className="spinner" /> : <I.Zap />} Run Full Policy Suite
                </button>
                <button className="btn btn-outline btn-sm" onClick={() => setTab("setup")}>
                  Configure allowlist &amp; caps
                </button>
                <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                  Operator: {snapshot ? short(snapshot.operator) : "—"} · about 5–7 wallet confirmations
                </span>
              </div>

              {snapshot && !isOperator && (
                <div className="banner banner-warn" style={{ fontSize: 12 }}>
                  Connect the operator wallet <code>{short(snapshot.operator)}</code> to run the suite. The owner wallet can
                  configure the guard but cannot call <code>spend()</code>.
                </div>
              )}

              {suite.summary && (
                <div className={`banner ${suite.summary.kind === "ok" ? "banner-ok" : suite.summary.kind === "warn" ? "banner-warn" : "banner-error"}`}>
                  {suite.summary.text}
                </div>
              )}

              {suite.steps.length > 0 && (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Step</th>
                        <th>Expected</th>
                        <th>Preview</th>
                        <th>Authoritative event</th>
                        <th>Match</th>
                        <th>Evidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {suite.steps.map((step) => (
                        <tr key={step.id}>
                          <td>
                            <div style={{ fontWeight: 600 }}>{step.label}</div>
                            <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                              {step.amount} → {short(step.to)}
                            </div>
                          </td>
                          <td>
                            <span className={`pill ${step.expected === "Spent" ? "pill-green" : "pill-yellow"}`}>{step.expected}</span>
                          </td>
                          <td className="mono" style={{ fontSize: 11.5 }}>
                            {step.preview
                              ? `${step.preview.overallAllowed ? "ALLOW" : "REJECT"} · ${step.preview.vecHex} → ${step.preview.circuitVerdictHex}`
                              : "—"}
                          </td>
                          <td>
                            {step.actual ? (
                              <span className={`pill ${step.actual.kind === "Spent" ? "pill-green" : "pill-red"}`}>
                                {step.actual.kind}
                              </span>
                            ) : step.error ? (
                              <span style={{ fontSize: 11.5, color: "var(--red)" }}>{step.error}</span>
                            ) : (
                              "pending"
                            )}
                          </td>
                          <td>
                            <span className={`pill ${step.passed ? "pill-green" : "pill-red"}`}>
                              {step.passed ? "PASS" : "FAIL"}
                            </span>
                            {step.previewMatched === false && (
                              <div style={{ fontSize: 10.5, color: "var(--yellow)", marginTop: 3 }}>preview mismatch</div>
                            )}
                          </td>
                          <td>
                            {step.txHash ? (
                              <a className="tx-link mono" href={`${EXPLORER_TX}${step.txHash}`} target="_blank" rel="noreferrer">
                                {short(step.txHash, 8, 6)} <I.Link />
                              </a>
                            ) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="grid-2">
                {scenarioDefs.map((s) => {
                  const r = scenarios[s.id];
                  return (
                    <div key={s.id} className="scenario-card">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <strong>{s.label}</strong>
                        <span className={`pill ${s.expected === "Spent" ? "pill-green" : "pill-yellow"}`}>
                          Expect: {s.expected}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: "var(--muted)" }}>{s.desc}</div>
                      <div style={{ fontSize: 12 }} className="mono">
                        to={s.to ? short(s.to) : "unset"} · amount={s.amount} {snapshot?.token.symbol ?? "USDT"}
                      </div>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button className="btn btn-outline btn-sm" disabled={!snapshot || !isAddress(s.to)} onClick={() => previewScenario(s)}>
                          <I.Search /> Preview On-Chain
                        </button>
                      </div>
                      {r?.preview && (
                        <div style={{ fontSize: 12, color: "var(--muted)" }}>
                          Preview: inputs=<code className="mono">{r.preview.vecHex}</code> · circuit eval=<code className="mono">{r.preview.circuitVerdictHex}</code>{" "}
                          ({r.preview.overallAllowed ? "ALLOW" : "REJECT"})
                        </div>
                      )}
                      {r?.error && <div className="banner banner-error" style={{ padding: "6px 10px", fontSize: 12 }}>{r.error}</div>}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 8-Row Truth Table Explorer */}
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                <div className="card-title" style={{ marginBottom: 0 }}>
                  <I.Layers /> Circuit #39 Exhaustive On-Chain Truth Table
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className={`pill ${truthTableOk ? "pill-green" : "pill-red"}`}>
                    {truthTableOk ? "8/8 VERIFIED" : "MISMATCH"}
                  </span>
                  <button className="btn btn-outline btn-sm" onClick={loadCircuit}>
                    <I.Refresh /> Re-Verify All 8 On-Chain
                  </button>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Input Byte</th>
                      <th>Bit 0 (Recipient)</th>
                      <th>Bit 1 (Per-Tx Cap)</th>
                      <th>Bit 2 (Daily Cap)</th>
                      <th>Raw eval() Output</th>
                      <th>Expected (AND)</th>
                      <th>Match</th>
                    </tr>
                  </thead>
                  <tbody>
                    {truthRows.map((row) => {
                      const expectedAllow = row.vec === 7;
                      const matched = row.allowed === expectedAllow;
                      return (
                        <tr key={row.vec} className={preview?.vecHex === row.vecHex ? "row-highlight" : ""}>
                          <td className="mono">{row.vecHex}</td>
                          <td>{row.recipientOk ? "1 (PASS)" : "0 (FAIL)"}</td>
                          <td>{row.perTxOk ? "1 (PASS)" : "0 (FAIL)"}</td>
                          <td>{row.dailyOk ? "1 (PASS)" : "0 (FAIL)"}</td>
                          <td className="mono">{row.rawVerdict}</td>
                          <td>
                            <span className={`pill ${expectedAllow ? "pill-green" : "pill-red"}`}>
                              {expectedAllow ? "ALLOW (1)" : "REJECT (0)"}
                            </span>
                          </td>
                          <td>
                            <span className={`pill ${matched ? "pill-green" : "pill-red"}`}>{matched ? "PASS" : "FAIL"}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {circuitMeta && (
                <div style={{ fontSize: 11.5, color: "var(--muted)" }} className="mono">
                  circuitInfo(39) = ({circuitMeta.nIn} in, {circuitMeta.nOut} out, {circuitMeta.nState} state, {circuitMeta.gateCount} elements) · netlist: {short(circuitMeta.netlistHex, 26, 16)}
                </div>
              )}
            </div>
          </>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* TAB 3: CREATE & CONFIGURE WALLET (STEPS 4 & 5)                      */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {tab === "setup" && (
          <div className="grid-2">
            {/* Step 4: GuardFactory.create() */}
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div className="card-title"><I.Layers /> Step 4 · Create GuardedWallet via GuardFactory</div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>
                Deploys a new <code>GuardedWallet</code> instance owned by your connected wallet, bound to Cerebr Circuit <code>#39</code>.
                Token decimals are queried dynamically on-chain before encoding caps.
              </div>
              <div className="field">
                <label>Operator / Agent Wallet Address (separate from Owner)</label>
                <input className="mono" placeholder="0x…" value={newOperator} onChange={(e) => setNewOperator(e.target.value.trim())} />
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>Per-Tx Cap (token units)</label>
                  <input value={newPerTx} onChange={(e) => setNewPerTx(e.target.value)} />
                </div>
                <div className="field">
                  <label>Daily Cap (token units)</label>
                  <input value={newDaily} onChange={(e) => setNewDaily(e.target.value)} />
                </div>
              </div>
              <button className="btn btn-primary btn-full" disabled={Boolean(busy)} onClick={handleCreateWallet}>
                Deploy GuardedWallet (GuardFactory.create)
              </button>
            </div>

            {/* Step 5: Allowlist, Caps, Funding */}
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div className="card-title"><I.Settings /> Step 5 · Configure Allowlist &amp; Fund Wallet</div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>
                Allowlist and cap writes are <code>onlyOwner</code>. Connect the wallet that created the guard.
                Funding is a direct ERC-20 transfer to the GuardedWallet address; no approval is needed.
              </div>
              {snapshot && !isOwner && (
                <div className="banner banner-warn" style={{ fontSize: 12 }}>
                  Connected wallet is not this guard's owner (<code>{short(snapshot.owner)}</code>). Owner-only writes will revert.
                </div>
              )}
              <div className="field">
                <label>Recipient Address to Allow / Revoke</label>
                <input className="mono" placeholder="0x…" value={allowTarget} onChange={(e) => setAllowTarget(e.target.value.trim())} />
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="btn btn-primary btn-sm" disabled={!isOwner || !isAddress(allowTarget) || Boolean(busy)} onClick={() => handleSetAllowed(true)}>
                  setAllowed(true)
                </button>
                <button className="btn btn-outline btn-sm" disabled={!isOwner || !isAddress(allowTarget) || Boolean(busy)} onClick={() => handleSetAllowed(false)}>
                  setAllowed(false)
                </button>
                <button className="btn btn-outline btn-sm" disabled={!isOwner || Boolean(busy)} onClick={handleSetCaps}>
                  Update Caps ({newPerTx}/{newDaily})
                </button>
              </div>
              <div className="field">
                <label>Fund GuardedWallet with {snapshot?.token.symbol ?? "the selected ERC-20"} (use test-sized funds)</label>
                <div style={{ display: "flex", gap: 8 }}>
                  <input value={fundAmt} onChange={(e) => setFundAmt(e.target.value)} />
                  <button className="btn btn-outline" disabled={!isAddress(walletAddr) || Boolean(busy)} onClick={handleFundWallet}>
                    Send to Wallet
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── Attribution & Scope Card ── */}
        <div className="card" style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 6 }}>
          <div className="card-title" style={{ marginBottom: 4 }}>Infrastructure Attribution &amp; Scope</div>
          <div>
            <strong>Third-Party TapeOut Infrastructure:</strong> Policy enforcement uses{" "}
            <a className="tx-link" href="https://github.com/NetLayerLabs/Cerebr" target="_blank" rel="noreferrer">NetLayer Labs · Cerebr</a>{" "}
            TapeOut Processor (<code className="mono">{PROCESSOR}</code>), Circuit <code>#{CIRCUIT_ID.toString()}</code>, and{" "}
            <code>GuardFactory</code> (<code className="mono">{FACTORY}</code>) on X Layer Mainnet (196).
          </div>
          <div>
            <strong>Scope &amp; Caveats:</strong> Supports controlled ERC-20 transfers using a 25-hourly-bucket (~24–25h) rolling daily limit. Does not perform arbitrary DEX swaps or general contract execution; third-party guard contracts are unaudited, so use test-sized funds.
          </div>
        </div>
      </main>

      <footer className="footer">
        <span>PolicyProof · Developer Testing &amp; Verification Console</span>
        <span>X Layer (196) · TapeOut Circuit #39 (Cerebr) · ERC-20 Guardrail</span>
      </footer>
    </div>
  );
}

function CheckTile({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className={`check-item ${ok ? "pass" : "fail"}`}>
      <div className="check-label">{label}</div>
      <div className={`check-badge ${ok ? "pass" : "fail"}`}>
        {ok ? <I.Check /> : <I.X />} {ok ? "PASS" : "FAIL"}
      </div>
    </div>
  );
}

function InfoRow({
  label, value, mono, badge, href,
}: { label: string; value: string; mono?: boolean; badge?: string; href?: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12.5, gap: 10 }}>
      <span style={{ color: "var(--muted)" }}>{label}</span>
      {badge ? (
        <span className={`pill ${badge}`}>{value}</span>
      ) : href ? (
        <a className={`tx-link ${mono ? "mono" : ""}`} href={href} target="_blank" rel="noreferrer">
          {value} <I.Link />
        </a>
      ) : (
        <span className={mono ? "mono" : ""}>{value}</span>
      )}
    </div>
  );
}
