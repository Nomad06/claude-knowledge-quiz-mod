// The exams the mod knows, and each one's question bank.

import { BANKS, EXAMS } from './banks'
import type { Exam, Question } from './types-bank'

export { EXAMS }
export type { Exam }

/** The exam practice mode uses, and the one state saved before exams existed belongs to. */
export const DEFAULT_EXAM_ID = 'ccdv-f-2026-07'

export function examById(id: string): Exam | undefined {
  return EXAMS.find(e => e.id === id)
}

export function questionsFor(examId: string): readonly Question[] {
  return BANKS[examId] ?? []
}
