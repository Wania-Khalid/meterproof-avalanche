import { createPublicClient, fallback, http, parseAbi } from "viem";
import { avalancheFuji } from "viem/chains";

export const chain = avalancheFuji;

export const ZERO = "0x0000000000000000000000000000000000000000";

/** Address from .env.local, or (if empty) the one saved after deploying from the app. */
export function getContractAddress(): `0x${string}` {
  const env = process.env.NEXT_PUBLIC_CONTRACT_ADDRESS;
  if (env && env.startsWith("0x") && env.length === 42) return env as `0x${string}`;
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem("meterproof_address");
      if (saved) return saved as `0x${string}`;
    } catch {}
  }
  return ZERO as `0x${string}`;
}

export function saveContractAddress(a: string) {
  try {
    window.localStorage.setItem("meterproof_address", a);
  } catch {}
}

export const EXPLORER = "https://testnet.snowtrace.io";

export const publicClient = createPublicClient({ chain, transport: http() });

// Must match contracts/MeterProof.sol exactly.
export const abi = parseAbi([
  "constructor(bool _demoMode)",
  "struct Reading { uint64 meterValue; uint64 takenAt; uint64 lockedAt; bytes32 photoHash; }",
  "struct BillResult { uint256 billingDays; uint256 billedUnits; uint256 fairUnits; uint256 actualUnits; bool actualKnown; uint256 billedCost; uint256 fairCost; uint256 overcharge; bool lateReading; bool unitMismatch; bool lostProtected; }",
  "struct Flag { address consumer; string meterNumber; string disco; string area; uint64 cycleStart; uint64 billReadingDate; uint32 billingDays; uint32 billedUnits; uint32 fairUnits; uint32 actualUnits; uint256 overcharge; uint64 flaggedAt; }",
  "function demoMode() view returns (bool)",
  "function meterNumberOf(address) view returns (string)",
  "function registerMeter(string meterNumber)",
  "function addReading(uint64 meterValue, uint64 takenAt, bytes32 photoHash)",
  "function addReadingsBatch(uint64[] meterValues, uint64[] takenAts, bytes32[] photoHashes)",
  "function getReadings(address user) view returns (Reading[])",
  "function previewBill(address user, uint64 cycleStart, uint64 billReadingDate, uint32 billedUnits) view returns (BillResult)",
  "function checkBill(string disco, string area, uint64 cycleStart, uint64 billReadingDate, uint32 billedUnits) returns (BillResult)",
  "function getFlags() view returns (Flag[])",
  "function getDiscoStats() view returns (string[] names, uint256[] flagCounts, uint256[] totalOvercharge)",
]);

export type Reading = {
  meterValue: bigint;
  takenAt: bigint;
  lockedAt: bigint;
  photoHash: `0x${string}`;
};

export type BillResult = {
  billingDays: bigint;
  billedUnits: bigint;
  fairUnits: bigint;
  actualUnits: bigint;
  actualKnown: boolean;
  billedCost: bigint;
  fairCost: bigint;
  overcharge: bigint;
  lateReading: boolean;
  unitMismatch: boolean;
  lostProtected: boolean;
};

export type Flag = {
  consumer: `0x${string}`;
  meterNumber: string;
  disco: string;
  area: string;
  cycleStart: bigint;
  billReadingDate: bigint;
  billingDays: number;
  billedUnits: number;
  fairUnits: number;
  actualUnits: number;
  overcharge: bigint;
  flaggedAt: bigint;
};

export const DISCOS = ["LESCO", "IESCO", "FESCO", "GEPCO", "MEPCO", "PESCO", "HESCO", "SEPCO", "QESCO", "TESCO", "K-Electric"];

/** SHA-256 of a file, as a bytes32 hex string. The photo never leaves the device. */
export async function hashFile(file: File): Promise<`0x${string}`> {
  const buf = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return toHex(new Uint8Array(buf));
}

export function randomHash(): `0x${string}` {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

function toHex(bytes: Uint8Array): `0x${string}` {
  return ("0x" + Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("")) as `0x${string}`;
}

export const DAY = 86400;

/** Local midnight of a yyyy-mm-dd string, in unix seconds. */
export function dateToSeconds(yyyyMmDd: string): number {
  return Math.floor(new Date(yyyyMmDd + "T00:00:00").getTime() / 1000);
}

export function secondsToDate(s: number | bigint): string {
  const d = new Date(Number(s) * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function rupees(paisa: bigint): string {
  return "Rs " + (Number(paisa) / 100).toLocaleString("en-PK", { maximumFractionDigits: 0 });
}

export function shortAddr(a: string): string {
  return a.slice(0, 6) + "…" + a.slice(-4);
}

/** Camera's own "photo taken" time (EXIF DateTimeOriginal) from a JPEG, in ms. Null if missing. */
export async function photoTakenAt(f: File): Promise<number | null> {
  try {
    const v = new DataView(await f.slice(0, 262144).arrayBuffer());
    if (v.getUint16(0) !== 0xffd8) return null;
    let o = 2;
    while (o + 4 < v.byteLength) {
      const mk = v.getUint16(o), len = v.getUint16(o + 2);
      if (mk === 0xffe1 && v.getUint32(o + 4) === 0x45786966) {
        const t = o + 10, le = v.getUint16(t) === 0x4949;
        const u16 = (x: number) => v.getUint16(x, le), u32 = (x: number) => v.getUint32(x, le);
        const readIfd = (ifd: number, want: number[]) => {
          const n = u16(t + ifd), out: Record<number, any> = {};
          for (let i = 0; i < n; i++) {
            const e = t + ifd + 2 + i * 12, tag = u16(e);
            if (!want.includes(tag)) continue;
            const type = u16(e + 2), cnt = u32(e + 4);
            if (type === 2) {
              const at = cnt > 4 ? t + u32(e + 8) : e + 8;
              let str = "";
              for (let k = 0; k < cnt - 1; k++) str += String.fromCharCode(v.getUint8(at + k));
              out[tag] = str;
            } else out[tag] = u32(e + 8);
          }
          return out;
        };
        const ifd0 = readIfd(u32(t + 4), [0x0132, 0x8769]);
        let ds: string | null = null;
        if (ifd0[0x8769]) { const ex = readIfd(ifd0[0x8769], [0x9003, 0x9004]); ds = ex[0x9003] || ex[0x9004]; }
        ds = ds || ifd0[0x0132];
        if (!ds) return null;
        const m = ds.match(/(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
        return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : null;
      }
      if ((mk & 0xff00) !== 0xff00) break;
      o += 2 + len;
    }
  } catch {}
  return null;
}
