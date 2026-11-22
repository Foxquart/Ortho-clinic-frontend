# Booking vitals, optional phone, no time picker, D/M/Y dates

**Date:** 2026-11-17
**Revised:** 2026-11-22 — vitals restored to the prescription pad (with height),
and a custom frequency entry added to every medicine row.
**Status:** approved (scope agreed in conversation; backend ships separately)

## Intent

Record the per-visit measurements both at booking and on the prescription, let a
patient be booked without a phone number, stop asking for a time in the staff
booking dialog, and make every date field show and accept `DD/MM/YYYY`
regardless of the machine's locale.

## Goals

- Staff booking dialog: phone optional for a new patient; BP, SpO₂, HR, height
  and weight fields; no time picker; date as `DD/MM/YYYY`.
- Prescription pad: BP, SpO₂, HR, height and weight, sent with the prescription
  and printed on it. Every medicine row accepts a frequency written in the
  doctor's own words, not only a `1-0-1` schedule.
- One date control, used everywhere, that always reads and writes `DD/MM/YYYY`.
- The booking dialog and drawers scroll on browsers without `dvh` support.
- A short backend guide describing every API change the frontend depends on.

## Non-goals

- Changing the appointment day/week views' layout.
- Moving the patient record's own vitals block (`medical_history.vitals`).
- Redesigning the public landing page.

## Decisions

1. **Vitals live at the appointment and on the prescription.** They answer two
   different questions: what the desk measured at check-in, and what the doctor
   measured or wrote in the consultation — the second is what the printed page
   must show. The pad was emptied of them for a while and they are back, now
   with height, which nothing in the API had. Both sets are optional.
2. **HR moves with the rest.** The pad shows BP, SpO₂, HR, height, weight, so
   the booking form takes the same five (`vitals_pulse_bpm` included) rather
   than leaving HR orphaned in one place.
3. **Frequency is free text, and says so.** `PrescriptionItemCreate.frequency`
   has always been a 1..64 string; the pad now offers a "Custom…" chip beside
   the usual presets, sends what the doctor typed, and prints it verbatim.
   Injections and staged courses cannot be expressed as `1-0-1`, and
   normalising them would change the prescription.
3. **Phone is optional only where a booking creates a patient.** Existing
   patients already book without a phone. A blank phone is omitted from the
   payload. If the server cannot identify a patient without a phone, it should
   match on name + date of birth, else create a new record.
4. **No time picker, but a time is still assigned.** The dialog hides the slot
   grid. If the doctor opened the dialog by clicking a free slot, that time is
   sent as before. Otherwise the dialog still fetches the day's free slots and
   sends the earliest one. This works against today's API and keeps the booking
   deterministic; the backend guide proposes moving the choice server-side.
5. **One `DateField` for the whole app.** A text input with a `DD/MM/YYYY` mask
   and a popover calendar. Native `<input type="date">` is removed: its display
   format follows the OS locale and cannot be overridden. Radix Popover and
   date-fns are already dependencies.
6. **`dvh` gets a `vh` fallback, everywhere it bounds a scroll area.** The
   value is kept under a `supports-[height:100dvh]` variant so older
   Chrome/Edge get a bounded surface that scrolls instead of one taller than
   the screen. This covers the dialog and drawer, the app shells (`AppShell`,
   `SuperadminShell`), the template editor sheet, the route error page and
   `body`'s minimum height.

   This was first written up as the cause of the unscrollable preview on the
   client PC. It was not: the real cause is below. The fallbacks stay as
   hardening, because a shell that loses its height breaks every `h-full`
   inside it, the preview pane included.

7. **The preview pane scrolls at 1:1 too.** `RxLivePreview` has two layouts:
   below A4 width it scales the page down and lets the sandboxed document
   scroll inside the iframe; at exactly 794 px or wider it is 1:1, the iframe
   is a full A4 tall, and the wrapper is what has to scroll. The wrapper's
   overflow was keyed off `zoomable` rather than off the scale, so the
   side-by-side desktop pane — the one place `zoomable` is false — was
   `overflow-hidden` at 1:1: a page taller than the pane was silently clipped
   with nothing to scroll. That is the "works on my laptop, stuck on the big
   monitor" symptom: a narrow window fits, so it takes the scaled path. The
   wrapper now scrolls whenever the page does not fit, with the fit scale
   reserving the scrollbar gutter so 1:1 cannot inherit a sideways scrollbar.

8. **Comorbidities is fixed, not a layout section.** It sits between the patient
   block and the complaint because it is read before the visit's own findings
   and it changes what may be prescribed. It travels as
   `custom:comorbidities` in `extra_fields`, so today's API stores and prints
   it without a new column, and templates and "repeat last prescription" treat
   it like any other section. A real `comorbidities` column is the cleaner
   long-term home and is noted in the backend guide.

9. **A null phone is a value, not an error.** Making phone optional at booking
   means the API returns `phone: null`, and the pad was feeding that into
   `draft.patient.phone` — the first `trim()` threw and the whole screen fell
   into the route error. Types now say `string | null` on the patient shapes,
   every boundary normalises to `''`, the model's phone helpers tolerate null,
   and a regression test covers the preview request.

## Backend contract (summary; full guide in `docs/BACKEND_BOOKING_VITALS.md`)

- `POST /appointments`: accept optional `vitals_bp` (≤32 chars),
  `vitals_spo2` (0–100), `vitals_height_cm` (0–300, ≤2 dp),
  `vitals_pulse_bpm` (20–300), `vitals_weight_kg` (0–500, ≤2 dp). Echo them in
  the appointment response.
- `POST /prescriptions` and `/preview`: the five vitals again, with the new
  `vitals_height_cm` column; echo them on the prescription responses.
- `POST /appointments` / `PatientUpsert`: `phone` optional; `start_time`
  optional (server assigns the first free slot, 409 when the day is full).
- `POST /public/appointments`: `patient_phone` optional.
- `PrescriptionItemCreate.frequency`: store 1..64 free text verbatim, including
  words that are not a `1-0-1` schedule.
- Print template: keep the vitals line (including height) and print a
  frequency the schedule decoder cannot read exactly as written.
- Old clients keep working (all new fields optional, old required fields still
  accepted).

## Risks

- Appointment and prescription vitals are lost silently until the API accepts
  them; the pad's height has no column to land in until the migration runs.
- Deploying the frontend before the backend makes time-less bookings fail with
  422; ship the backend first or together.
- A new patient with no phone and no date of birth cannot be deduplicated; the
  server will create a fresh record each time.
