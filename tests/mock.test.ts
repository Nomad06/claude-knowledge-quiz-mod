import { describe, expect, test } from 'claude-code/testing'

import {
  answeredCount,
  drawMock,
  elapse,
  flagItem,
  goTo,
  quotas,
  readMock,
  scoreMock,
  selectOption,
  submitMock,
} from '../hooks/mock'
import { present, questionById, seededRng } from '../hooks/quiz'
import { EXAMS, examById, questionsFor } from '../hooks/registry'
import type { SavedMock } from '../types'

const draw = (examId: string, seed = 1) => drawMock(examById(examId)!, seededRng(seed), 'run-1')

/** Answers item `i` right or wrong. */
function answer(mock: SavedMock, i: number, isRight: boolean): SavedMock {
  const item = mock.items[i]!
  const q = questionById(item.qid)!
  const right = present(q, item.order).correct
  const chosen = isRight ? right : [0, 1, 2, 3].filter(p => !right.includes(p)).slice(0, q.pick)
  return chosen.reduce((m, pos) => selectOption(m, i, pos), mock)
}

describe('mock pack', () => {
  test('July splits 53 items by its weights', () => {
    const exam = examById('ccdv-f-2026-07')!
    expect(quotas(exam, questionsFor(exam.id))).toEqual([8, 17, 2, 1, 9, 6, 4, 6])
  })

  test('every exam gets a pack of its own size, with no repeats, split by weight', () => {
    for (const exam of EXAMS) {
      const wanted = quotas(exam, questionsFor(exam.id))
      expect(wanted.reduce((a, b) => a + b, 0)).toBe(exam.items)
      // Each quota is within one item of the exact weighted share.
      exam.domains.forEach((d, i) => expect(Math.abs(wanted[i]! - (d.weight * exam.items) / 100) < 1).toBe(true))
      const mock = draw(exam.id)
      expect(mock.items).toHaveLength(exam.items)
      expect(new Set(mock.items.map(i => i.qid)).size).toBe(exam.items)
      exam.domains.forEach((d, i) => {
        expect(mock.items.filter(x => questionById(x.qid)?.domain === d.name)).toHaveLength(wanted[i]!)
      })
      expect(mock.examId).toBe(exam.id)
      expect(mock.remainingMs).toBe(exam.minutes * 60_000)
    }
  })

  test('a domain with too few questions passes its share on', () => {
    const exam = { ...examById('ccdv-p')!, items: 10, domains: [{ name: 'a', weight: 80 }, { name: 'b', weight: 20 }] }
    const q = (domain: string, n: number) => ({ ...questionsFor('ccdv-p')[0]!, id: `${domain}${n}`, domain })
    expect(quotas(exam, [q('a', 1), q('a', 2), ...Array.from({ length: 20 }, (_, n) => q('b', n))])).toEqual([2, 8])
  })

  test('domains are mixed through the pack', () => {
    const domains = draw('ccdv-p').items.map(i => questionById(i.qid)!.domain)
    const changes = domains.filter((d, i) => i > 0 && d !== domains[i - 1]).length
    expect(changes).toBeGreaterThan(20)
  })
})

describe('answering', () => {
  test('pick-1 replaces the choice; pick-2 holds at most two', () => {
    const mock = draw('ccdv-p')
    const one = mock.items.findIndex(i => questionById(i.qid)!.pick === 1)
    const two = mock.items.findIndex(i => questionById(i.qid)!.pick === 2)
    expect(selectOption(selectOption(mock, one, 0), one, 2).items[one]!.selected).toEqual([2])
    let m = selectOption(mock, two, 0)
    expect(answeredCount(m)).toBe(0) // half an answer is not an answer
    m = selectOption(selectOption(m, two, 1), two, 3)
    expect(m.items[two]!.selected).toEqual([0, 1])
    expect(answeredCount(m)).toBe(1)
    expect(selectOption(m, two, 0).items[two]!.selected).toEqual([1])
  })

  test('flag, navigation and time stay in range', () => {
    const mock = draw('ccar-f')
    expect(flagItem(mock, 3).items[3]!.flagged).toBe(true)
    expect(flagItem(flagItem(mock, 3), 3).items[3]!.flagged).toBe(false)
    expect(goTo(mock, -1).at).toBe(0)
    expect(goTo(mock, 999).at).toBe(59)
    expect(elapse(mock, 90_000).remainingMs).toBe(120 * 60_000 - 90_000)
    expect(elapse(mock, 999 * 60_000).remainingMs).toBe(0)
    expect(elapse(mock, -5_000).remainingMs).toBe(mock.remainingMs)
  })

  test('nothing changes after submit', () => {
    const done = submitMock(draw('ccar-f'))
    expect(selectOption(done, 0, 0)).toBe(done)
    expect(flagItem(done, 0)).toBe(done)
  })
})

describe('score', () => {
  test('counts unanswered as wrong, per domain, against the exam pass marker', () => {
    const exam = examById('ccdv-f-2026-07')!
    let mock = draw(exam.id)
    // 39 of 53 right is 73.6%; one wrong; the rest unanswered.
    for (let i = 0; i < 39; i++) mock = answer(mock, i, true)
    mock = answer(mock, 39, false)
    const result = scoreMock(mock)
    expect([result.correct, result.total, result.percent, result.isPass]).toEqual([39, 53, 73, true])
    expect(result.domains.map(d => d.domain)).toEqual(exam.domains.map(d => d.name))
    expect(result.domains.map(d => d.total)).toEqual([8, 17, 2, 1, 9, 6, 4, 6])
    expect(result.domains.reduce((a, d) => a + d.correct, 0)).toBe(39)
  })

  test('38 of 53 is below 72% and is not rounded up to it', () => {
    let mock = draw('ccdv-f-2026-07')
    for (let i = 0; i < 38; i++) mock = answer(mock, i, true)
    const result = scoreMock(mock)
    expect([result.percent, result.isPass]).toEqual([71, false])
  })
})

describe('saved mock', () => {
  test('reads back what was saved', () => {
    const mock = flagItem(answer(draw('ccao-f'), 0, true), 1)
    expect(readMock(JSON.parse(JSON.stringify(mock)))).toEqual(mock)
  })

  test('refuses a bad shape or a question the exam does not have', () => {
    const mock = draw('ccao-f')
    const first = mock.items[0]!
    const withFirst = (item: unknown) => ({ ...mock, items: [item, ...mock.items.slice(1)] })
    for (const bad of [
      undefined,
      {},
      { ...mock, examId: 'gone' },
      { ...mock, items: [] },
      { ...mock, at: 70 },
      { ...mock, remainingMs: 'soon' },
      withFirst({ ...first, qid: 'ccdv-p:001' }),
      withFirst({ ...first, order: [0, 0, 1, 2] }),
      withFirst({ ...first, selected: [9] }),
    ]) {
      expect(readMock(bad)).toBeUndefined()
    }
  })
})
