// Pure mock-exam logic: no `$`, so the tests can drive it with a seeded random source.

import type { SavedMock, SavedMockItem } from '../types'
import { isExactSet, present, questionById, shuffle, shuffleOrder, toggle } from './quiz'
import type { Rng } from './quiz'
import { examById, questionsFor } from './registry'
import type { Exam } from './registry'
import type { Question } from './questions'

/**
 * How many items each domain gets, in the exam's domain order: weight × items,
 * rounded by largest remainder so the total is exactly `items` (ties go to the
 * earlier domain). A domain short of questions passes its share to the others.
 */
export function quotas(exam: Exam, questions: readonly Question[]): number[] {
  const supply = exam.domains.map(d => questions.filter(q => q.domain === d.name).length)
  const shares = exam.domains.map(d => (d.weight * exam.items) / 100)
  const out = shares.map((share, i) => Math.min(Math.floor(share), supply[i] as number))
  const byRemainder = shares
    .map((share, i) => ({ i, rest: share - Math.floor(share) }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i)
  let left = exam.items - out.reduce((a, b) => a + b, 0)
  while (left > 0) {
    const before = left
    for (const { i } of byRemainder) {
      if (left > 0 && (out[i] as number) < (supply[i] as number)) {
        out[i] = (out[i] as number) + 1
        left--
      }
    }
    if (left === before) break // the bank is smaller than the exam
  }
  return out
}

/** A fresh pack for an exam: random within each domain, domains mixed, options shuffled. */
export function drawMock(exam: Exam, rng: Rng, runId: string): SavedMock {
  const questions = questionsFor(exam.id)
  const wanted = quotas(exam, questions)
  const picked = exam.domains.flatMap((d, i) =>
    shuffle(
      questions.filter(q => q.domain === d.name),
      rng,
    ).slice(0, wanted[i]),
  )
  return {
    examId: exam.id,
    runId,
    at: 0,
    remainingMs: exam.minutes * 60_000,
    isSubmitted: false,
    items: shuffle(picked, rng).map(q => ({ qid: q.id, order: shuffleOrder(q, rng), selected: [], flagged: false })),
  }
}

function withItem(mock: SavedMock, i: number, change: (item: SavedMockItem) => SavedMockItem): SavedMock {
  if (mock.isSubmitted || !mock.items[i]) return mock
  return { ...mock, items: mock.items.map((item, k) => (k === i ? change(item) : item)) }
}

/** Chooses an on-screen option of item `i`: pick-1 replaces, pick-2 toggles. */
export function selectOption(mock: SavedMock, i: number, pos: number): SavedMock {
  return withItem(mock, i, item => {
    const pick = questionById(item.qid)?.pick ?? 1
    return { ...item, selected: pick === 1 ? [pos] : toggle(item.selected, pos, pick) }
  })
}

export function flagItem(mock: SavedMock, i: number): SavedMock {
  return withItem(mock, i, item => ({ ...item, flagged: !item.flagged }))
}

export function goTo(mock: SavedMock, i: number): SavedMock {
  return { ...mock, at: Math.min(Math.max(i, 0), mock.items.length - 1) }
}

/** Takes `ms` off the clock. */
export function elapse(mock: SavedMock, ms: number): SavedMock {
  return { ...mock, remainingMs: Math.max(0, mock.remainingMs - Math.max(0, ms)) }
}

export function submitMock(mock: SavedMock): SavedMock {
  return mock.isSubmitted ? mock : { ...mock, isSubmitted: true }
}

/** Whether as many options are chosen as the question asks for. */
export function isAnswered(item: SavedMockItem): boolean {
  return item.selected.length === questionById(item.qid)?.pick
}

export function answeredCount(mock: SavedMock): number {
  return mock.items.filter(isAnswered).length
}

export type MockScore = {
  correct: number
  total: number
  /** Whole percent, rounded down so it never shows a pass mark that was missed. */
  percent: number
  isPass: boolean
  /** Per domain, in the exam's domain order. */
  domains: { domain: string; correct: number; total: number }[]
}

export function scoreMock(mock: SavedMock): MockScore {
  const exam = examById(mock.examId)
  const graded = mock.items.map(item => {
    const q = questionById(item.qid) as Question
    return { domain: q.domain, isCorrect: isExactSet(item.selected, present(q, item.order).correct) }
  })
  const correct = graded.filter(g => g.isCorrect).length
  const total = graded.length
  return {
    correct,
    total,
    percent: Math.floor((correct * 100) / total),
    isPass: correct * 100 >= (exam?.passPercent ?? 100) * total,
    domains: (exam?.domains ?? []).flatMap(d => {
      const rows = graded.filter(g => g.domain === d.name)
      if (rows.length === 0) return []
      return [{ domain: d.name, correct: rows.filter(g => g.isCorrect).length, total: rows.length }]
    }),
  }
}

function isIndexList(value: unknown, max: number): value is number[] {
  return (
    Array.isArray(value) &&
    value.length <= max &&
    new Set(value).size === value.length &&
    value.every(v => Number.isInteger(v) && v >= 0 && v < max)
  )
}

/** A saved mock, or undefined when there is none or it can no longer be taken. */
export function readMock(value: unknown): SavedMock | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const v = value as Partial<SavedMock>
  if (typeof v.examId !== 'string' || !examById(v.examId)) return undefined
  if (typeof v.runId !== 'string' || typeof v.isSubmitted !== 'boolean') return undefined
  if (typeof v.remainingMs !== 'number' || !Number.isFinite(v.remainingMs) || v.remainingMs < 0) return undefined
  if (!Array.isArray(v.items) || v.items.length === 0) return undefined
  if (!Number.isInteger(v.at) || (v.at as number) < 0 || (v.at as number) >= v.items.length) return undefined
  const ids = new Set(questionsFor(v.examId).map(q => q.id))
  const isGood = v.items.every(item => {
    if (typeof item !== 'object' || item === null || !ids.has(item.qid)) return false
    const q = questionById(item.qid) as Question
    return (
      typeof item.flagged === 'boolean' &&
      isIndexList(item.order, q.options.length) &&
      item.order.length === q.options.length &&
      isIndexList(item.selected, q.options.length) &&
      item.selected.length <= q.pick
    )
  })
  return isGood ? (v as SavedMock) : undefined
}
