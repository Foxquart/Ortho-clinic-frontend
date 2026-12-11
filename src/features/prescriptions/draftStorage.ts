/**
 * Unsaved prescription drafts, kept on this device.
 *
 * The pad is a long form and a consultation can be interrupted — a browser
 * reload, a phone locking, a tab closed by mistake. Until now any of those
 * discarded everything the doctor had typed. This module autosaves the live
 * `RxDraft` and the row bookkeeping to `localStorage`, scoped to the signed-in
 * user so a shared clinic machine cannot hand one doctor another's draft.
 *
 * It is deliberately local rather than a server-side draft table: provenance
 * (`heard` / `defaulted` / `entered` / `blank`) and row keys live only in the
 * browser, and the printed record is still created exclusively by the real
 * save. A stored draft is a convenience, never a clinical record.
 */

import { hasTemplateContent, patientName, type RxDraft } from './model'
import type { RowMetaMap } from './padState'

const STORAGE_VERSION = 1
const PREFIX = 'ortho:rx-draft:v1'
/* A draft nobody came back to is not a safety net, it is a surprise on the
   next pad. A week covers a weekend and a holiday without resurrecting an old
   consultation. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

export interface StoredDraft {
  version: typeof STORAGE_VERSION
  /** Owner of the draft; part of the storage key, repeated here for validation. */
  userId: string | null
  /** Set when this draft is an edit of a saved prescription, null for a new one. */
  editId: string | null
  /** The idempotency key the pad was opened with, so a reload keeps the same key. */
  clientRequestId: string
  savedAt: string
  draft: RxDraft
  rowMeta: RowMetaMap
}

/* New pads and each edited prescription keep separate slots: correcting one
   record in another tab must never overwrite an unsaved new prescription. */
const storageKey = (userId: string | null, editId: string | null): string =>
  `${PREFIX}:${userId ?? 'anon'}:${editId ?? 'new'}`

function storageAvailable(): boolean {
  try {
    const probe = `${PREFIX}:probe`
    window.localStorage.setItem(probe, '1')
    window.localStorage.removeItem(probe)
    return true
  } catch {
    // Private mode, a full quota, or storage disabled by policy. The pad must
    // still work; it simply loses the reload safety net.
    return false
  }
}

/** Shape guard for data that has been on disk while the model changed. */
function isPlausibleDraft(value: unknown): value is RxDraft {
  if (!value || typeof value !== 'object') return false
  const draft = value as Partial<RxDraft>
  return (
    typeof draft === 'object' &&
    typeof draft.patient === 'object' &&
    draft.patient !== null &&
    Array.isArray(draft.rows) &&
    Array.isArray(draft.extraFields) &&
    typeof draft.diagnosis === 'object'
  )
}

/**
 * The latest draft for this user and mode, or null.
 *
 * `editId` is part of the match: a draft of a saved prescription must never be
 * restored into a blank pad, and an unsaved new pad must never be laid over an
 * existing prescription.
 */
export function loadDraft(userId: string | null, editId: string | null): StoredDraft | null {
  if (!storageAvailable()) return null
  try {
    const raw = window.localStorage.getItem(storageKey(userId, editId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredDraft>
    if (parsed.version !== STORAGE_VERSION) return null
    if ((parsed.editId ?? null) !== editId) return null
    if (parsed.userId !== userId) return null
    if (!isPlausibleDraft(parsed.draft)) return null
    if (typeof parsed.clientRequestId !== 'string') return null
    if (typeof parsed.savedAt !== 'string') return null
    const savedAt = Date.parse(parsed.savedAt)
    if (!Number.isFinite(savedAt) || Date.now() - savedAt > MAX_AGE_MS) {
      clearDraft(userId, editId)
      return null
    }
    return {
      version: STORAGE_VERSION,
      userId: parsed.userId ?? null,
      editId: parsed.editId ?? null,
      clientRequestId: parsed.clientRequestId,
      savedAt: parsed.savedAt,
      draft: parsed.draft,
      rowMeta: (parsed.rowMeta ?? {}) as RowMetaMap,
    }
  } catch {
    return null
  }
}

export function saveDraft(stored: Omit<StoredDraft, 'version' | 'savedAt'>): void {
  if (!storageAvailable()) return
  try {
    /* An in-flight medicine lookup cannot survive a reload: the request that
       would resolve it is gone. Keep the candidates it already had, but never
       come back showing a spinner that will not finish. */
    const rowMeta: RowMetaMap = Object.fromEntries(
      Object.entries(stored.rowMeta).map(([key, meta]) => [key, { ...meta, resolving: false }]),
    )
    const payload: StoredDraft = {
      ...stored,
      rowMeta,
      version: STORAGE_VERSION,
      savedAt: new Date().toISOString(),
    }
    window.localStorage.setItem(
      storageKey(stored.userId, stored.editId),
      JSON.stringify(payload),
    )
  } catch {
    // A full quota drops the safety net, not the prescription in progress.
  }
}

export function clearDraft(userId: string | null, editId: string | null = null): void {
  try {
    window.localStorage.removeItem(storageKey(userId, editId))
  } catch {
    // Nothing to do — there is no draft left to protect.
  }
}

/** Is there anything worth restoring? An empty pad never overwrites a draft. */
export function draftHasContent(draft: RxDraft): boolean {
  if (patientName(draft.patient) || draft.patient.phone.trim()) return true
  if (hasTemplateContent(draft)) return true
  if (draft.investigationIds.length > 0) return true
  if (draft.extraFields.some((field) => field.value.value.trim() !== '')) return true
  return [
    draft.vitalsBp,
    draft.vitalsSpo2,
    draft.vitalsPulse,
    draft.vitalsHeight,
    draft.vitalsWeight,
  ].some((field) => field.value.trim() !== '')
}
