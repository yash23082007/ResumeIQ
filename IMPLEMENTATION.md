# ResumeIQ implementation plan and audit

The supplied audit describes a deployed build. This plan tracks the local Next.js and FastAPI implementation. Verify with temporary accounts, the bundled sample and synthetic documents. Keep public posting, production configuration and personal data out of local tests.

| Priority | Finding in this checkout | Change and acceptance test |
| --- | --- | --- |
| RIQ-01 | Provider cache precedes exact-span and claim checks | Validate before caching, recover unique whitespace differences, preserve quantity checks, add verified sample edits and a fresh retry. Apply and export the resulting revision. |
| RIQ-02, 03 | Missing analysis collapses the plot. ATS uses find on each block. | Calculate comparable text signals in both tools, pad the chart, preserve lines, compare raw reading order to the scan. Check both employers and contact details. |
| RIQ-04 | Menu opens history, server only deletes individual versions | Owner-scoped rename, independent duplicate, pinned default, version-specific deletion and exports. Confirm deletion scope and test foreign IDs. |
| RIQ-05, 10 | Interview wraps with modulo, persona remount clears work and feedback joins strings | Three questions, running timer, draft guard, answer-specific coaching, structured lists, separate follow-up and example, anonymous PNG. |
| RIQ-06, 07 | Four-category cap, unordered demo, stale analysis and original-file export | Filter unsupported claims, sort all findings, focus matching edits, implement undo and export the accepted preview. |
| RIQ-08, 09 | In-memory tools, auth placeholders, unused query state | Restore owner-checked routes and session work, gate account UI and add searchable keyboard commands. |
| RIQ-11 | JD hidden on sample and cleared by open. Broad tokenization. | Keep a tab-scoped JD, match technical terms locally, focus evidence for missing skills without inserting any. |
| RIQ-12 | SMTP, Google, GitHub and JSON export APIs already exist | Surface recovery and configured providers, require explicit signup consent, fix meter, profile and password controls, connect export. |
| P2 | Art can cover the result header. Interview icon absent. | Reserve margins for art, label controls, align navigation and check mobile and desktop. |

## Visual direction

Keep paper #FAFAF8, ink #111111, orange #F15A38 for findings, yellow #F4D45E for edits and violet #8064E8 for interview. Use Space Grotesk headings, Inter prose and IBM Plex Mono for counts. Keep the desk centered and left-align evidence. Reserve the full width for reading-order comparison instead of squeezing it into the existing sidebar.

    Desk       [ file · role ]      [ three workflows ]
    Review     [ findings          | evidence        ]
    Compare    [ recruiter scan    | ATS text        ]
    Improve    [ decisions · score | radar           ]
               [ original          | revision        ]
    Interview  [ prompt / answer / coaching ] -> [ scorecard ]

## Release checks

1. Run backend tests including ownership, source and number checks. Run frontend checks and production build.
2. Exercise demo, private PDF and account workflows. Inspect network traffic and exported content. Check narrow layouts and keyboard focus.
3. Configure email and OAuth on the deployment, verify callback URLs and delivery with authorized test accounts. Review terms before public release.
4. For a launch recording use the sample only. Show scan and ATS for four seconds, accept two edits over six seconds and hold the score for two. Use anonymized comparisons, an architecture overview and verified test counts in launch material. No live publication is part of local development.

## Architecture

```mermaid
flowchart LR
    Desk[Next.js review desk] --> Local[PDF.js and browser checks]
    Local --> Draft[Preview and local exports]
    Desk -->|Explicit save or signed-in upload| API[FastAPI]
    API -->|Owner-scoped operations| DB[(Versions and analyses)]
    API -->|AI request| Provider[Configured model provider]
    Provider --> Checks[Evidence and quantity checks]
    Checks --> Draft
    Draft -->|Save accepted edits| API
    Desk --> Interview[Interview and anonymous PNG]
```

Private PDF extraction, the sample, the JD dictionary and draft exports run in the browser. Browser work is scoped to the tab. Workflow URLs reopen saved documents only after the API verifies ownership. Use a separate time-limited share link for external readers.

## Verification notes

The local suite includes regression cases for sample edits with no provider, fresh generation after invalid responses, version ownership and cleanup, misleading review claims, and JD filtering. The Playwright exercise in `frontend/tests/blueprint.mjs` checks the guest experience and loops the exported PDF through private parsing. The account walkthrough used temporary SQLite data and simulated provider responses. Live provider availability, SMTP delivery and third-party OAuth require deployment-specific verification.
