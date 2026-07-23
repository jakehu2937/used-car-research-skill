**English** | [简体中文](README.zh-CN.md)

# UCR/01 — Used Car Research

**A local-first Codex Skill and research cockpit for buying a used car with evidence, not guesswork.**

[![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-111111?style=flat-square&logo=nodedotjs)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-111111?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-111111?style=flat-square&logo=react)](https://react.dev/)
[![Local-first](https://img.shields.io/badge/data-local--first-ef3e2f?style=flat-square)](#privacy-by-default)

![UCR/01 inventory research cockpit](docs/screenshots/inventory.png)

UCR/01 brings live US used-car inventory, local comparison tools, defensible valuation, depreciation estimates, ownership evidence, and modification research into one focused workflow. It runs on your Mac, stores personal data locally, and blocks every paid automotive-data call until you approve its maximum estimated cost.

> Status: US-first working prototype. The China market contract is reserved, but no unauthorized Chinese marketplace is connected.

## Why this exists

Shopping sites are optimized to sell listings. UCR/01 is optimized to help a buyer make a decision:

- search once, then filter and sort the loaded inventory locally;
- compare asking price with original configured MSRP and a current equivalent new vehicle;
- estimate fair value from transparent comparable-vehicle rules;
- distinguish official defects, repeated owner reports, and isolated anecdotes;
- plan OEM and aftermarket upgrades with fitment, warranty, safety, EPA, and CARB evidence;
- see the maximum data fee before any MarketCheck call is made.

## What works today

- **Inventory search:** MarketCheck dealer, private-party, and auction inventory; 50 results per page and up to four pages.
- **Zero-call exploration:** 36 built-in demo listings exercise the complete product without an API key.
- **Local decision tools:** required-feature filtering, preferred-feature scoring, two-level custom sorting, favorites, and four-vehicle comparison.
- **Valuation:** VIN deduplication, MAD outlier removal, tiered comparables, similarity-squared weighting, weighted median, P25–P75 range, market percentile, and negotiation guidance.
- **Depreciation:** cross-sectional model curves plus a separate, honest local asking-price history for each VIN.
- **Used vs. new:** original configured MSRP, current equivalent new MSRP, incentives, taxes, fees, and estimated out-the-door price remain separate.
- **Ownership evidence:** free ECB USD/CNY reference rates and free NHTSA recall and complaint lookups.
- **Research briefs:** ready-to-copy Codex briefs for forums, long-term ownership, repairs, OEM pricing, and street-legal modification planning.
- **Privacy and cost control:** macOS Keychain for the API key, local SQLite for personal state, 24-hour query caching, and single-use cost approvals.

## Product tour

| Evidence-led valuation | Ownership research |
|---|---|
| ![Comparable valuation and depreciation](docs/screenshots/valuation.png) | ![Recall and ownership evidence](docs/screenshots/ownership.png) |

<p align="center">
  <img src="docs/screenshots/mobile.png" width="320" alt="Responsive UCR/01 mobile inventory view" />
</p>

## Product principles

1. **Unknown stays unknown.** Missing accident data never becomes “accident-free.”
2. **Evidence has a grade.** A forum post is a lead; repeated reports and official records carry more weight.
3. **Prices keep their meaning.** Asking price, MSRP, transaction price, predicted price, and out-the-door price are never blended.
4. **Paid calls are explicit.** Cache hits, sorting, valuation, comparison, and charting add no MarketCheck calls.
5. **Local data stays local.** Keys, favorites, searches, caches, reports, and SQLite files are excluded from Git.

## Cost model

MarketCheck Free is currently advertised as **$0/month plus data fees**. Its 500 monthly calls are a quota, not 500 free data calls. Public rates below are snapshots; your MarketCheck account and contract control the final bill.

| Call | Public rate | Default behavior |
|---|---:|---|
| Dealer inventory | $0.002 | One approved call loads up to 50 listings |
| Private-party inventory | $0.010 | Separate endpoint and approval |
| Auction inventory | $0.008 | Separate endpoint and approval |
| VIN History | $0.006/VIN | Local listing history is preferred first |
| NeoVIN | $0.080/VIN | Free sticker and OEM evidence are preferred |
| Price Premium | $0.090/VIN | Optional external valuation and comparables |
| Premium Plus | $0.130/VIN | Build, valuation, and comparables in one call |

See [the maintained cost snapshot](references/COSTS.md) and [MarketCheck pricing](https://www.marketcheck.com/apis/pricing/).

## Quick start

Requirements: macOS and Node.js 22 or newer.

```bash
git clone https://github.com/jakehu2937/used-car-research-skill.git
cd used-car-research-skill
npm install
npm run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173), then choose **Explore demo**.

For a production build:

```bash
npm run build
npm start
```

Open [http://127.0.0.1:8787](http://127.0.0.1:8787).

## Add MarketCheck

1. Create a MarketCheck API key and review the contract attached to your account.
2. Open **Cost & Settings** in UCR/01.
3. Save the key to macOS Keychain.

The key is never written to `.env`, SQLite, URLs, logs, or Git. A one-session `MARKETCHECK_API_KEY` environment variable is also supported.

## Install the Codex Skill

```bash
npm run skill:install
npm run skill:status
```

Then ask Codex:

```text
Search for 2022–2024 Mazda CX-5 listings within 100 miles of Seattle.
Preview the MarketCheck cost before making any call.
```

```text
Use the loaded inventory to value this VIN. Show the comparable set,
price difference, confidence, and the reasons behind the estimate.
```

```text
Research recalls, TSBs, repeated owner reports, repair advice, and
street-legal OEM / aftermarket upgrades for this exact build.
```

Codex reads [SKILL.md](SKILL.md) before working and follows the project’s evidence, cost, privacy, and compliance gates.

## Architecture

```mermaid
flowchart LR
  UI["React research cockpit"] --> API["Local Express API"]
  API --> DB["Local SQLite"]
  API --> KC["macOS Keychain"]
  API --> FREE["ECB + NHTSA"]
  API --> GATE{"Cost preview<br/>and approval"}
  GATE --> MC["MarketCheck"]
  API --> ENGINE["Local valuation,<br/>sorting, pricing"]
  SKILL["Codex Skill"] --> UI
  SKILL --> WEB["OEM, regulator,<br/>forum research"]
```

## Validation

The default suite uses fixtures and temporary databases. It never calls MarketCheck.

```bash
npm run check
```

The check runs:

- unit and API tests;
- TypeScript validation and production build;
- an isolated production smoke test;
- a tracked-file secret and personal-data scan.

Free public-data smoke test:

```bash
npm run smoke:public
```

It calls only ECB and NHTSA and reports `paidCalls: 0`.

## Privacy by default

Personal favorites, cached searches, cost events, and VIN observations live in `data/used-car.sqlite`. The entire `data/` directory, caches, reports, credentials, and build artifacts are ignored by Git.

CARFAX, CarMax, Cars.com, Autotrader, CarGurus, and TrueCar are source links only. UCR/01 does not scrape, mirror, or bypass access controls on those sites.

Valuation is decision support based on asking-price samples and available evidence. It does not replace a title report, independent pre-purchase inspection, insurance quote, or legal advice.

## Repository map

```text
SKILL.md           Codex workflow, project rules, and current status
dashboard/         React research cockpit
src/server/        Local API, SQLite, Keychain, and data adapters
src/shared/        Contracts, sorting, pricing, valuation, depreciation
references/        Data-source, cost, API, and evidence policies
tests/             Zero-paid-call automated tests
scripts/           Installation, Keychain, smoke, and security utilities
```

## Roadmap

- Authorized China-market adapters and CNY-native comparisons.
- VIN-specific window-sticker discovery and more OEM price-source adapters.
- Better historical MSRP coverage across model generations.
- Exportable vehicle dossiers with evidence links and buyer checklists.
- Optional self-hosted deployment that keeps personal data and credentials private.

## Contributing

Issues and focused pull requests are welcome. Please preserve the cost gate, evidence rules, local-first privacy model, and the zero-paid-call default test suite.
