# Plan: plant-back (rotational crop) warnings

Status: **on hold**. Not built. Depends on crop years (`field_crops`, branch `claude/wonderful-shamir-3e39bc`).

## Goal

When a field's crop for the new year may be restricted by a residual herbicide already sprayed on that field, show a warning. That way the user checks the label before planting, or before assigning the crop in the plan.

## Rules (regulatory data)

- BoomLog never invents a plant-back interval. Without one the user typed in from the label, the warning stays generic:
  *"Valor applied Mar 3, 2026: check the label's rotational crop restrictions for Cotton."*
- A specific restriction is shown only if the user typed it into the chemical library from the label. That field is optional, free text and never pre-filled. It is quoted back as the user's own note, e.g. "Your label note: Cotton 10 months after application."
- Warnings never block saving a ticket, a crop plan change or anything else.

## What counts as a hit

- **Residual:** a ticket chemical where `isResidual()` in `src/residualHerbicides.js` is true (matched on active ingredient, else product name).
- **Field:** the ticket's fields, using the same "actually sprayed" date as `fieldFilters.js` (stop date on a cab ticket, or the ticket date for an office record or completed ticket). Future dates don't count.
- **Window:** from Jan 1 of last crop year up to planting:
  - crop Planned: up to today
  - crop Planted with a date: up to the planted date
  - crop Planted without a date: last crop year only
  Sprays after planting went on the crop itself, so they don't count.
- **Crop:** this year's crop for the field (Planned or Planted, 1st or 2nd crop). Fallow and Harvested are skipped.
- **Library note:** the ticket product is matched to the chemical library by EPA #, else by product name (case-insensitive). Ticket history stays matched by product name.
- **When it runs:** only once a new crop year has been started (there is a previous crop year). With only the backfilled year, every in-season residual would warn.

## Where it shows

1. **Crop plan, field rows:** an amber line under each field that has a hit, with one line per product (newest first) and the user's label note when there is one.
2. **Crop plan, action bar:** once a crop is picked for the selected fields, before "Set as Planned", show "N of the selected fields had residuals" with the same lines for the crop about to be set. It doesn't block the button.
3. **Ticket field picker:** an amber note on the field row, e.g. "⚠ Valor Mar 3, 2026: check rotation to Cotton", with the full text in a tooltip.

## Build steps

1. **Migration:** `ALTER TABLE public.chemicals ADD COLUMN IF NOT EXISTS rotation_restrictions text;`. Put it in the `field_crops` migration or the next one. No default and no backfill.
2. **Chemical editor:** add an optional "Rotational crop restrictions (from the label)" text area. Name the client property `rotation_restrictions`, the same as the column, so the existing `...rest` upsert carries it. Show the input only once the column exists (for example when `fieldCrops` loaded), so a chemical save never fails on a missing column. Leave it out of the chemical importer for now.
3. **`src/cropYearData.js`:** replace `residualCarryover` with `plantBackWarnings(tickets, idx, chemLib, { fieldIds, cropFor })` returning `{ fieldId: [{ name, date, crop, note }] }`. Add `libraryChemFor(c, chemLib)` and `plantBackText(w)`. `cropFor` lets the plan action bar warn about a crop before it's set.
4. **`src/CropYears.jsx`:** pass `chemicals` and use the new function for rows and the action-bar preview.
5. **`src/AnaquaFarms_AppTicket.jsx`:** use the new function in the field picker row.
6. **Check:** lint and build. In dev, start a crop year, then plan a crop on a field that had a residual last year: the warning shows in the plan row, the action bar and the picker. Add a label note to the chemical and confirm it's quoted. Save a ticket with that field and confirm nothing is blocked.

## What exists today

The crop-years commit already has a lighter version of this. `residualCarryover` warns in the crop plan rows and the ticket field picker, only for crops still Planned and only for residuals sprayed last crop year. It has no library note and no action-bar preview. It also doesn't use the new window rules: it ignores this year's pre-plant sprays and planted crops.
