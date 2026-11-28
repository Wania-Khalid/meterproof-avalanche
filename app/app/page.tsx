"use client";

import { useEffect, useMemo, useState } from "react";
import { createWalletClient, custom, type WalletClient } from "viem";
import {
  abi,
  chain,
  getContractAddress,
  saveContractAddress,
  ZERO,
  DAY,
  DISCOS,
  EXPLORER,
  publicClient,
  hashFile,
  photoTakenAt,
  dateToSeconds,
  secondsToDate,
  rupees,
  shortAddr,
  type BillResult,
  type Flag,
  type Reading,
} from "@/lib/meterproof";
import { buildDemoReadings, demoCycleStart, DEMO_BILL } from "@/lib/demoData";

type Tab = "meter" | "history" | "bill" | "dashboard";

export default function Home() {
  const [tab, setTab] = useState<Tab>("meter");
  const [wallet, setWallet] = useState<WalletClient | null>(null);
  const [account, setAccount] = useState<`0x${string}` | null>(null);
  const [status, setStatus] = useState<string>("");
  const [lastTx, setLastTx] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const [demoMode, setDemoMode] = useState<boolean | null>(null);
  const [meterNumber, setMeterNumber] = useState<string>("");
  const [meterInput, setMeterInput] = useState<string>("");
  const [readings, setReadings] = useState<Reading[]>([]);

  // ---------- wallet ----------
  async function connect() {
    const eth = (window as any).ethereum;
    if (!eth) {
      setStatus("Please install MetaMask or Core wallet.");
      return;
    }
    const wc = createWalletClient({ chain, transport: custom(eth) });
    const [addr] = await wc.requestAddresses();
    try {
      await wc.switchChain({ id: chain.id });
    } catch {
      await wc.addChain({ chain });
    }
    setWallet(wc);
    setAccount(addr);
  }

  async function send(functionName: string, args: any[], label: string) {
    if (!wallet || !account) {
      setStatus("Connect your wallet first.");
      return false;
    }
    setBusy(true);
    setStatus(`${label}: confirm in your wallet…`);
    try {
      const hash = await wallet.writeContract({
        address: getContractAddress(),
        abi,
        functionName: functionName as any,
        args: args as any,
        account,
        chain,
      });
      setStatus(`${label}: waiting for Avalanche…`);
      await publicClient.waitForTransactionReceipt({ hash });
      setLastTx(hash);
      setStatus(`${label}: locked on Avalanche ✅`);
      await refresh();
      return true;
    } catch (e: any) {
      setStatus(`${label} failed: ${e?.shortMessage || e?.message || e}`);
      return false;
    } finally {
      setBusy(false);
    }
  }

  // ---------- deploy from the app (no Remix wallet connection needed) ----------
  async function deploy(rawBytecode: string, demo: boolean) {
    if (!wallet || !account) {
      setStatus("Connect your wallet first.");
      return;
    }
    let code = rawBytecode.trim();
    // Remix's "Bytecode" copy button gives JSON: { "object": "6080..." , ... }
    try {
      const parsed = JSON.parse(code);
      if (parsed && typeof parsed.object === "string") code = parsed.object;
    } catch {}
    code = code.replace(/\s+/g, "").replace(/^"|"$/g, "");
    if (!code.startsWith("0x")) code = "0x" + code;
    if (!/^0x[0-9a-fA-F]+$/.test(code) || code.length < 100) {
      setStatus("That doesn't look like bytecode. In Remix: Solidity compiler tab → Bytecode (copy) at the bottom.");
      return;
    }
    setBusy(true);
    setStatus("Deploy: confirm in MetaMask…");
    try {
      const hash = await wallet.deployContract({
        abi,
        bytecode: code as `0x${string}`,
        args: [demo],
        account,
        chain,
      });
      setStatus("Deploy: waiting for Avalanche…");
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (!receipt.contractAddress) throw new Error("No contract address in receipt");
      saveContractAddress(receipt.contractAddress);
      setLastTx(hash);
      setHasContract(true);
      setStatus(`Deployed ✅ Contract: ${receipt.contractAddress}`);
      await refresh();
    } catch (e: any) {
      setStatus("Deploy failed: " + (e?.shortMessage || e?.message || e));
    } finally {
      setBusy(false);
    }
  }

  const [hasContract, setHasContract] = useState(false);
  useEffect(() => {
    setHasContract(getContractAddress() !== ZERO);
  }, []);

  // ---------- data ----------
  async function refresh() {
    if (getContractAddress() === ZERO) return;
    try {
      const dm = await publicClient.readContract({ address: getContractAddress(), abi, functionName: "demoMode" });
      setDemoMode(dm as boolean);
      if (!account) return;
      const mn = await publicClient.readContract({
        address: getContractAddress(),
        abi,
        functionName: "meterNumberOf",
        args: [account],
      });
      setMeterNumber(mn as string);
      const rs = await publicClient.readContract({
        address: getContractAddress(),
        abi,
        functionName: "getReadings",
        args: [account],
      });
      setReadings(rs as unknown as Reading[]);
    } catch (e: any) {
      setStatus("Could not read contract. Check NEXT_PUBLIC_CONTRACT_ADDRESS. " + (e?.shortMessage || ""));
    }
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account]);

  return (
    <main>
      <header>
        <div>
          <h1>⚡ MeterProof</h1>
          <p className="tag">Your meter, your proof. Readings nobody can change, on Avalanche.</p>
        </div>
        <div className="right">
          {account ? (
            <span className="pill">🟢 {shortAddr(account)}</span>
          ) : (
            <button onClick={connect}>Connect wallet</button>
          )}
        </div>
      </header>

      {demoMode && <div className="banner">Demo mode: sample data and sample tariff rates.</div>}

      {!hasContract && (
        <>
          {(status || lastTx) && <div className="status">{status}</div>}
          <DeployPanel account={account} busy={busy} onConnect={connect} onDeploy={deploy} />
        </>
      )}

      {hasContract && (
      <>
      <nav>
        {(
          [
            ["meter", "1. My meter"],
            ["history", "2. Usage"],
            ["bill", "3. Check bill"],
            ["dashboard", "4. Public dashboard"],
          ] as [Tab, string][]
        ).map(([t, label]) => (
          <button key={t} className={tab === t ? "active" : "ghost"} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
      </nav>

      {(status || lastTx) && (
        <div className="status">
          {status}
          {lastTx && (
            <>
              {" "}
              <a href={`${EXPLORER}/tx/${lastTx}`} target="_blank" rel="noreferrer">
                View on explorer ↗
              </a>
            </>
          )}
        </div>
      )}

      {tab === "meter" && (
        <MeterTab
          account={account}
          meterNumber={meterNumber}
          meterInput={meterInput}
          setMeterInput={setMeterInput}
          readings={readings}
          demoMode={!!demoMode}
          busy={busy}
          send={send}
        />
      )}
      {tab === "history" && <HistoryTab readings={readings} />}
      {tab === "bill" && <BillTab account={account} busy={busy} send={send} setStatus={setStatus} />}
      {tab === "dashboard" && <DashboardTab />}

      <footer>
        Contract:{" "}
        <a href={`${EXPLORER}/address/${getContractAddress()}`} target="_blank" rel="noreferrer">
          {shortAddr(getContractAddress())}
        </a>{" "}
        on Avalanche Fuji · Photos never leave your phone; only their fingerprint goes on-chain.
      </footer>
      </>
      )}
    </main>
  );
}

// =====================================================================
// 0. Deploy the contract straight from the app (shown until a contract exists)
// =====================================================================
function DeployPanel({ account, busy, onConnect, onDeploy }: any) {
  const [code, setCode] = useState("");
  const [demo, setDemo] = useState(true);
  return (
    <section className="card">
      <h2>🚀 Deploy MeterProof to Avalanche Fuji</h2>
      <ol className="muted steps">
        <li>In Remix, compile MeterProof.sol (green tick).</li>
        <li>
          In the <b>Solidity compiler</b> tab, scroll to the bottom and click <b>Bytecode</b> (copy icon).
        </li>
        <li>Paste it below, then click Deploy and confirm in MetaMask (on Avalanche Fuji).</li>
      </ol>
      {!account ? (
        <button onClick={onConnect}>Connect wallet</button>
      ) : (
        <>
          <textarea
            className="code"
            placeholder='Paste bytecode here (starts with 6080… or {"object": …})'
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <label className="check">
            <input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} /> Demo mode (allows 40
            days of sample history). Keep this ticked for the hackathon.
          </label>
          <div className="row">
            <button disabled={busy || !code} onClick={() => onDeploy(code, demo)}>
              Deploy contract
            </button>
          </div>
        </>
      )}
    </section>
  );
}

// =====================================================================
// 1. My meter: register + lock readings
// =====================================================================
function MeterTab({ account, meterNumber, meterInput, setMeterInput, readings, demoMode, busy, send }: any) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>("");
  const [units, setUnits] = useState<string>("");
  // Photo-age check, same as the live demo page.
  const [age, setAge] = useState<{ kind: "ok" | "bad"; text: string } | null>(null);
  const [pending, setPending] = useState<File | null>(null);

  function accept(f: File) {
    setFile(f);
    setPreview(URL.createObjectURL(f));
    setPending(null);
  }

  async function onPhoto(f: File | null) {
    if (!f) {
      setFile(null);
      setPreview("");
      setAge(null);
      setPending(null);
      return;
    }
    const cam = await photoTakenAt(f);
    const ageMin = cam ? (Date.now() - cam) / 60000 : null;
    const ago = (a: number) => (a < 120 ? Math.max(0, Math.round(a)) + " minutes" : Math.round(a / 60) + " hours");
    if (cam && ageMin! <= 10) {
      setAge({ kind: "ok", text: `✓ Fresh photo: taken ${ago(ageMin!)} ago (camera timestamp). Can be locked.` });
      accept(f);
      return;
    }
    const why = cam
      ? `This photo was taken ${ago(ageMin!)} ago (camera timestamp).`
      : "Can't verify when this photo was taken: it has no camera timestamp (screenshots, WhatsApp and edited images remove it).";
    setAge({
      kind: "bad",
      text: `⚠ ${why} MeterProof only locks photos taken in the last 10 minutes, so an old photo can't be used to backdate a reading.`,
    });
    setFile(null);
    setPreview("");
    setPending(f);
  }

  async function lockReading() {
    if (!file || !units) return;
    const hash = await hashFile(file);
    const takenAt = BigInt(Math.floor(Date.now() / 1000));
    const ok = await send("addReading", [BigInt(units), takenAt, hash], "Reading");
    if (ok) {
      onPhoto(null);
      setUnits("");
    }
  }

  async function loadDemo() {
    const d = buildDemoReadings();
    await send("addReadingsBatch", [d.values, d.times, d.hashes], "40 days of demo readings");
  }

  if (!account) return <section className="card">Connect your wallet to start.</section>;

  if (!meterNumber) {
    return (
      <section className="card">
        <h2>Register your meter</h2>
        <p className="muted">Enter the meter number printed on your meter and on your bill. Done once.</p>
        <div className="row">
          <input placeholder="e.g. LESCO-1234567" value={meterInput} onChange={(e) => setMeterInput(e.target.value)} />
          <button disabled={busy || !meterInput} onClick={() => send("registerMeter", [meterInput], "Meter")}>
            Register
          </button>
        </div>
      </section>
    );
  }

  return (
    <>
      <section className="card">
        <h2>📸 Snap your meter</h2>
        <p className="muted">
          Meter <b>{meterNumber}</b>. Take the photo at the start of your cycle and on day 30. The reading is locked
          the moment you save it.
        </p>
        <label className="upload">
          <input type="file" accept="image/*" capture="environment" onChange={(e) => onPhoto(e.target.files?.[0] || null)} />
          {preview ? <img src={preview} alt="meter" /> : <span>Tap to take a photo of your meter</span>}
        </label>
        <div className="row">
          <input
            type="number"
            placeholder="Units shown on meter, e.g. 10190"
            value={units}
            onChange={(e) => setUnits(e.target.value)}
          />
          <button disabled={busy || !file || !units} onClick={lockReading}>
            Lock reading on Avalanche
          </button>
        </div>
        {age && (
          <div className={`age ${age.kind}`}>
            {age.text}
            {age.kind === "bad" && pending && demoMode && (
              <div>
                <button
                  className="ghost"
                  onClick={() => {
                    setAge({ kind: "ok", text: "Demo override: photo accepted." });
                    accept(pending);
                  }}
                >
                  Use it anyway (demo only)
                </button>
              </div>
            )}
          </div>
        )}
        <p className="hint">Next version: the number is read from the photo automatically (OCR).</p>
      </section>

      {demoMode && readings.length === 0 && (
        <section className="card">
          <h2>Demo shortcut</h2>
          <p className="muted">Load 40 days of sample readings in one transaction.</p>
          <button disabled={busy} onClick={loadDemo}>
            Load demo readings
          </button>
        </section>
      )}

      <section className="card">
        <h2>Locked readings ({readings.length})</h2>
        <ReadingsTable readings={readings} />
      </section>
    </>
  );
}

function ReadingsTable({ readings }: { readings: Reading[] }) {
  if (!readings.length) return <p className="muted">No readings yet.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>Photo date</th>
          <th>Meter units</th>
          <th>Locked at</th>
          <th>Photo fingerprint</th>
        </tr>
      </thead>
      <tbody>
        {[...readings].reverse().map((r, i) => (
          <tr key={i}>
            <td>{secondsToDate(r.takenAt)}</td>
            <td>{r.meterValue.toString()}</td>
            <td>{new Date(Number(r.lockedAt) * 1000).toLocaleString()}</td>
            <td className="mono">{r.photoHash.slice(0, 10)}…</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// =====================================================================
// 2. Usage graph
// =====================================================================
function HistoryTab({ readings }: { readings: Reading[] }) {
  const bars = useMemo(() => {
    const out: { label: string; perDay: number }[] = [];
    for (let i = 0; i + 1 < readings.length; i++) {
      const a = readings[i];
      const b = readings[i + 1];
      const days = (Number(b.takenAt) - Number(a.takenAt)) / DAY;
      if (days <= 0) continue;
      out.push({ label: secondsToDate(b.takenAt).slice(5), perDay: Number(b.meterValue - a.meterValue) / days });
    }
    return out;
  }, [readings]);

  if (readings.length < 2) return <section className="card">Lock at least two readings to see your usage.</section>;

  const total = Number(readings[readings.length - 1].meterValue - readings[0].meterValue);
  const days = (Number(readings[readings.length - 1].takenAt) - Number(readings[0].takenAt)) / DAY;
  const max = Math.max(...bars.map((b) => b.perDay), 1);
  const W = 640;
  const H = 220;
  const bw = W / bars.length;

  return (
    <section className="card">
      <h2>Your real usage</h2>
      <div className="stats">
        <div>
          <b>{total}</b>
          <span>units in {Math.round(days)} days</span>
        </div>
        <div>
          <b>{(total / days).toFixed(1)}</b>
          <span>units per day</span>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H + 30}`} className="chart">
        {bars.map((b, i) => {
          const h = (b.perDay / max) * H;
          return (
            <g key={i}>
              <rect x={i * bw + 6} y={H - h} width={bw - 12} height={h} rx={4} />
              <text x={i * bw + bw / 2} y={H - h - 6} textAnchor="middle" className="val">
                {b.perDay.toFixed(1)}
              </text>
              <text x={i * bw + bw / 2} y={H + 18} textAnchor="middle">
                {b.label}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="hint">Units per day between your locked readings. Every bar comes from on-chain data.</p>
    </section>
  );
}

// =====================================================================
// 3. Check a bill: the contract applies the public billing rules
// =====================================================================
function BillTab({ account, busy, send, setStatus }: any) {
  const [disco, setDisco] = useState("LESCO");
  const [area, setArea] = useState("");
  const [start, setStart] = useState("");
  const [billDate, setBillDate] = useState("");
  const [billed, setBilled] = useState("");
  const [result, setResult] = useState<BillResult | null>(null);

  function fillDemo() {
    const s = demoCycleStart();
    setDisco(DEMO_BILL.disco);
    setArea(DEMO_BILL.area);
    setStart(secondsToDate(s));
    setBillDate(secondsToDate(s + DEMO_BILL.readingDay * DAY));
    setBilled(String(DEMO_BILL.billedUnits));
    setResult(null);
  }

  async function preview() {
    if (!account) return setStatus("Connect your wallet first.");
    try {
      const r = await publicClient.readContract({
        address: getContractAddress(),
        abi,
        functionName: "previewBill",
        args: [account, BigInt(dateToSeconds(start)), BigInt(dateToSeconds(billDate)), Number(billed)],
      });
      setResult(r as unknown as BillResult);
      setStatus("");
    } catch (e: any) {
      setResult(null);
      setStatus("Check failed: " + (e?.shortMessage || e?.message));
    }
  }

  async function flag() {
    await send(
      "checkBill",
      [disco, area, BigInt(dateToSeconds(start)), BigInt(dateToSeconds(billDate)), Number(billed)],
      "Bill flag"
    );
  }

  const ready = start && billDate && billed;

  return (
    <>
      <section className="card">
        <h2>🧾 Enter your DISCO bill</h2>
        <div className="grid">
          <label>
            DISCO
            <select value={disco} onChange={(e) => setDisco(e.target.value)}>
              {DISCOS.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <label>
            Area
            <input value={area} placeholder="e.g. Johar Town, Lahore" onChange={(e) => setArea(e.target.value)} />
          </label>
          <label>
            Previous reading date (cycle start)
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label>
            Reading date on this bill
            <input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} />
          </label>
          <label>
            Units on bill
            <input type="number" value={billed} onChange={(e) => setBilled(e.target.value)} />
          </label>
        </div>
        <div className="row">
          <button className="ghost" onClick={fillDemo}>
            Fill demo bill
          </button>
          <button disabled={!ready} onClick={preview}>
            Check bill
          </button>
        </div>
      </section>

      {result && <BillVerdict r={result} busy={busy} onFlag={flag} />}
    </>
  );
}

function BillVerdict({ r, busy, onFlag }: { r: BillResult; busy: boolean; onFlag: () => void }) {
  const bad = r.overcharge > 0n || r.unitMismatch;
  return (
    <section className={`card verdict ${bad ? "bad" : "good"}`}>
      <h2>{bad ? `⚠️ Overcharged ${rupees(r.overcharge)}` : "✅ This bill looks correct"}</h2>
      <div className="stats">
        <div>
          <b>{r.billingDays.toString()}</b>
          <span>days billed (rule: 30)</span>
        </div>
        <div>
          <b>{r.billedUnits.toString()}</b>
          <span>units on bill</span>
        </div>
        <div>
          <b>{r.fairUnits.toString()}</b>
          <span>units in a correct 30-day cycle</span>
        </div>
        <div>
          <b>{r.actualKnown ? r.actualUnits.toString() : "?"}</b>
          <span>units your meter really moved</span>
        </div>
      </div>
      <ul className="checks">
        <li className={r.lateReading ? "x" : "ok"}>
          {r.lateReading ? `Late reading: taken after ${r.billingDays} days instead of 30.` : "Reading taken on time."}
        </li>
        <li className={r.unitMismatch ? "x" : "ok"}>
          {r.unitMismatch
            ? `Units don't match: bill says ${r.billedUnits}, your locked readings show ${r.actualUnits}.`
            : "Billed units match your locked readings."}
        </li>
        <li className={r.lostProtected ? "x" : "ok"}>
          {r.lostProtected
            ? `Slab jump: a correct bill (${r.fairUnits} units) keeps you protected (≤200). This bill pushed you above 200.`
            : "No unfair slab jump."}
        </li>
      </ul>
      <p className="muted">
        Bill amount: <b>{rupees(r.billedCost)}</b> · Fair amount: <b>{rupees(r.fairCost)}</b> (includes extra-day units
        moved to your next bill). Sample tariff.
      </p>
      {bad && (
        <button disabled={busy} onClick={onFlag}>
          Record this overcharge on Avalanche
        </button>
      )}
    </section>
  );
}

// =====================================================================
// 4. Public dashboard: read straight from the chain, no wallet needed
// =====================================================================
function DashboardTab() {
  const [stats, setStats] = useState<{ name: string; count: bigint; total: bigint }[]>([]);
  const [flags, setFlags] = useState<Flag[]>([]);
  const [err, setErr] = useState("");

  async function load() {
    try {
      const [names, counts, totals] = (await publicClient.readContract({
        address: getContractAddress(),
        abi,
        functionName: "getDiscoStats",
      })) as unknown as [string[], bigint[], bigint[]];
      setStats(
        names
          .map((n, i) => ({ name: n, count: counts[i], total: totals[i] }))
          .sort((a, b) => Number(b.total - a.total))
      );
      const fs = (await publicClient.readContract({
        address: getContractAddress(),
        abi,
        functionName: "getFlags",
      })) as unknown as Flag[];
      setFlags([...fs].reverse());
      setErr("");
    } catch (e: any) {
      setErr("Could not load: " + (e?.shortMessage || e?.message));
    }
  }

  useEffect(() => {
    load();
  }, []);

  const grand = stats.reduce((s, x) => s + x.total, 0n);
  const grandCount = stats.reduce((s, x) => s + x.count, 0n);

  return (
    <>
      <section className="card">
        <div className="row between">
          <h2>📊 Overbilling, recorded on Avalanche</h2>
          <button className="ghost" onClick={load}>
            Refresh
          </button>
        </div>
        <p className="muted">Anyone can read this. Nobody (not even us) can delete or edit a record.</p>
        {err && <p className="error">{err}</p>}
        <div className="stats">
          <div>
            <b>{grandCount.toString()}</b>
            <span>bills flagged</span>
          </div>
          <div>
            <b>{rupees(grand)}</b>
            <span>total overcharged</span>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th>DISCO</th>
              <th>Flagged bills</th>
              <th>Total overcharged</th>
            </tr>
          </thead>
          <tbody>
            {stats.map((s) => (
              <tr key={s.name}>
                <td>{s.name}</td>
                <td>{s.count.toString()}</td>
                <td>{rupees(s.total)}</td>
              </tr>
            ))}
            {!stats.length && (
              <tr>
                <td colSpan={3} className="muted">
                  No flags yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>Latest flags</h2>
        <table>
          <thead>
            <tr>
              <th>DISCO</th>
              <th>Area</th>
              <th>Days</th>
              <th>Billed / fair units</th>
              <th>Overcharge</th>
              <th>Consumer</th>
            </tr>
          </thead>
          <tbody>
            {flags.slice(0, 20).map((f, i) => (
              <tr key={i}>
                <td>{f.disco}</td>
                <td>{f.area || "-"}</td>
                <td>{f.billingDays}</td>
                <td>
                  {f.billedUnits} / {f.fairUnits}
                </td>
                <td>{rupees(f.overcharge)}</td>
                <td className="mono">
                  <a href={`${EXPLORER}/address/${f.consumer}`} target="_blank" rel="noreferrer">
                    {shortAddr(f.consumer)}
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
