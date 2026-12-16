# ASU Web · Direct Inventory listings

**Proposed branch** `refactor/inventory-listing-workflow` in `asu-admin`  
**Review baseline** [Admin bdac63e](https://github.com/zenay910/asu-admin/tree/bdac63e6b07937167b527f85032fdbca651c28ea) and [Storefront 01cfc00](https://github.com/zenay910/asu-frontend/tree/01cfc00b1e5a4fee77a1e6cec31d079c89c80ce6) on `main`. Static review only. No branch, database changes or live tests.

## Operator experience

Inventory → Add appliance means the machine is already in the showroom. Keep the existing scanner, manual entry, price, description and ordered photos. Remove the editable Status field and workflow instructions. End the form with two actions.

| Action | Internal stage | Admin status | Storefront product status | Operator sees |
| --- | --- | --- | --- | --- |
| Save as draft | Listed | Draft | Draft | Draft · Publish listing |
| Publish listing | Listed | Published | Published | Published · Unpublish |
| Unpublish an existing listing | Listed | Draft | Draft | Draft · Publish listing |

Use **Draft** and **Published** as the only prominent badges for those showroom rows. A draft can be physically ready to sell. Publication means the listing should appear online. No additional “Ready to sell” toggle. Keep title and price requirements as they are for this change.

## Why the current flow requires extra steps

- [Inventory submit](https://github.com/zenay910/asu-admin/blob/main/app/dashboard/inventory/new/actions.ts#L98-L122) calls [the shared writer](https://github.com/zenay910/asu-admin/blob/main/lib/inventory/appliance-dual-write.ts#L295-L332) without a stage. The writer defaults to Intake. [Status resolution](https://github.com/zenay910/asu-admin/blob/main/lib/inventory/appliance-product-mirror.ts#L55-L80) silently converts Published to Draft outside Listed. Merely adding a Publish button would still save a draft.
- [Transition rules](https://github.com/zenay910/asu-admin/blob/main/lib/inventory/lifecycle.ts#L3-L12) force the detour through Refurbishment. [Changing stage](https://github.com/zenay910/asu-admin/blob/main/lib/inventory/transition-appliance-state.ts#L103-L151) records lifecycle history and updates the storefront copy. Within these two paths, only [the dedicated intake flow](https://github.com/zenay910/asu-admin/blob/main/app/dashboard/refurbishments/new/actions.ts#L120-L147) also creates a staging record for the repair queue.
- [The database check](https://github.com/zenay910/asu-admin/blob/main/supabase_postgresql/migrations/20260529120100_appliances_check_constraints.sql#L33-L35) requires Listed for publication. Listed + Draft is valid. Completed refurbishments [already move to Listed](https://github.com/zenay910/asu-admin/blob/main/lib/operations/transition-refurbishment-state.ts#L118-L124) without requesting publication. Both paths can share the same listing controls.

## Implementation sequence for Cursor

Read the current repository instructions and confirm the relevant code still matches this baseline. Execute **only the step explicitly approved**. Report changed files, checks and any gaps, then stop for human verification before the next step. Use local or isolated test data. Do not deploy or change live records.

### 1. Start individual Inventory entries in Listed

In `app/dashboard/inventory/new/actions.ts`, have `createInventoryItem` call `createApplianceDualWrite(formData, { lifecycle_state: 'Listed' })`. Derive the stage on the server. Restrict this action to individual appliances. For this first step, accept only Draft or a missing choice, which defaults to Draft. Reject other values. Remove the obsolete Archived suggestion and Intake instructions from `new/inventory-form.tsx` and `new/page.tsx` in the same step. Keep the existing draft submit usable until step 2.

Leave the shared writer default, transition graph, database checks and refurbishment intake alone. Do not simulate transitions, insert repair records or create a second appliance.

**Verify** A normal save creates one Listed/Draft appliance plus one Draft product with the same ID. No repair or transition rows appear. A direct call to the shared writer without options still satisfies its existing Intake smoke test.

### 2. Support explicit publication from the form

Extend the server action to accept exactly Draft and Published, defaulting to Draft when omitted. In `app/dashboard/inventory/new/inventory-form.tsx`, replace the status input and Save Item button with two named submit buttons carrying the intended status. Make Draft the default for Enter. Preserve `handleFormAction`, scanned fields, ordered files, pending protection and error recovery. Confirm the saved outcome in the success banner.

The writer currently inserts the storefront product before syncing photos. For direct publication with photos, keep that product in Draft until all supplied images have been mirrored. Then finalize publication and verify the matching product ID was updated. Apply the same ordering when an edit publishes a draft with new photos in step 3. Preserve failure cleanup and surface any partial failure. Keep this behavior scoped to the new path.

**Verify** Test both actions with manual and scanned data. Check image order, missing title or price, double submission and a failed upload. A failed save must never leave a partially published listing or show a success banner.

### 3. Simplify list, detail and edit

In `app/dashboard/inventory/view/page.tsx` and `app/dashboard/inventory/[id]/page.tsx`, show one listing badge for Listed appliances with Draft or Published status. Retain filters, accurate labels for other states and accessible history. Move uncommon lifecycle controls into a collapsed section. Preserve access for existing Intake and Refurbishment records.

Use the existing edit path in `app/dashboard/inventory/edit/edit-form.tsx` and `edit/actions.ts` for publication changes. Replace free typing for eligible listings with an explicit choice. Ordinary Save changes preserves visibility. Keep existing sale and archive behavior accessible separately. Recheck current eligibility on the server. Reject publication from a stale screen when the unit is no longer eligible. Do not call a Listed → Listed transition.

**Verify** Publish a saved draft, edit its price, then unpublish it. Confirm both rows agree after each save and no lifecycle transition was added. Verify a completed refurbishment can use these controls, while an active repair and a sold appliance cannot be published.

### 4. Check storefront visibility and regressions

- Run `npm run lint` and `npx tsc --noEmit` in Admin. Record any baseline failures separately.
- Check the anonymous [catalog](https://github.com/zenay910/asu-frontend/blob/main/src/app/products/page.tsx#L95-L120), [direct product URL](https://github.com/zenay910/asu-frontend/blob/main/src/app/products/%5Bid%5D/page.tsx#L53-L85) and [sitemap](https://github.com/zenay910/asu-frontend/blob/main/src/app/sitemap.ts#L35-L48) before publication, after publication and after unpublishing. Only the catalog explicitly filters Published. Verify effective Supabase row-level security in the test environment. The committed policy and enablement migrations do not establish what is deployed. If drafts appear, flag that as a release blocker and isolate the storefront or policy correction.
- Confirm refurbishment intake still creates a staging record and stays off the catalog through testing. Confirm dashboard Listed counts include showroom drafts. Check existing set creation and API behavior remain unchanged.

## Scope decisions

This proposal covers **Add appliance**. New set links existing machines after creating its parent. The separate `POST /api/inventory` route also uses the shared default. Leave both unchanged here to avoid publishing incomplete sets or changing existing callers. Neither receives the new shortcut in this branch.

Do not bulk-promote old drafts. An existing Intake row may represent unfinished work. Handle any verified backlog separately. Defer changes to diagnosis, repair, testing, parts and bay management to the refurbishment branch.
