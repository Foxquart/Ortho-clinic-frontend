import { describe, expect, test } from 'bun:test'
import type {
  MedicineResponse,
  PrescriptionDetailResponse,
  PrescriptionTemplateResponse,
} from '@/api/schema'
import {
  applyPrevious,
  applyTemplate,
  blank,
  COMORBIDITIES_KEY,
  COMORBIDITIES_LABEL,
  draftFromPrescription,
  entered,
  extraValue,
  hasTemplateContent,
  newDraft,
  newRow,
  patientIssues,
  rowFromPrevious,
  setExtraField,
  shownSections,
  suggestQuantity,
  templateFromDraft,
  toApiRequest,
  toPreviewRequest,
  withLayoutLabels,
  type RxDraft,
} from './model'
import { DEFAULT_PAD_LAYOUT, normalizeLayout } from './layout/usePadLayout'
import { applyMedicineDefaults } from './medicineDefaults'

const template: PrescriptionTemplateResponse = {
  id: 't1',
  name: 'Knee OA',
  chief_complaint: 'Knee pain',
  diagnosis: 'Osteoarthritis',
  advice: null,
  investigations: null,
  procedure: null,
  consult: null,
  notes: null,
  follow_up_days: 14,
  items: [
    {
      medicine_id: 'm1',
      medicine_name: 'Paracetamol',
      frequency: '1-0-1',
      duration_days: 5,
      food_timing: 'after',
    },
    { medicine_id: 'm2', medicine_name: null, frequency: 'SOS' },
  ],
  created_at: '',
  updated_at: '',
}

describe('templates', () => {
  test('apply fills non-patient fields as entered, skips gone medicines, spares patient and vitals', () => {
    const draft = { ...newDraft(), vitalsBp: entered('120/80'), advice: entered('Rest') }
    let n = 0
    const out = applyTemplate(draft, template, () => `k${++n}`)
    expect(out.patient).toBe(draft.patient)
    expect(out.vitalsBp).toEqual(entered('120/80'))
    expect(out.advice).toEqual(entered('Rest')) // template has none: kept
    expect(out.diagnosis).toEqual(entered('Osteoarthritis'))
    expect(out.followUpDate.provenance).toBe('entered')
    expect(out.rows).toHaveLength(1)
    const row = out.rows[0]
    expect([row.medicineId, row.frequency, row.quantity, row.food]).toEqual([
      'm1',
      entered('1-0-1'),
      blank(null),
      'after',
    ])
  })

  test('saving the applied pad gives the template back (minus the gone medicine)', () => {
    const out = applyTemplate(newDraft(), template, () => 'k')
    const body = templateFromDraft(out, ' Knee OA ')
    expect([body.name, body.diagnosis, body.follow_up_days, body.advice]).toEqual([
      'Knee OA',
      'Osteoarthritis',
      14,
      null,
    ])
    expect(body.items).toEqual([
      {
        medicine_id: 'm1',
        frequency: '1-0-1',
        duration_days: 5,
        quantity: null,
        instructions: null,
        food_timing: 'after',
      },
    ])
  })

  test('an empty pad has nothing to overwrite', () => {
    expect(hasTemplateContent(newDraft())).toBe(false)
  })
})

describe('examination findings and custom sections', () => {
  const withExtras: PrescriptionTemplateResponse = {
    ...template,
    examination_findings: 'Medial joint line tender, ROM 0-110',
    extra_fields: [
      { key: 'custom:gait', label: 'Gait', value: 'Antalgic' },
      { key: 'custom:blank', label: 'Blank', value: '   ' },
    ],
  }

  /** A draft the API would accept, so toApiRequest does not throw. */
  const ready = (draft: RxDraft): RxDraft => ({
    ...draft,
    patient: { ...draft.patient, firstName: 'A', lastName: 'B', phone: '' },
    rows: [{ ...newRow('r'), medicineId: 'm1', frequency: entered('1-0-1') }],
  })

  test('apply carries both as entered, drops empty values, keeps what the pad already has', () => {
    const draft = setExtraField(newDraft(), 'custom:posture', 'Posture', entered('Stooped'))
    const out = applyTemplate(draft, withExtras, () => 'k')
    expect(out.examinationFindings).toEqual(entered('Medial joint line tender, ROM 0-110'))
    expect(out.extraFields.map((f) => [f.key, f.value.value])).toEqual([
      ['custom:posture', 'Stooped'],
      ['custom:gait', 'Antalgic'],
    ])
    expect(extraValue(out, 'custom:gait')).toEqual(entered('Antalgic'))
    expect(extraValue(out, 'custom:nope')).toEqual(blank(''))
  })

  test('a template value replaces the same custom section instead of duplicating it', () => {
    const draft = setExtraField(newDraft(), 'custom:gait', 'Gait', entered('Normal'))
    const out = applyTemplate(draft, withExtras, () => 'k')
    expect(out.extraFields).toHaveLength(1)
    expect(extraValue(out, 'custom:gait').value).toBe('Antalgic')
  })

  test('template round-trip: apply then save gives both back', () => {
    const body = templateFromDraft(
      applyTemplate(newDraft(), withExtras, () => 'k'),
      'T',
    )
    expect(body.examination_findings).toBe('Medial joint line tender, ROM 0-110')
    expect(body.extra_fields).toEqual([{ key: 'custom:gait', label: 'Gait', value: 'Antalgic' }])
    expect(templateFromDraft(newDraft(), 'T').extra_fields).toEqual([])
  })

  test('a pad with only a custom value has content a template would overwrite', () => {
    expect(hasTemplateContent(setExtraField(newDraft(), 'custom:a', 'A', entered('x')))).toBe(true)
    expect(hasTemplateContent(setExtraField(newDraft(), 'custom:a', 'A', entered(' ')))).toBe(false)
  })

  test('repeat carries both, marked carried over', () => {
    const out = applyPrevious(
      newDraft(),
      {
        patient_id: 'p1',
        created_at: '2026-10-01T09:00:00',
        chief_complaint: null,
        diagnosis: 'OA',
        examination_findings: 'Crepitus',
        extra_fields: [{ key: 'custom:gait', label: 'Gait', value: 'Antalgic' }],
        advice: null,
        notes: null,
        follow_up_date: null,
        items: [],
      },
      () => 'k',
    )
    expect(out.examinationFindings).toEqual({ value: 'Crepitus', provenance: 'defaulted' })
    expect(out.extraFields).toEqual([
      { key: 'custom:gait', label: 'Gait', value: { value: 'Antalgic', provenance: 'defaulted' } },
    ])
  })

  test('the request carries both; empty custom values are not sent; labels follow the layout', () => {
    const draft = ready(applyTemplate(newDraft(), withExtras, () => 'k'))
    const layout = normalizeLayout({
      sections: [{ key: 'custom:gait', label: 'Walking', visible: true }],
    })
    for (const body of [
      toApiRequest(withLayoutLabels(draft, layout)),
      toPreviewRequest(withLayoutLabels(draft, layout)),
    ]) {
      expect(body.examination_findings).toBe('Medial joint line tender, ROM 0-110')
      expect(body.extra_fields).toEqual([
        { key: 'custom:gait', label: 'Walking', value: 'Antalgic' },
      ])
    }
    // A key the layout no longer has keeps its snapshot label.
    const orphan = toApiRequest(withLayoutLabels(draft, DEFAULT_PAD_LAYOUT))
    expect(orphan.extra_fields).toEqual([{ key: 'custom:gait', label: 'Gait', value: 'Antalgic' }])
    // And an untouched pad sends nothing.
    expect(toApiRequest(ready(newDraft())).examination_findings).toBeNull()
    expect(toApiRequest(ready(newDraft())).extra_fields).toEqual([])
  })

  test('phone is optional: blank is omitted, a short number is still caught', () => {
    const draft = ready(newDraft())
    const created = toApiRequest(draft)
    const previewed = toPreviewRequest(draft)
    expect('phone' in (created.patient as Record<string, unknown>)).toBe(false)
    expect('phone' in (previewed.patient as Record<string, unknown>)).toBe(false)

    const withPhone = { ...draft, patient: { ...draft.patient, phone: '9990001111' } }
    expect((toApiRequest(withPhone).patient as Record<string, unknown>).phone).toBe('9990001111')

    expect(patientIssues(draft.patient)).toEqual([])
    expect(patientIssues({ ...draft.patient, phone: '123' })).toEqual([
      { rowKey: 'patient', field: 'medicine', message: 'Phone number must be 6–20 digits' },
    ])
  })

  test('investigation ids ride beside the text and are omitted when empty', () => {
    const draft = {
      ...ready(newDraft()),
      investigations: entered('CBC\nKFT'),
      investigationIds: ['i1', 'i2'],
    }
    for (const body of [toApiRequest(draft), toPreviewRequest(draft)]) {
      expect(body.investigations).toBe('CBC\nKFT')
      expect(body.investigation_ids).toEqual(['i1', 'i2'])
    }
    expect('investigation_ids' in toApiRequest(ready(newDraft()))).toBe(false)
  })

  test('client_request_id rides along when given and is absent otherwise', () => {
    const draft = ready(newDraft())
    expect(toApiRequest(draft, 'req-1').client_request_id).toBe('req-1')
    expect('client_request_id' in toApiRequest(draft)).toBe(false)
  })

  test('vitals go out on both bodies, text becoming numbers, blank staying null', () => {
    const draft = {
      ...ready(newDraft()),
      vitalsBp: entered(' 140/90 (right arm) '),
      vitalsSpo2: entered('98%'),
      vitalsPulse: entered('72 bpm'),
      vitalsHeight: entered('170.5'),
      vitalsWeight: entered('72'),
    }
    for (const body of [toApiRequest(draft), toPreviewRequest(draft)]) {
      expect(body.vitals_bp).toBe('140/90 (right arm)')
      expect(body.vitals_spo2).toBe(98)
      expect(body.vitals_pulse_bpm).toBe(72)
      // Decimals are two-place strings: no float rounding in a clinical figure.
      expect(body.vitals_height_cm).toBe('170.50')
      expect(body.vitals_weight_kg).toBe('72.00')
    }

    // Nothing measured is null, never zero and never a guess.
    const blank = toApiRequest(ready(newDraft()))
    expect(blank.vitals_bp).toBeNull()
    expect(blank.vitals_spo2).toBeNull()
    expect(blank.vitals_pulse_bpm).toBeNull()
    expect(blank.vitals_height_cm).toBeNull()
    expect(blank.vitals_weight_kg).toBeNull()
  })

  test('a frequency written in words is sent verbatim and suggests no quantity', () => {
    const draft = {
      ...ready(newDraft()),
      rows: [
        {
          ...newRow('r'),
          medicineId: 'm1',
          frequency: entered('1 injection at night'),
        },
      ],
    }
    expect(toApiRequest(draft).items).toEqual([
      {
        medicine_id: 'm1',
        frequency: '1 injection at night',
        duration_days: null,
        quantity: null,
        instructions: null,
        food_timing: null,
      },
    ])
    // No schedule to read, so no pack count is invented for it.
    expect(suggestQuantity('1 injection at night', 7)).toBeNull()
    expect(suggestQuantity('1-0-1', 7)).toBe(14)
  })

  test('a walk-in read back with a null phone cannot crash the pad', () => {
    const draft = {
      ...newDraft(),
      patient: {
        ...newDraft().patient,
        firstName: 'Ana',
        lastName: 'Roy',
        /* The API now allows a null phone. The pad's model types it as a
           string, so a payload can still hand us null at runtime — and this
           used to take the whole screen down on the first `.trim()`. */
        phone: null as unknown as string,
      },
    }
    expect(patientIssues(draft.patient)).toEqual([])
    const previewed = toPreviewRequest(draft)
    expect('phone' in (previewed.patient as Record<string, unknown>)).toBe(false)
  })

  test('comorbidities are patient data: a template never carries them', () => {
    const draft = setExtraField(
      newDraft(),
      COMORBIDITIES_KEY,
      COMORBIDITIES_LABEL,
      entered('T2DM, HTN'),
    )
    // Not saved with a template...
    expect(templateFromDraft(draft, 'Knee OA').extra_fields).toEqual([])
    // ...and not something a template alone makes worth saving.
    expect(hasTemplateContent(draft)).toBe(false)
    // ...and a template that already carries one does not paste it onto the pad.
    const withIt = {
      ...template,
      extra_fields: [{ key: COMORBIDITIES_KEY, label: COMORBIDITIES_LABEL, value: 'HTN' }],
    }
    expect(applyTemplate(newDraft(), withIt, () => 'k').extraFields).toEqual([])
  })

  test('shownSections: layout order, hidden skipped unless filled, orphan customs last', () => {
    const layout = normalizeLayout({
      sections: [
        { key: 'advice', label: 'Salah', visible: true },
        { key: 'diagnosis', label: 'Dx', visible: false },
        { key: 'notes', label: 'Notes', visible: false },
        { key: 'custom:gait', label: 'Gait', visible: false },
      ],
    })
    const keys = (d: RxDraft) => shownSections(d, layout).map((s) => s.key)

    const plain = keys(newDraft())
    expect(plain[0]).toBe('advice')
    expect(plain).not.toContain('diagnosis')
    expect(plain).not.toContain('notes')
    expect(plain).not.toContain('custom:gait')
    expect(plain).toContain('examination_findings') // appended built-in, visible

    const filled = {
      ...newDraft(),
      notes: entered('Allergy override: x'),
      diagnosis: entered('OA'),
    }
    const withCustom = setExtraField(filled, 'custom:gait', 'Gait', entered('Antalgic'))
    for (const key of ['diagnosis', 'notes', 'custom:gait']) expect(keys(withCustom)).toContain(key)

    const orphan = setExtraField(newDraft(), 'custom:old', 'Old section', entered('kept'))
    const shown = shownSections(orphan, layout)
    expect(shown.at(-1)).toEqual({ key: 'custom:old', label: 'Old section', visible: true })
  })
})

describe('draftFromPrescription', () => {
  const rx = {
    id: 'rx1',
    prescription_number: 'RX-000001',
    version: 1,
    patient_id: 'p1',
    patient: { id: 'p1', first_name: 'Asha', last_name: 'Roy', phone: '9000000000', email: null },
    doctor_id: 'd1',
    appointment_id: null,
    diagnosis: 'Knee OA',
    chief_complaint: 'Knee pain',
    examination_findings: 'Tenderness',
    extra_fields: [{ key: COMORBIDITIES_KEY, label: COMORBIDITIES_LABEL, value: 'Diabetes' }],
    advice: 'Rest',
    investigations: 'X-ray knee',
    investigation_ids: ['inv1'],
    notes: 'Private',
    procedure: 'NA',
    consult: 'Physio',
    vitals_bp: '120/80',
    vitals_spo2: 98,
    vitals_height_cm: '170',
    vitals_pulse_bpm: 72,
    vitals_weight_kg: '68.50',
    follow_up_date: '2026-09-01',
    status: 'active',
    created_at: '2026-08-01T10:00:00Z',
    items: [
      {
        id: 'i1',
        frequency: '1-0-1',
        duration_days: 5,
        quantity: 10,
        instructions: 'After food',
        food_timing: 'after',
        sort_order: 1,
        medicine: { id: 'm1', name: 'Dolo', dosage_form: 'tablet' },
      },
    ],
  } as unknown as PrescriptionDetailResponse

  test('loads the record back onto the pad as carried-over values', () => {
    const draft = draftFromPrescription(rx, () => 'row-1')

    expect(draft.patient.id).toBe('p1')
    expect(draft.patient.firstName).toBe('Asha')
    expect(draft.patient.lastName).toBe('Roy')
    expect(draft.diagnosis).toEqual({ value: 'Knee OA', provenance: 'defaulted' })
    expect(draft.vitalsSpo2.value).toBe('98')
    expect(draft.vitalsWeight.value).toBe('68.50')
    expect(draft.investigationIds).toEqual(['inv1'])
    expect(extraValue(draft, COMORBIDITIES_KEY).value).toBe('Diabetes')
    expect(draft.rows).toHaveLength(1)
    expect(draft.rows[0].medicineId).toBe('m1')
    expect(draft.rows[0].medicineName).toBe('Dolo')
    expect(draft.rows[0].food).toBe('after')
    expect(draft.rows[0].frequency).toEqual({ value: '1-0-1', provenance: 'defaulted' })
  })

  test('round-trips back into a save payload without inventing values', () => {
    const draft = draftFromPrescription(rx, () => 'row-1')
    const body = toApiRequest(draft)

    expect(body.patient_id).toBe('p1')
    expect(body.diagnosis).toBe('Knee OA')
    expect(body.procedure).toBe('NA')
    expect(body.consult).toBe('Physio')
    expect(body.vitals_spo2).toBe(98)
    expect(body.items).toEqual([
      {
        medicine_id: 'm1',
        frequency: '1-0-1',
        duration_days: 5,
        quantity: 10,
        instructions: 'After food',
        food_timing: 'after',
      },
    ])
  })
})

describe('dosage form on a row', () => {
  const syrup = { id: 'm1', name: 'Calpol', dosage_form: 'syrup' } as MedicineResponse
  const tablet = { id: 'm2', name: 'Dolo', dosage_form: 'tablet' } as MedicineResponse

  test('picking a medicine sets it, and a swap replaces it', () => {
    const row = applyMedicineDefaults(newRow('r1'), syrup)
    expect(row.dosageForm).toBe('syrup')
    expect(applyMedicineDefaults(row, tablet).dosageForm).toBe('tablet')
  })

  test('a row from a template takes it from the item', () => {
    const syrupTemplate = {
      ...template,
      items: [
        { medicine_id: 'm1', medicine_name: 'Calpol', dosage_form: 'syrup', frequency: '1-0-1' },
        { medicine_id: 'm2', medicine_name: 'Dolo', frequency: '1-0-1' },
      ],
    } as PrescriptionTemplateResponse
    const rows = applyTemplate(newDraft(), syrupTemplate, () => 'k').rows
    expect(rows.map((r) => r.dosageForm)).toEqual(['syrup', null])
  })

  test('a row from history keeps it', () => {
    const item = { medicine_id: 'm1', frequency: '1-0-1' }
    expect(rowFromPrevious('r', { ...item, dosage_form: 'syrup' }).dosageForm).toBe('syrup')
    expect(rowFromPrevious('r', item).dosageForm).toBeNull()
    expect(newRow('r').dosageForm).toBeNull()
  })
})
