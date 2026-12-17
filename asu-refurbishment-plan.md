# ASU Web | Refurbishment workflow

**Cursor implementation plan · 16 December 2026**  
Repository [zenay910/asu-admin](https://github.com/zenay910/asu-admin) · reviewed [main at 82e085e](https://github.com/zenay910/asu-admin/commit/82e085ebd0e67103b9a1a6a03acc1bc5e8dd8b76) · proposed branch `refactor/refurbishment-workflow`

**Goal.** A technician can identify a washer or dryer, put the phone down for the entire repair and record the work in one sitting. They can also save an unfinished report and resume it later. No mandatory phase-by-phase check-ins.

**Scope.** Admin only. Keep the existing bay dashboard, the staging queue and the separate showroom Inventory entry point. No customer app, Jobs, invoice, set, photo editor, stock engine or AI provider redesign. Defer voice automation, serial-number storage, additional bay types and report photos. Normal keyboard dictation can still be used in notes.

## How the shop should use it

1. **Intake.** Take a label photo, select one from the phone, or type the model number. Verify the model, brand and type. Enter source and cost if known. Save once. Show the machine identity and a prominent **Back to bays** action. An intake is allowed to wait for a free bay.
2. **Work.** Use the existing matching-bay assignment. The technician can put the phone away. The dashboard should show which machine occupies the bay and whether work is still in progress.
3. **Report.** Tap the occupied bay. One full-screen report contains Diagnosis, Repair and Testing. Tap answers in any order. Use **Save progress** to pause or **Complete refurbishment** to finish directly. No Previous, Next or separate draft-save prerequisite.
4. **Handoff.** Completion frees the bay and opens a success state with **Edit listing** and **Back to bays**. The same appliance is now a showroom draft. Pricing, listing photos and publication stay in Inventory.

**Example acceptance case.** A washer would not drain. At the end of the repair, tap *Not draining*, *Cleared obstruction*, *Cleaned*, *Full cycle*, *Passed*, then *Complete refurbishment*. No keyboard, stock transaction, separate phase saves or fabricated steps. A failed test on the same machine must leave a recoverable report and an occupied bay.

## Findings that shape the implementation

All paths below are relative to the admin repository. This is a source review. No deployed schema, production records or Gemini responses were inspected.

| Existing behavior | Implication |
| --- | --- |
| [Intake](https://github.com/zenay910/asu-admin/blob/82e085ebd0e67103b9a1a6a03acc1bc5e8dd8b76/app/dashboard/refurbishments/new/refurbishment-intake-form.tsx#L76-L137) sends only a typed model. Its submit loop can overwrite the operator's correction with the earlier extracted model. | Use a single editable model value. The [existing endpoint](https://github.com/zenay910/asu-admin/blob/82e085ebd0e67103b9a1a6a03acc1bc5e8dd8b76/app/api/extract-appliance/route.ts#L24-L54) accepts image or text already. It generates suggestions and can estimate year. |
| [Bay assignment](https://github.com/zenay910/asu-admin/blob/82e085ebd0e67103b9a1a6a03acc1bc5e8dd8b76/lib/operations/refurbishment-bay-actions.ts#L57-L98) requires an exact type match and advances staging to diagnostic. Committed SQL seeds three washer and three dryer bays. | Free-text or unsupported types can be saved and then vanish from matching choices. Make unsupported types explicit. Do not silently classify them. |
| [Repair modal](https://github.com/zenay910/asu-admin/blob/82e085ebd0e67103b9a1a6a03acc1bc5e8dd8b76/app/dashboard/refurbishments/repair-modal.tsx#L138-L175) sends only the current section. The dashboard key includes status and updated_at. | A refresh can remount the editor. Use one draft per refurbishment ID. Preserve unsaved fields when a part is added. |
| [Advance action](https://github.com/zenay910/asu-admin/blob/82e085ebd0e67103b9a1a6a03acc1bc5e8dd8b76/lib/operations/transition-refurbishment-state.ts#L67-L141) chooses the next state without validating a pass. Report, histories, bay release and inventory changes span multiple calls. | Never loop through Next three times. A failure midway can leave inconsistent state. Use one transactional completion operation. |
| [Parts consumption](https://github.com/zenay910/asu-admin/blob/82e085ebd0e67103b9a1a6a03acc1bc5e8dd8b76/lib/operations/consume-parts-for-refurbishment.ts#L48-L105) records quantity and price, then changes stock immediately. | Keep explicit confirmation. Saving, cancelling or retrying a report must never consume a part. |

## Proposed decisions to review

- **Keep six bays and the current assignment gesture.** The two screens are intake and reporting. The existing dashboard remains the way to find a machine. No automatic assignment. No new unassign control. Today's unassign action clears the bay without returning the unit to staging, so exposing it could strand active work.
- **Show actual work, not guesses.** Keep all existing status values for compatibility. Assigned diagnostic, repair and testing rows display as *In progress* on the new board. Failed tests may show *Needs attention*. Saving progress never infers a phase from selected fields. Completion records the real prior status directly to completed. Do not invent timestamps for unobserved intermediate stages.
- **Proposed completion policy.** Require a selected test method, an explicit Passed result and cleaning marked Cleaned or Not needed. Pending, Failed and Not tested can be saved at any time. Source, cost, model, symptoms, error codes, parts and notes remain optional. Unknown model must allow manual intake with a confirmed supported type. No default pass or clean. These are proposed shop rules, not existing database requirements.
- **Keep planned work separate from work performed.** Proposed additive migration in R2 adds two nullable report fields and a transaction function. R1 is independent and uses the existing schema. No database deployment is authorized by this plan. If the owner declines the migration, stop at that decision instead of overloading historical notes or chaining stage changes.

## Execution rules for Cursor

Read `AGENTS.md`, `tasks-active-bay.md` and the approved task below. This plan is the branch-specific task queue when explicitly designated in the chat. The first unchecked global `tasks.md` item is unrelated customer work at this baseline. Do not implement it or edit the global checklist. Treat the old stepper description as historical context for this refactor.

Work on one authorized task only. Do not treat the presence of this plan as approval for all tasks. Check the local branch and existing changes. Preserve unrelated work. Use authenticated server actions, typed data access, strict TypeScript and existing components. No direct browser database writes. Never run mutations against live data. For each task run `npm run lint`, `npx tsc --noEmit` and the checks listed. Record actual results and separate unavailable checks from failures. The repository has no test script at the reviewed commit. Stop for explicit human verification. Do not commit, push, deploy or apply remote SQL unless separately instructed.

## R1 · Camera-first intake with manual fallback

**Files** — `app/dashboard/refurbishments/new/{page.tsx,refurbishment-intake-form.tsx,actions.ts,types.ts}`. Reference `app/dashboard/inventory/new/inventory-form.tsx`, `app/api/extract-appliance/route.ts` and `lib/inventory/appliance-dual-write.ts`. No schema dependency.

- Keep the existing intake route and action. Put **Scan label**, **Choose photo** and **Enter model manually** first. Use a mobile camera hint and a separate ordinary file picker. Show a local preview with retake/remove. Release object URLs and clear file input on reset. A photo selection may start extraction immediately. It must never save the intake.
- Reuse POST `/api/extract-appliance` with either `{image, mimeType}` (raw base64 without data URL prefix) or `{modelNumber}`. Avoid the older standalone extraction action. Handle slow, stale, malformed and failed requests. Ignore superseded responses. Preserve manual corrections and acquisition fields. Manual entry must work with no network call to Gemini. Keep the label out of listing images and storage.
- One editable source for model number. Show type, brand and model prominently. Use Washer/Dryer choices consistent with the existing bays. An unsupported extraction asks the operator to verify type and explains the limitation. Do not silently save it to an unusable queue. Keep advanced specs collapsed but editable, including any field with an error. Leave unverified year blank unless explicitly confirmed. Hide raw dimensions JSON behind readable inputs while preserving the expected payload.
- Keep source and acquisition cost independent of the retail price. Blank cost means unknown, zero means free. Reject negative or malformed amounts server-side before any write. Preserve title fallback, individual unit, existing condition default, price 0, Refurbishment/Draft and draft product mirror. Require a matching supported type on both client and server. Submit only allowlisted fields. Prevent duplicate taps. If staging insert fails, check for an already-created linked row before cleanup. Clean up only this attempt's confirmed orphan appliance and same-ID product, report uncertain outcomes and avoid blind retries.
- On success show the saved identity, **Back to bays**, and **Add another** with a clean form. Do not reuse previous values by accident.

**Verify** — Photo, file and manual paths each produce one linked staging record in an isolated environment. Correct an extracted model, save, and inspect the persisted value. Test a failed scan, unsupported type, a delayed response after editing, zero/blank/negative cost, two rapid taps and a failed staging insert. Verify direct Inventory creation still works.

## Architectural requirement — Standardized repair catalog

This requirement applies to R2, R3, and R5 and supersedes
any conflicting instructions in those sections.

- Store selected symptoms, repairs, and test methods using
  stable machine-readable identifiers independent of display labels.
- Store custom notes separately from standardized selections.
- Define reusable option catalogs filtered by appliance type.
- Preserve compatibility with existing records.
- Design for future historical analytics and model-specific
  recommendations without implementing them yet.

Do not implement dynamic ranking, AI, voice input, or catalog
management in this branch.

Before implementing R2, review the necessary database and
implementation changes with me and wait for approval.

## R2 · Reviewable data contract and atomic completion

**Files** — One new ordered SQL migration under `supabase_postgresql/migrations/` and isolated verification SQL. Read the seven `20260618100000` through `20260618100600` migrations, the appliance constraints and both history definitions. Compare `lib/inventory/transition-appliance-state.ts` and `lib/inventory/appliance-product-mirror.ts`. Obtain approval for the proposed database design before starting R2.

- Idempotently add nullable `work_performed text` and `test_outcome text` on `refurbishments`. Restrict non-null outcomes to `passed`, `failed`, `not_tested`. Preserve legacy values and leave historical outcomes null. No new tables or enum changes.
- Write one authenticated, security-invoker Postgres function for completion. Use a fixed search path, qualified names, explicit authenticated execute grant, no public/anon execution, current RLS and actor from `auth.uid()`. Accept refurbishment ID, expected bay ID, expected updated_at and explicit report fields. Never accept a target appliance ID, user ID, price, lifecycle or publication status from the browser.
- Lock and recheck the refurbishment and its linked appliance and mirror. Require the correct active assignment, matching machine type, unchanged version (null-safe) and Refurbishment/Draft with a Draft product. Reject stale, staged, completed, sold, archived, missing or mismatched records without changes. Require a nonblank test method, test_outcome = 'passed' and cleaning_status in ('cleaned', 'not_needed') in SQL and in the app. Use null-safe checks. Notes cannot certify a pass.
- In one transaction write the report, mark completed, clear bay, update the same appliance to Listed/Draft, keep the same product Draft, and insert one true source-to-completed refurbishment history row plus one Refurbishment-to-Listed appliance history row. Preserve product copy, IDs, photos, pricing and stock. Check affected rows. Raise on failure so all changes roll back. A stale or repeated request must not repeat effects. This replaces the existing separate promotion call for this path only.

**Verify** — In disposable Postgres/Supabase, apply twice. Test anonymous denial, passed and failed cases, missing mirror, stale timestamp, double completion and forced audit failure. Confirm rollback leaves the bay occupied and histories intact. If no isolated database is available, deliver SQL and test cases for review and explicitly mark integration unverified. Do not use production as a substitute.

## R3 · Typed report and quick selections

**Files** — `lib/types/refurbishment.ts`, `lib/data/refurbishments.ts`, new pure `lib/operations/refurbishment-report.ts`. Depends on the approved R2 contract.

Extend the row mapping and input types for both new fields. Define one typed report payload and a pure completion validator shared between the UI and server. Keep editable notes separate from the outcome. Keep option lists local and small. No AI for report facts.

| Section | Stored field | Suggested controls |
| --- | --- | --- |
| Diagnosis | `initial_symptoms` | Washer presets include Not draining, Not spinning, Leaking. Dryer presets include No heat, Drum not turning, Long dry time. Both include No power, Noise, No fault found and custom text. |
| Diagnosis | `error_codes` | Optional text. Preserve multiple codes and punctuation. |
| Repair | `work_needed` | Existing diagnosis or remaining work. Preserve legacy text. |
| Repair | `work_performed` | Multi-select Cleared obstruction, Replaced part, Adjusted component, Cleaned, No repair needed, plus custom notes. |
| Repair | `cleaning_status` | Single choice. Store canonical `cleaned`, `pending`, `not_needed`. Preserve existing free text on draft saves. |
| Testing | `test_mode_used` | One or more methods. Diagnostic mode, Full cycle, washer Drain/spin or dryer Heat cycle, plus custom method. |
| Testing | `test_outcome` | Passed, Failed, Not tested. No preselection. |
| Testing | `final_results` | Optional result notes. Preserve old prose exactly. |

For selectable text fields use exact, distinct lines for presets plus editable free text. Keep untouched historical values verbatim. Never parse substrings or guess results from prose. If a legacy cleaning note is replaced, carry it into editable work notes exactly once with a clear label so the text is preserved. No contradictory “No fault found” plus symptoms or “No repair needed” plus repair selections. Report selections never write parts. Saving progress may leave outcome and cleaning unset. Any custom test entry must describe an actual method, never use Not tested as a method.

**Verify** — Round-trip an old report with commas, multiline text, a legacy cleaning note and unknown values. Check deselection, clearing, empty fields, custom methods and both machine types. Unit-test the completion rules including null outcome, failed, pending cleaning and blank test method. Use existing tooling or a small focused harness, without adding a test framework.

## R4 · Save progress and finish safely

**Files** — `app/dashboard/refurbishments/actions.ts`, `lib/data/refurbishments.ts`, `lib/operations/transition-refurbishment-state.ts`, `lib/operations/refurbishment-lifecycle.ts`. Depends on R2–R3.

- Add typed **Save progress** and **Complete** actions. Authenticate both. Runtime-validate the eight report keys above. Build explicit allowlisted payloads. Do not spread untrusted objects into Supabase. Reject stale versions and wrong bay IDs. Include the original unmodified timestamp in requests and return the fresh version.
- Save progress updates only the report fields on an active assigned diagnostic, repair or testing row. Use a conditional update with ID, bay, status and version predicates. No phase advance, stock change, bay release, listing or history write. Treat zero matched rows as a conflict. Preserve unsaved input when a save fails.
- Complete accepts the current unsaved report and invokes R2 once. Return the linked appliance ID from the verified result. Do not call the generic promotion helper afterward. Revalidate dashboard, bays, inventory list, detail and edit paths. Handle uncertain responses by reloading authoritative state before another attempt.
- Keep the old UI compiling until R5. Do not deploy intermediate states. When switching it over, retire unused stepper-only action paths, including any independent completion bypass. Search all callers first. Update affected smoke tests to use a real mirrored fixture. The old completion smoke creates only an appliance, so it cannot verify product consistency.

**Verify** — Save partial and failed reports, reload and resume. Simulate a second editor and a stale or reassigned bay. A conflict must leave newer work untouched. Test direct completion from each active status including an existing testing record. Verify the exact row counts from R2.

## R5 · Replace the wizard with one mobile report

**Files** — `app/dashboard/refurbishments/{repair-modal.tsx,active-bay-dashboard.tsx,page.tsx}` and narrowly scoped report components. Remove obsolete stepper callers and their unused actions/helpers identified in R4. Depends on R3–R4.

- Keep the current full-screen dialog opened from an occupied bay. Use a compact header with bay, appliance identity and save state. Replace stepper navigation with one scrollable form. Keep all three sections reachable in any order. Use large tap targets, pressed states, wrapped controls, visible keyboard focus and short optional text fields. No horizontal scrolling or JSON entry in the normal path.
- Key the editor by refurbishment ID only. Never replace the open record with a different machine that later occupies the same bay. Keep the loaded version with its draft. Separate parts updates from report state. Preserve dirty values on refresh and show a conflict if the server version changes. Confirm discard before closing dirty work, including Escape or backdrop. No autosave required.
- Use a sticky footer with **Save progress** and navy **Complete refurbishment**. Keep both visible above the mobile safe area. Show precisely what prevents completion. Save progress stays available with missing or failed tests. Disable concurrent actions while saving. On success update the saved baseline. On error leave selections intact.
- Keep the completion receipt independent of the bay card so refreshing the freed bay cannot unmount it. Offer **Edit listing** at `/dashboard/inventory/edit/{applianceId}` and **Back to bays**. Avoid any direct Publish control.

**Verify** — Run the example washer case and one dryer case on a narrow phone viewport and desktop. Complete from the single form without a preliminary Save. Save a failed test, close, reopen, retest and complete. Check dirty close, refresh, double tap, keyboard navigation and the success link.

## R6 · Retain the live parts picker without duplicate writes

**Files** — Report Repair section, `components/consume-part-for-refurbishment-dialog.tsx`, `lib/operations/consume-parts-for-refurbishment.ts`. Reference `lib/hooks/use-parts.ts` and `lib/data/parts.ts`. Depends on R5.

- Place **Add part** beside the list of recorded parts, showing number, name and quantity. Keep the existing selector, whole quantity, stock check, price snapshot and reason. Empty catalog, no matching stock and load failure must be distinguishable. Allow a parts description in work notes if the catalog is empty. No placeholder stock rows.
- Keep confirmation separate from the report form. Avoid nested form submission and event bubbling. Explain that confirming reduces stock immediately and discarding the report does not reverse it. Disable repeat submission, reject staged/completed or wrong-bay consumption on the server and refresh stock plus recorded lines afterward. Preserve in-progress edits. Never automatically retry an ambiguous stock request.
- Use the existing consumption path once per explicit confirmation. Do not call it from report save, completion or a render effect. Preserve the existing stock movement link. The shared stock helper uses separate writes. Avoid claiming full concurrency guarantees or redesigning unrelated inventory operations.

**Verify** — Start with three units, consume one, save twice and finish. Expect two remaining, one refurbishment part line and one linked movement. Repeat with insufficient stock, empty catalog, a cancelled dialog and a refresh while notes are dirty. No report submission when confirming a part.

## R7 · Protect the Inventory boundary

**Files** — `components/appliance-lifecycle-controls.tsx`, `lib/inventory/transition-appliance-state.ts`, `app/dashboard/inventory/[id]/page.tsx`; inspect `app/dashboard/inventory/edit/actions.ts` and `lib/inventory/appliance-dual-write.ts`. Depends on R4–R5.

The generic lifecycle control can request Listed and Published together. The edit form's publication guard alone cannot protect this route. Hide or disable manual promotion while a linked refurbishment is unfinished. Enforce the same condition on the server for direct move-to-Listed and publication requests, even when the submitted intent is missing. Use the existing lookup by appliance ID. Keep the guard narrow. Do not change regular showroom listing creation, manual legacy records without a linked refurbishment, or sales logic.

**Verify** — An unfinished linked unit cannot be made Listed or Published through the detail or edit actions. After completion it is Listed/Draft with its original ID and can be edited and published normally. A directly created showroom appliance still supports Draft, Publish and Unpublish.

## R8 · Acceptance and handoff

**Scope** — Isolated test fixtures, focused regression checks and a short verification record. No feature additions. Depends on R1–R7.

| Exercise | Pass condition |
| --- | --- |
| Scan and correct | The corrected model survives saving. No tag photo reaches the storefront. |
| Assign | Matching staging units only. A bay already taken cannot accept another unit. |
| Work uninterrupted | No required phone interaction between assignment and the final report. |
| Save and resume | The same machine, selected answers, legacy notes, parts and bay survive reopening. |
| Fail or skip testing | Progress saves. Completion is denied in UI and server. No publication or bay release. |
| Complete once | One real completion history entry and one appliance transition. Same appliance and Draft product. No duplicated parts or stock movements. |
| Recover from failure | Simulated audit or mirror failure rolls back. Retry cannot finish twice or operate on the next bay occupant. |
| Regression | Direct Inventory and existing refurbishment records still work. No changes to customer code or Jobs. |

Check desktop and a 360–390 px phone viewport. Record which checks used mocks, disposable database fixtures, simulated touch or a real device. Run lint, type check and the build if configured. Never report a skipped test as passed. Keep remote SQL review and deployment separate from implementation.
