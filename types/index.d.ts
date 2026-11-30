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

export type SavedMockItem = {
  qid: string
  /** `order[pos]` is the original option index drawn at position `pos`. */
  order: number[]
  /** Chosen positions on screen. */
  selected: number[]
  flagged: boolean
}

/** A mock exam as it is saved: enough to carry on after a restart. */
export type SavedMock = {
  examId: string
  /** Changes each time the mock is started or resumed, so only one session runs it. */
  runId: string
  /** The item on screen. */
  at: number
  /** Time left; it only runs down while the mock is open. */
  remainingMs: number
  isSubmitted: boolean
  items: SavedMockItem[]
}

/** The mock pane: `since` is when `mock.remainingMs` was last brought up to date. */
export type QuizMockPane = {
  mock: SavedMock
  view: 'question' | 'review' | 'confirm'
  since: number
}

declare module 'claude-code' {
  interface PluginState {
    'task-quiz': {
      /** What the band above the prompt shows; null shows nothing. */
      panel: QuizPanel
      /** The mock on screen in this session; null when none is running or shown. */
      mock: QuizMockPane | null
      /** The status line text, e.g. `Quiz 12/15 · streak 4`. */
      summary: string
    }
  }
}
