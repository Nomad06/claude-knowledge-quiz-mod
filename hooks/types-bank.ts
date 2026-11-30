export type Question = {
  /** `<exam>:<number>`, unique across all exams. */
  readonly id: string
  /** Practice set name; only the July-guide questions are split into sets. */
  readonly set?: string
  readonly domain: string
  readonly skill?: string
  /** Architect – Foundations only: one of the guide's six scenarios. */
  readonly scenario?: string
  /** How many options must be chosen: 1 or 2. */
  readonly pick: 1 | 2
  readonly question: string
  readonly options: readonly string[]
  /** 0-based indexes into `options`. */
  readonly correct: readonly number[]
  readonly explanation: string
  /** Supporting URLs. */
  readonly sources?: readonly string[]
  /** Key facts no one could confirm or rule out. */
  readonly unverified?: boolean
}

export type PracticeQuestion = Question & { readonly set: string }

export type Exam = {
  readonly id: string
  readonly name: string
  readonly guideVersion: string
  /** Questions on the real exam. */
  readonly items: number
  readonly minutes: number
  /** Scaled pass mark, out of `maxScore`. */
  readonly passScore: number
  readonly maxScore: number
  /** The pass mark as a marker on a percent-correct bar. */
  readonly passPercent: number
  /** Weights are percentages summing to 100. */
  readonly domains: readonly { readonly name: string; readonly weight: number }[]
}
