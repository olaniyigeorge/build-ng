# BuildNG External Tool & Product Integrations

One of BuildNG's defining goals is bridging **3D civic/economic imagination** with **real working software**. Users shouldn't just watch an animated idea and close the tab — when a real cooperative, business directory, school endowment, or community tool exists for that place, it can live directly inside the 3D world.

---

## 1. The Security & Trust Boundary (Non-Negotiable)

BuildNG is a **static, open-source 3D spatial frontend**. It is **not** a bank, payment processor, identity provider, or custodial ledger.

Therefore:
1. **No payment processing inside Three.js.** BuildNG never collects card details, bank credentials, or raw payment webhooks.
2. **No private user PII stored in BuildNG.** Account authentication, KYC, balances, and transaction histories live exclusively inside the connected external application (e.g., Coopwise).
3. **Strict verified-link policy.** Anyone can open a PR proposing an integration link, but `verified: true` badges are only granted after maintainers confirm the target institution/cooperative/URL is genuine — preventing scam or spoofed payment links inside civic scenes.
4. **External handoff + optional public read-only progress.** BuildNG links users out to the live tool (or opens an authorized OAuth/embed flow controlled by that tool) and can optionally read **public, aggregated** status metrics back into the 3D scene.

---

## 2. Integration Flow

```text
User explores street in BuildNG (Gameplay or Watchplay)
        │
        ▼
Clicks an interactive 3D node (e.g., Market Co-op Hub, School Block, Transit Union)
        │
        ▼
BuildNG HUD opens Integration Card:
  • Institution / group name + verification badge
  • What the contribution or tool supports
  • Optional live public progress (e.g., "62% of streetlight goal reached")
  • Action button: "Open in Coopwise" / "Contribute via Coopwise"
        │
        ▼
Handoff to external app (e.g., Coopwise web app with Paystack checkout)
  • User signs in / connects their Coopwise account on Coopwise's domain
  • Contribution, settlement, receipts, and withdrawals happen inside Coopwise
        │
        ▼
Optional public milestone feed updates aggregate progress visible in BuildNG
```

---

## 3. Reference Integration #1: Coopwise

**Why Coopwise is the first integration:**
Coopwise is a cooperative and contribution management platform designed to scale from **cooperatives → neighborhoods → cities** — covering group contributions, route-based local group matching (e.g., riders ↔ mechanics, farmers ↔ transport), and school alumni-giving / endowment portals. Paystack contributions and withdrawals are verified end-to-end, targeting a February 2027 launch.

### How Coopwise Lives Inside BuildNG

| Place inside BuildNG | Coopwise Use Case | What the User Can Do |
|---|---|---|
| **School campus / block** | Alumni-giving & endowment portal | Walk the campus, inspect a proposed lab/roof/solar upgrade, click the school hub, and contribute via Coopwise |
| **Transport corridor / park** | Driver / rider / mechanic cooperative | Watch the proposed transit corridor simulation, click the union hub, and join or contribute to the route cooperative |
| **Market / commercial street** | Traders' or artisans' savings group | Explore the market upgrade proposal and connect to the market cooperative's Coopwise group |
| **Neighborhood street** | Community maintenance / solar streetlights | View a night-mode streetlight proposal, see public aggregate funding progress, and contribute via Coopwise |

### Integration Manifest Entry (in `place.json` or `proposal.json`)

```json
{
  "type": "coopwise",
  "id": "akure-school-endowment-pilot",
  "label": "Community Secondary School Alumni Endowment",
  "actionLabel": "Contribute via Coopwise",
  "url": "https://coopwise.example/portals/akure-school-endowment",
  "nodeId": "landmark-main-school-gate",
  "publicStatusEndpoint": "https://api.coopwise.example/public/portals/akure-school-endowment/summary",
  "verified": false
}
```

### Optional Public Read-Only Progress Schema

If `publicStatusEndpoint` is provided (CORS-enabled, public, zero PII), BuildNG can fetch a lightweight summary to render real progress in the HUD or 3D scene (for instance, turning on the proportion of proposed solar streetlights already funded):

```json
{
  "entityId": "akure-school-endowment-pilot",
  "currency": "NGN",
  "goalAmount": 5000000,
  "raisedAmount": 1850000,
  "contributorCount": 47,
  "status": "active",
  "updatedAt": "2027-02-15T10:00:00Z"
}
```

If the endpoint is unavailable or offline, BuildNG degrades gracefully and still displays the static description and deep link.

---

## 4. Future Integration Types

The same typed integration interface supports other real Nigerian tools over time:

- **`business-directory`:** Verified local businesses, artisans, and services pinned to their actual street storefronts (opt-in only).
- **`civic-tracker`:** Links to public government procurement trackers, state open-budget portals, or community issue reports for a specific road or facility.
- **`transit-feed`:** Live or scheduled route timetables and fare estimates along modeled transport corridors.
- **`open-data`:** Direct links to downloadable CSV/GeoJSON datasets, traffic counts, flood maps, or academic studies backing a proposal.

---

## 5. Rules for Adding New Integrations

1. Every integration must declare its `type`, `label`, `actionLabel`, and `url` and pass `schemas/proposal.schema.json` or `schemas/place.schema.json`.
2. Financial or contribution links default to `verified: false` (rendered with a clear "Unverified community link" warning, or disabled in production until verified) until maintainers verify ownership and authenticity.
3. Any optional `publicStatusEndpoint` must be strictly read-only, rate-safe, cached client-side, and free of personally identifiable information.
