import { describe, expect, test } from 'bun:test'
import { clearDraft, draftHasContent, loadDraft, saveDraft } from './draftStorage'
import { entered, newDraft } from './model'

/**
 * `draftStorage` talks to `localStorage` through `window`, which Bun does not
 * provide. A minimal in-memory stand-in is enough: the module only uses
 * `getItem`, `setItem` and `removeItem`, and a real browser storage behaves the
 * same way for this test.
 */
class MemoryStorage {
  private readonly items = new Map<string, string>()

  getItem(key: string): string | null {
    return this.items.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.items.set(key, String(value))
  }

  removeItem(key: string): void {
    this.items.delete(key)
  }

  clear(): void {
    this.items.clear()
  }
}

const storage = new MemoryStorage()
;(globalThis as { window?: unknown }).window = { localStorage: storage }

/** Each test starts from an empty device. */
const reset = () => storage.clear()

function filledDraft() {
  const draft = newDraft()
  draft.patient = { ...draft.patient, id: 'p1', firstName: 'Asha', lastName: 'Roy' }
  draft.diagnosis = entered('Knee OA')
  return draft
}

describe('draftStorage', () => {
  test('round-trips a draft for the same user', () => {
    reset()
    const draft = filledDraft()
    saveDraft({
      userId: 'u1',
      editId: null,
      clientRequestId: 'req-1',
      draft,
      rowMeta: {},
    })

    const restored = loadDraft('u1', null)
    expect(restored).not.toBeNull()
    expect(restored?.clientRequestId).toBe('req-1')
    expect(restored?.draft.patient.firstName).toBe('Asha')
    expect(restored?.draft.diagnosis.value).toBe('Knee OA')
    expect(typeof restored?.savedAt).toBe('string')
  })

  test('never hands one user another user’s draft', () => {
    reset()
    saveDraft({
      userId: 'u1',
      editId: null,
      clientRequestId: 'req-1',
      draft: filledDraft(),
      rowMeta: {},
    })

    expect(loadDraft('u2', null)).toBeNull()
  })

  test('an edit draft is not restored into a new pad, and vice versa', () => {
    reset()
    saveDraft({
      userId: 'u1',
      editId: 'rx-1',
      clientRequestId: 'req-1',
      draft: filledDraft(),
      rowMeta: {},
    })

    expect(loadDraft('u1', null)).toBeNull()
    expect(loadDraft('u1', 'rx-1')).not.toBeNull()
    expect(loadDraft('u1', 'rx-2')).toBeNull()

    saveDraft({
      userId: 'u1',
      editId: null,
      clientRequestId: 'req-2',
      draft: filledDraft(),
      rowMeta: {},
    })
    // Both slots survive independently.
    expect(loadDraft('u1', 'rx-1')?.clientRequestId).toBe('req-1')
    expect(loadDraft('u1', null)?.clientRequestId).toBe('req-2')
  })

  test('clearing one slot leaves the other alone', () => {
    reset()
    saveDraft({
      userId: 'u1',
      editId: 'rx-1',
      clientRequestId: 'req-1',
      draft: filledDraft(),
      rowMeta: {},
    })
    saveDraft({
      userId: 'u1',
      editId: null,
      clientRequestId: 'req-2',
      draft: filledDraft(),
      rowMeta: {},
    })

    clearDraft('u1', 'rx-1')
    expect(loadDraft('u1', 'rx-1')).toBeNull()
    expect(loadDraft('u1', null)).not.toBeNull()
  })

  test('an in-flight medicine lookup is not restored as still resolving', () => {
    reset()
    saveDraft({
      userId: 'u1',
      editId: null,
      clientRequestId: 'req-1',
      draft: filledDraft(),
      rowMeta: {
        'row-1': {
          spokenName: 'Dolo',
          candidates: [],
          resolving: true,
          resolved: false,
        },
      },
    })

    const restored = loadDraft('u1', null)
    expect(restored?.rowMeta['row-1'].spokenName).toBe('Dolo')
    expect(restored?.rowMeta['row-1'].resolving).toBe(false)
  })

  test('a draft written by an older model is ignored, not half-restored', () => {
    reset()
    storage.setItem(
      'ortho:rx-draft:v1:u1:new',
      JSON.stringify({ version: 999, userId: 'u1', editId: null }),
    )
    expect(loadDraft('u1', null)).toBeNull()
  })

  test('a draft nobody came back to for a week is dropped', () => {
    reset()
    saveDraft({
      userId: 'u1',
      editId: null,
      clientRequestId: 'req-1',
      draft: filledDraft(),
      rowMeta: {},
    })

    const key = 'ortho:rx-draft:v1:u1:new'
    const stored = JSON.parse(storage.getItem(key) ?? '{}') as { savedAt?: string }
    stored.savedAt = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString()
    storage.setItem(key, JSON.stringify(stored))

    expect(loadDraft('u1', null)).toBeNull()
    // It is removed, not merely hidden: the next pad must not find it again.
    expect(storage.getItem(key)).toBeNull()
  })

  test('draftHasContent ignores an untouched pad and sees real input', () => {
    reset()
    expect(draftHasContent(newDraft())).toBe(false)
    expect(draftHasContent(filledDraft())).toBe(true)

    const vitalsOnly = newDraft()
    vitalsOnly.vitalsBp = entered('120/80')
    expect(draftHasContent(vitalsOnly)).toBe(true)
  })
})
