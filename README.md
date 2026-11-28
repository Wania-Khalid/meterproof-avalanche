# ⚡ MeterProof

**Your meter, your proof.** Consumers lock their own electricity meter readings on Avalanche, and a smart contract checks DISCO bills against public billing rules that nobody can secretly change.

> Tariff rates in the contract are **sample values** for the demo, not real NEPRA rates.

**Deployed on Avalanche Fuji:** [`0xA252651C4bEb93287C4e2E2daB7334A953CcD700`](https://testnet.snowtrace.io/address/0xA252651C4bEb93287C4e2E2daB7334A953CcD700)

```
meterproof/
├── contracts/MeterProof.sol   ← deploy this with Remix
└── app/                        ← Next.js + viem web app
```

---

## Setup (about 20 minutes)

### 1. Wallet + free test AVAX
1. Install **MetaMask** or **Core** wallet in your browser.
2. Get free test AVAX on **Avalanche Fuji** from the Fuji faucet in the Avalanche Builder Console (search "Avalanche Fuji faucet").

### 2. Deploy the contract

**Easiest (recommended): deploy from the app.** Compile `MeterProof.sol` in Remix, then in the **Solidity compiler** tab click **Bytecode** (copy). Run the app (step 3, no `.env.local` needed), connect MetaMask on Avalanche Fuji, paste the bytecode and click **Deploy contract**. The app remembers the address.

**Or deploy with Remix** (only if Remix shows "Injected Provider – MetaMask"; Remix's WalletConnect does not support Fuji):
1. Open https://remix.ethereum.org and create `MeterProof.sol`. Paste in `contracts/MeterProof.sol`.
2. **Solidity compiler** tab: version `0.8.24` or newer. Click **Compile**.
3. **Deploy & run** tab:
   - Environment: **Injected Provider – MetaMask** (wallet set to Avalanche Fuji).
   - Constructor argument `_demoMode`: **true** (lets you load 40 days of sample history).
   - Click **Deploy** and confirm.
4. Copy the deployed contract address.

> Production would deploy with `_demoMode = false`. Then a reading must be locked within 10 minutes of the photo, so nobody can backdate it.

### 3. Run the app
```bash
cd app
npm install
cp .env.local.example .env.local     # paste your contract address inside
npm run dev
```
Open http://localhost:3000

---

## Demo script (2 minutes)

1. **Connect wallet → Register meter** (e.g. `LESCO-1234567`).
2. **Snap a meter photo** (any meter photo works) → type the units → **Lock reading on Avalanche**. Click "View on explorer" to show it's on-chain.
3. Click **Load demo readings** → 40 days of history in one transaction.
4. **Usage tab:** units per day, from on-chain data.
5. **Check bill tab → Fill demo bill → Check bill.** The contract finds:
   - ❌ Late reading: 38 days instead of 30
   - ❌ Units don't match: the bill says 258, the meter really moved 240
   - ❌ Slab jump: a correct bill is 190 units (protected), the bill pushed it above 200
   - **Overcharged about Rs 4,154** (sample tariff)
6. **Record this overcharge on Avalanche** → **Public dashboard** shows LESCO's total, read straight from the chain.

**Key line for judges:** "The billing rules are public code on Avalanche. Readings are signed by the consumer's own wallet and locked with a timestamp. Nobody can edit them afterwards: not the DISCO, not the consumer, not us."

---

## How it works

| Piece | What it does |
|---|---|
| `registerMeter` | Links your wallet to the meter number on your bill |
| `addReading` | Locks units + photo time + SHA-256 photo fingerprint (the photo stays on your phone) |
| `previewBill` / `checkBill` | Applies the rules: 30-day cycle, real vs billed units, slab jump, overcharge |
| `getDiscoStats` / `getFlags` | Public dashboard data |

**Fair amount** = cost of the correct 30-day units + an estimate for units used after day 30, which belong on the next bill.

## Hackathon scope
Built in a 3-hour hackathon, so automatic photo reading (OCR) is not included yet. Users type the meter reading, and the meter photo's fingerprint is locked on-chain with it, so any mismatch can be proven later. In the real-world version, the app will use OCR on the front end to read the units and meter ID directly from the photo, warn the user if the typed number doesn't match, and reject photos of a different meter.

## Next steps (say these if asked)
- OCR reads the units from the photo automatically
- Phone-number login and no gas fees (Account Abstraction)
- Meter number on the photo checked against the bill
- One-tap NEPRA complaint with on-chain evidence
- Real NEPRA tariff tables, plus gas and water bills
