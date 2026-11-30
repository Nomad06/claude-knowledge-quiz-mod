/** A question on screen: `order[i]` is the original option index drawn at position i. */
export type QuizQuestionPanel = {
  kind: 'question'
  qid: string
  order: number[]
  /** Chosen positions on screen (indexes into the shuffled order). */
  selected: number[]
  isGraded: boolean
  isCorrect: boolean
}

export type QuizDomainRow = { domain: string; correct: number; answered: number }

/** The /quiz-stats view, a snapshot taken when the command ran. */
export type QuizStatsPanel = {
  kind: 'stats'
  answered: number
  correct: number
  streak: number
  weakest: QuizDomainRow[]
  examName: string
  /** The set filter in words; null for an exam without practice sets. */
  setLabel: string | null
  isPaused: boolean
}

/** The /quiz-exam picker. */
export type QuizExamsPanel = { kind: 'exams'; current: string }

export type QuizPanel = QuizQuestionPanel | QuizStatsPanel | QuizExamsPanel | null

declare module 'claude-code' {
  interface PluginState {
    'task-quiz': {
      /** What the band above the prompt shows; null shows nothing. */
      panel: QuizPanel
      /** The status line text, e.g. `Quiz 12/15 · streak 4`. */
      summary: string
    }
  }
}
