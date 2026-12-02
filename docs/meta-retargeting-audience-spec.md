# Meta Retargeting Audience Spec — Latimore Life & Legacy

**Status:** SPEC ONLY. No Ads Manager access exists from the agent side and zero
ad-platform mutations were made. Jackson wires these up himself in Ads Manager
(see the implementation checklist at the end).

**Source of truth for events:** the site's own tracking, as of 2026-10-02.
Meta pixel (`fbq`) events fire only after the visitor opts in to Marketing in
the consent banner (see `lib/consent.ts`, `app/_components/consent-manager.tsx`).
Server-side Conversions API (CAPI) mirrors `ViewContent` and `Lead` with
`eventID` deduplication (`app/api/meta/view-content/route.ts`,
`lib/tracking/server-conversions.ts`).

## Events available in Meta today

| Meta event | When it fires | Key parameters |
|---|---|---|
| `PageView` | Every page load (after marketing consent) | — |
| `ViewContent` | Content/product page engagement (after marketing consent) | `content_name`, `content_category` (`PAHS Campaign` or `Insurance Education`) |
| `Lead` | Any lead form submitted: `pahs_start`, `schuylkill_landing`, `services_funnel`, `education_funnel`, `estate_planning_perk` (after marketing consent) | `content_name` (form name), `source`, `campaign` |

Internal-only events (NOT in Meta — would need a custom website event or CAPI
addition before use in audiences): `form_start`, `session_exit`,
`product_selected`, `appointment_booked`.

## Recommended audiences

### 1. PAHS QR Visitors — 30 days
- **Purpose:** Retarget the printed-QR football campaign audience.
- **Include:** Website visitors, URL contains `/pahs`, last 30 days.
- **Alternative include:** `ViewContent` where `content_category` = `PAHS Campaign`.
- **Exclude:** `Lead` event, 180 days (converters — see audience 6).
- **Note:** QR scans carry `utm_campaign=pahs_football_2026`; UTM-based
  segmentation is not available in website custom audiences, so URL contains
  `/pahs` is the practical filter.

### 2. Product Researchers — 60 days
- **Purpose:** Warm education-first follow-up to people researching a product.
- **Include:** `ViewContent` events, last 60 days. Split into ad sets by
  `content_name` where available (mortgage protection, final expense, IUL,
  annuity) so creative can match the product they viewed.
- **Exclude:** `Lead` event, 180 days.

### 3. Quote-Page Visitors — 30 days
- **Purpose:** Highest-intent non-converters.
- **Include:** Website visitors, URL contains `quote`, last 30 days.
- **Exclude:** `Lead` event, 180 days.

### 4. Broad Site Engagers — 180 days
- **Purpose:** Low-cost awareness / education content distribution.
- **Include:** All website visitors (`PageView`), last 180 days.
- **Exclude:** `Lead` event, 180 days.

### 5. Abandoned Form Starters — 30 days (requires setup)
- **Purpose:** People who began a form but never submitted.
- **Include:** Custom website event for form start (not yet sent to Meta —
  currently internal-only as `form_start`).
- **Exclude:** `Lead` event, 180 days.
- **Setup note:** Either add a `fbq('trackCustom','FormStart',…)` call gated on
  marketing consent, or send it server-side via the existing CAPI plumbing.
  Do not build until Jackson approves the extra event volume.

### 6. Converters — exclusion list — 180 days
- **Purpose:** Suppression only. Never target converters with prospecting
  creative.
- **Include:** `Lead` event, last 180 days.
- **Use:** Added as an EXCLUSION on audiences 1–5. Optionally used as a seed
  for a 1% lookalike for prospecting.

## Exclusion rules (apply to every prospecting audience)

- Always exclude audience 6 (converters, 180d).
- Consider excluding recent `Lead` viewers' households only via the lookalike
  seed — no other suppression is needed at this volume.

## Suggested lookback windows

| Audience | Window | Rationale |
|---|---|---|
| PAHS QR Visitors | 30 days | Campaign-flight recency; football season window |
| Product Researchers | 60 days | Consideration cycle for insurance products |
| Quote-Page Visitors | 30 days | Highest intent decays fastest |
| Broad Site Engagers | 180 days | Awareness; cheap reach |
| Converters (exclusion) | 180 days | Avoid advertising to existing leads |

## Implementation checklist (Jackson — Ads Manager)

1. **Audiences → Create Audience → Custom Audience → Website.** Select the
   Meta pixel. Build audiences 1–4 and 6 per the include/exclude rules above.
2. **Dedup check:** CAPI and browser events share `eventID`; in Events Manager
   confirm the dedup rate is healthy before scaling spend.
3. **Consent impact:** pixel traffic is consent-gated, so audience pools will
   be smaller than raw site traffic. This is intentional and compliant.
4. **Audience 5** needs the `FormStart` custom event built first (see setup
   note) — skip until then.
5. **Lookalike (optional):** once audience 6 exceeds ~1,000 people, create a
   1% US lookalike for prospecting.
6. **Creative rule:** education-first, no fear/pressure/guarantees — same
   standard as the site. Every ad links to the site, never to a bare lead form.

## Open decisions for Jackson

- Budget split across audiences 1–4 (recommend starting 40/30/20/10).
- Whether to build the `FormStart` custom event for audience 5.
- Whether TikTok retargeting audiences are wanted (pixel is also consent-gated
  and ready, but no TikTok audience spec is written here).
