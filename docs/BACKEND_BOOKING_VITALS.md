# Backend changes for vitals, optional phone, optional time, and custom frequency

**Audience:** the API maintainers.
**Shipped with:** the frontend change in `docs/BOOKING_VITALS_DESIGN.md`.
**Deploy order:** API first, then frontend. Until the API accepts the new
payloads, a booking without a phone or with vitals receives a `422`.

All new request fields are optional, and every field the API requires today is
still accepted, so old clients and old data keep working.

---

## 1. Vitals: appointments and prescriptions

Vitals are now recorded in **both** places, because they answer two different
questions:

- **At booking** (`appointments.vitals_*`) — what the desk measured when the
  patient arrived. This is the set the booking dialog fills in.
- **In the consultation** (`prescriptions.vitals_*`) — what the doctor measured
  or wrote on the pad, and what the printed prescription must show. The pad
  sends these again; it stopped for a while and the decision was reversed.

Height does not exist anywhere in the API today, so it is a new column on both
tables.

### Columns — appointments

Add to the `appointments` table (all nullable):

| Column | Type | Bounds |
|---|---|---|
| `vitals_bp` | `VARCHAR(32)` | free text, e.g. `120/80`, qualifiers allowed |
| `vitals_spo2` | `SMALLINT` | 0–100 |
| `vitals_pulse_bpm` | `SMALLINT` | 20–300 |
| `vitals_height_cm` | `NUMERIC(5,2)` | 0–300 |
| `vitals_weight_kg` | `NUMERIC(6,2)` | 0–500 |

Migration (Postgres):

```sql
ALTER TABLE appointments
  ADD COLUMN vitals_bp          VARCHAR(32)  NULL,
  ADD COLUMN vitals_spo2        SMALLINT     NULL,
  ADD COLUMN vitals_pulse_bpm   SMALLINT     NULL,
  ADD COLUMN vitals_height_cm   NUMERIC(5,2) NULL,
  ADD COLUMN vitals_weight_kg   NUMERIC(6,2) NULL;

ALTER TABLE appointments
  ADD CONSTRAINT appointments_vitals_spo2_range
    CHECK (vitals_spo2 IS NULL OR vitals_spo2 BETWEEN 0 AND 100),
  ADD CONSTRAINT appointments_vitals_pulse_range
    CHECK (vitals_pulse_bpm IS NULL OR vitals_pulse_bpm BETWEEN 20 AND 300),
  ADD CONSTRAINT appointments_vitals_height_range
    CHECK (vitals_height_cm IS NULL OR vitals_height_cm BETWEEN 0 AND 300),
  ADD CONSTRAINT appointments_vitals_weight_range
    CHECK (vitals_weight_kg IS NULL OR vitals_weight_kg BETWEEN 0 AND 500);
```

### Columns — prescriptions

Three of these already exist (`vitals_bp`, `vitals_spo2`, `vitals_pulse_bpm`,
`vitals_weight_kg`). Only height is new:

```sql
ALTER TABLE prescriptions
  ADD COLUMN vitals_height_cm NUMERIC(5,2) NULL;

ALTER TABLE prescriptions
  ADD CONSTRAINT prescriptions_vitals_height_range
    CHECK (vitals_height_cm IS NULL OR vitals_height_cm BETWEEN 0 AND 300);
```

### API contract — appointments

`POST /appointments` (staff) and `POST /public/appointments` (patient) — add to
`AppointmentCreateRequest` and `AppointmentCreateByPatientRequest`:

```json
{
  "patient_id": "…",
  "appointment_date": "2026-11-20",
  "start_time": "16:00",
  "vitals_bp": "128/84",
  "vitals_spo2": 98,
  "vitals_pulse_bpm": 76,
  "vitals_height_cm": 170.5,
  "vitals_weight_kg": 72.5
}
```

Validation:

| Field | Type | Required | Rule |
|---|---|---|---|
| `vitals_bp` | string | no | ≤ 32 characters |
| `vitals_spo2` | integer | no | 0–100 |
| `vitals_pulse_bpm` | integer | no | 20–300 |
| `vitals_height_cm` | decimal | no | 0–300, at most 2 decimals |
| `vitals_weight_kg` | decimal | no | 0–500, at most 2 decimals |

Accept the decimal fields as either a JSON number or a numeric string; the
booking dialog sends numbers, the pad sends two-place strings, and older
integrations may send anything numeric. Store `NUMERIC`, return them as strings
in JSON, and both frontends accept either.

`AppointmentDetailResponse` — add the same five fields to every response that
returns an appointment (`POST /appointments`, `GET /appointments`,
`GET /appointments/{id}`, `PATCH /appointments/{id}`,
`PATCH /appointments/{id}/status`, `POST /public/appointments`):

```json
{
  "id": "…",
  "appointment_date": "2026-11-20",
  "start_time": "16:00:00",
  "end_time": "16:30:00",
  "vitals_bp": "128/84",
  "vitals_spo2": 98,
  "vitals_pulse_bpm": 76,
  "vitals_height_cm": "170.50",
  "vitals_weight_kg": "72.50"
}
```

Also add the five fields to `AppointmentUpdateRequest` (all nullable) so a
mistyped reading can be corrected without deleting the appointment.

### API contract — prescriptions

`PrescriptionCreateRequest` already carries `vitals_bp`, `vitals_spo2`,
`vitals_pulse_bpm` and `vitals_weight_kg`. Add `vitals_height_cm` (0–300,
two decimals, number or string), and echo all five on `PrescriptionResponse`
and `PrescriptionDetailResponse`. The pad always sends all five keys, with
`null` for anything not measured — never `""`, never `0`.

`POST /prescriptions/preview` takes the same body and must render them the way
the saved prescription will, or the live preview lies about the page.

### Print template

The printed page shows the vitals again. Restore (or keep) the vitals line in
`GET /prescriptions/{id}/print` and the preview, printing only the fields that
are not null, and include height when it was taken — for example
`BP 140/90 · HR 76 · SpO₂ 98% · Ht 170 cm · Wt 72 kg`.

A prescription with no vitals must print no line at all, not a row of dashes.

---

## 1a. Custom frequency wording

The pad has always sent `frequency` as free text, and it is now explicitly used
that way: an injection schedule, "1 ampoule at night", "day 1 and day 3", and
anything else the doctor types. Requirements on the API:

- `PrescriptionItemCreate.frequency` stays `str`, 1..64, sent verbatim.
- Store it as written. Do not normalise, title-case or rewrite it.
- The print template must print the string as-is when it does not parse as a
  `m-a-n` schedule; the existing schedule wording (`frequency_words`) applies
  only when it does.
- Rejecting "unrecognised" frequencies would break injections and every other
  non-tablet course, so do not validate the shape.

The pad's own `maxLength` is now 64 to match the declared bound.

---

## 1b. Comorbidities

The pad now shows a fixed **Comorbidities** field directly under the patient
block (conditions the patient already has). It needs no new endpoint and no new
column today: it travels in `extra_fields` as

```json
{ "key": "custom:comorbidities", "label": "Comorbidities", "value": "T2DM, HTN" }
```

which you already store and print. Two things to check on your side:

- Print `custom:comorbidities` immediately after the patient block and before
  the chief complaint, not with the trailing custom sections. It is a fixed
  line on every prescription and the chemist reads it before dispensing.
- A prescription may now carry this field even though the layout never
  mentions it. Do not reject unknown `custom:` keys.

A dedicated `comorbidities TEXT` column on `prescriptions` would be the cleaner
long-term home (queryable, and shown on the patient timeline). Not required for
this release; say the word and we will send `comorbidities` alongside the field.

---

## 2. Optional phone

### `PatientUpsert.phone`

The staff booking dialog creates a walk-in inline. Phone must become optional so
a patient can be booked without one.

- `PatientUpsert.phone`: `str | None`, `min_length=6`, `max_length=20` **when
  present**.
- The frontend omits the key when blank. Do not accept `""`: treat an empty
  string as absent, or reject it with the normal 6–20 message.

### `PatientCreateRequest.phone` and the database

The patient table's `phone` is currently required and unique. If a patient with
no phone is created through the inline path, the row needs a place to go.

The frontend now expects `phone` to be **null**, not `""`, on reads
(`PatientResponse`, `PatientSearchResult`, `PatientSummary`). That is what it
gets when a patient is booked without a number, and every screen tolerates it —
a null phone hid a real crash for one day because the old types said `string`.

Recommended:

```sql
ALTER TABLE patients ALTER COLUMN phone DROP NOT NULL;
```

If uniqueness is enforced by a unique index on `phone`, make it partial so
multiple patients without a number can exist:

```sql
DROP INDEX IF EXISTS ix_patients_phone;
CREATE UNIQUE INDEX ix_patients_phone
  ON patients (phone)
  WHERE phone IS NOT NULL AND phone <> '';
```

`PatientCreateRequest` itself can stay strict (the dedicated "add patient"
form still asks for a phone). Only the inline `PatientUpsert` becomes lenient.

### Find-or-create rules

The server currently finds-or-creates by normalised phone. With no phone:

1. If a phone is present, match on it exactly as today.
2. If no phone but a `date_of_birth` is present, match on
   `lower(first_name), lower(last_name), date_of_birth`.
3. Otherwise create a new patient.

Do not match on name alone; common names would merge unrelated people. Record
in the audit log when step 2 was used, so a duplicate is explainable.

### Public booking

`AppointmentCreateByPatientRequest.patient_phone` becomes optional, with the
same 6–20 rule when present. The public form now omits it. Apply the same
find-or-create rules, and make the confirmation copy ("we will call you") not
depend on a phone that may not exist.

---

## 3. Time (optional for the API, not required by this frontend)

The staff dialog no longer shows a time picker. It sends the clicked slot when
the doctor opened the dialog from one, otherwise the earliest free slot for the
day, so **the current API keeps working unchanged**.

If you prefer the server to own the choice:

- Make `start_time` optional on `AppointmentCreateRequest`.
- When absent, assign the first free half hour inside the day's clinic hours.
- Return `409 conflict` with the usual shape when the day is full.
- Always return the assigned `start_time` and `end_time`.

Keep `start_time` required for `POST /public/appointments`: the public form
still chooses a slot.

---

## 4. Patient "last vitals"

`PatientDetailScreen` shows the most recent measurements. It reads the latest
prescription first, then `patient.medical_history.vitals`, and now also shows
height when the prescription carries it.

Because the pad records vitals again, this keeps working for visits where the
doctor took a reading. A visit where only the desk measured them (vitals on the
appointment, prescription empty) will still fall back to the patient record's
values. When you get to it, include the latest non-null appointment vitals in
`GET /patients/{patient_id}/summary`, or expose
`GET /patients/{patient_id}/vitals` that merges appointment and prescription
readings, so the patient header is right either way.

---

## 5. Compatibility and tests

- Old payloads that send `patient_phone`, `phone`, `start_time`, and
  `vitals_*` on prescriptions must still be accepted.
- New payloads omit optional keys; a `422` for a missing key is a regression.
- Add tests for:
  - booking with all five vitals, then reading them back;
  - booking with no vitals (all null);
  - a prescription with vitals, including height, on create, preview and print;
  - a prescription with no vitals prints no vitals line;
  - each vitals bound (0/100, 20/300, 0/300, 0/500) and one over each;
  - a free-text frequency ("1 injection at night") stored and printed verbatim;
  - inline patient with no phone, with a phone, and with a duplicate phone;
  - no-phone dedupe by name + date of birth;
  - public booking with and without `patient_phone`.
