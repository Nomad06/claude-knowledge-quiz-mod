import { describe, expect, test } from 'claude-code/testing'

import { QUESTIONS } from '../hooks/questions'
import { ALL_IDS, eligibleIds, questionById, readDeck } from '../hooks/quiz'
import { DEFAULT_EXAM_ID, EXAMS, examById, questionsFor } from '../hooks/registry'

const JULY = 'ccdv-f-2026-07'

/** Questions and exam length per exam. */
const EXPECTED: Record<string, { questions: number; items: number }> = {
  [JULY]: { questions: 176, items: 53 },
  'ccar-f': { questions: 200, items: 60 },
  'ccar-p': { questions: 200, items: 70 },
  'ccao-f': { questions: 200, items: 70 },
  'ccdv-f': { questions: 200, items: 70 },
  'ccdv-p': { questions: 200, items: 70 },
  'ccdv-p-hard': { questions: 70, items: 70 },
}

describe('exam registry', () => {
  test('lists the seven exams once each', () => {
    expect(EXAMS.map(e => e.id).sort()).toEqual(Object.keys(EXPECTED).sort())
  })

  test('every exam has its metadata and a 720/1000 pass mark shown at 72%', () => {
    for (const e of EXAMS) {
      expect(e.name.length).toBeGreaterThan(0)
      expect(e.guideVersion.length).toBeGreaterThan(0)
      expect(e.items).toBe(EXPECTED[e.id]?.items)
      expect(e.minutes).toBe(120)
      expect([e.passScore, e.maxScore, e.passPercent]).toEqual([720, 1000, 72])
    }
  })

  test('domain weights sum to 100 in every exam', () => {
    for (const e of EXAMS) {
      // In tenths of a percent, so decimal weights add up exactly.
      expect(e.domains.reduce((sum, d) => sum + Math.round(d.weight * 10), 0)).toBe(1000)
    }
  })

  test('each exam holds its own questions, and every domain exists in that exam', () => {
    for (const e of EXAMS) {
      const questions = questionsFor(e.id)
      expect(questions).toHaveLength(EXPECTED[e.id]?.questions ?? -1)
      const domains = new Set(e.domains.map(d => d.name))
      expect(questions.filter(q => !domains.has(q.domain)).map(q => q.id)).toEqual([])
    }
  })

  test('every question can be answered', () => {
    for (const e of EXAMS) {
      for (const q of questionsFor(e.id)) {
        expect(q.options).toHaveLength(4)
        expect(new Set(q.correct).size).toBe(q.pick)
        expect(q.correct.filter(c => c < 0 || c > 3)).toEqual([])
      }
    }
  })

  test('ids are `<exam>:<number>` and unique across all exams', () => {
    const seen = new Set<string>()
    for (const e of EXAMS) {
      for (const q of questionsFor(e.id)) {
        expect(q.id.slice(0, q.id.indexOf(':'))).toBe(e.id)
        expect(q.id.slice(q.id.indexOf(':') + 1)).toMatch(/^\d{3}$/)
        expect(seen.has(q.id)).toBe(false)
        seen.add(q.id)
        expect(questionById(q.id)).toBe(q)
      }
    }
    expect(seen.size).toBe(1246)
  })

  test('the bank fields beyond the July set are kept', () => {
    const q = questionById('ccar-f:001')
    expect(q?.skill).toBeDefined()
    expect(q?.scenario).toBe('Customer Support Resolution Agent')
    expect(q?.sources?.length).toBeGreaterThan(0)
    // Only the questions the sources don't settle are still marked.
    expect(EXAMS.flatMap(e => questionsFor(e.id)).filter(one => one.unverified).map(one => one.id)).toEqual([
      'ccdv-p:172',
      'ccar-f:049',
    ])
  })

  test('practice still draws from the July-guide profile only', () => {
    expect(DEFAULT_EXAM_ID).toBe(JULY)
    expect(examById(JULY)?.name).toBe('Developer – Foundations (July 2026 guide)')
    expect(QUESTIONS).toBe(questionsFor(JULY))
    expect(ALL_IDS).toEqual(QUESTIONS.map(q => q.id))
    expect(eligibleIds(0)).toEqual(ALL_IDS)
  })

  test('July ids keep the old numbers', () => {
    expect(QUESTIONS.map(q => q.id)).toEqual(
      Array.from({ length: 176 }, (_, i) => `${JULY}:${String(i + 1).padStart(3, '0')}`),
    )
  })
})

describe('saved deck', () => {
  test('maps old numeric ids to July ids, keeping order, and keeps new ids', () => {
    expect(readDeck([12, 1, 176, `${JULY}:005`, null])).toEqual([
      `${JULY}:012`,
      `${JULY}:001`,
      `${JULY}:176`,
      `${JULY}:005`,
    ])
  })
})
