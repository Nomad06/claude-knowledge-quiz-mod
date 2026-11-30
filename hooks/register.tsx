import { atom, read, update } from 'claude-code'
import type { Elements, EngineInterface, PromptOrigin, Register, RenderElement } from 'claude-code'

import type { QuizExamsPanel, QuizPanel, QuizQuestionPanel, QuizStatsPanel } from '../types'
import {
  LETTERS,
  MIN_ANSWERS,
  drawFromDeck,
  eligibleIds,
  everyN,
  examIdOf,
  grade,
  hasSets,
  idsFor,
  isQuizCommand,
  parseExamArg,
  parseSetArg,
  percent,
  present,
  questionById,
  readDeck,
  readStats,
  recordAnswer,
  setLabel,
  shuffleOrder,
  summaryLine,
  toggle,
  weakestDomains,
} from './quiz'
import type { SetFilter, Stats } from './quiz'
import { DEFAULT_EXAM_ID, EXAMS, examById } from './registry'
import { drawMockPane, isMockRunning, pauseMock, restoreMock, runMockCommand } from './mock-pane'

const PANE = 'task-quiz'

const panel = atom({ plugin: 'task-quiz', key: 'panel' } as const, null)
const summary = atom({ plugin: 'task-quiz', key: 'summary' } as const, 'Quiz 0/0 · streak 0')

// $.store keys (kept across sessions).
const K = {
  exam: 'exam',
  paused: 'paused',
  set: 'set',
  tasks: 'taskCount',
} as const

/** The deck and stats are kept per exam. */
function examKey(name: keyof typeof LEGACY, examId: string): string {
  return `${name}:${examId}`
}

/**
 * Where version 0.2.0 kept the July-guide deck and stats. They are read until the
 * new key is first written and then left alone; only /quiz-reset removes them.
 */
const LEGACY = { deck: 'deck', stats: 'stats' } as const

/** Prompt origins that are the person starting a task (not a notification, peer or plugin). */
const HUMAN: ReadonlySet<PromptOrigin['kind']> = new Set(['composer', 'bridge', 'sdk', 'slack-ping'])

type $ = EngineInterface
type Table = Pick<Elements['mobile'], 'Box' | 'Text' | 'Button'>

// ── Store access ─────────────────────────────────────────────────────────

async function getPaused($: $): Promise<boolean> {
  return (await $.store.get(K.paused)) === true
}

async function getSet($: $): Promise<SetFilter> {
  const v = await $.store.get(K.set)
  return typeof v === 'number' && v >= 0 && v <= 6 ? v : 0
}

/** The chosen exam; July until one is chosen, or if the saved one is gone. */
async function getExam($: $): Promise<string> {
  const v = await $.store.get(K.exam)
  return (typeof v === 'string' ? examById(v)?.id : undefined) ?? DEFAULT_EXAM_ID
}

async function getSaved($: $, name: keyof typeof LEGACY, examId: string): Promise<unknown> {
  const saved = await $.store.get(examKey(name, examId))
  if (saved !== undefined || examId !== DEFAULT_EXAM_ID) return saved
  return $.store.get(LEGACY[name])
}

async function getStats($: $, examId: string): Promise<Stats> {
  return readStats(await getSaved($, 'stats', examId), examId)
}

/** Recomputes the status line from the store and shows it. */
async function refreshSummary($: $): Promise<void> {
  const examId = await getExam($)
  const [stats, isPaused, filter] = await Promise.all([getStats($, examId), getPaused($), getSet($)])
  const line = summaryLine(stats, isPaused, filter, examId)
  await update($, summary, () => line)
  $.ui.status(line)
}

function toast($: $, text: string): void {
  try {
    $.ui.toast(text)
  } catch {
    // A toast is a nicety; never let it break a command.
  }
}

// ── Showing a question ───────────────────────────────────────────────────

/** Surfaces with no band above the prompt get the quiz in a pane instead. */
async function openPaneIfNeeded($: $): Promise<void> {
  try {
    const surfaces = await $.session.surfaces()
    if (surfaces.some(s => s === 'mobile' || s === 'vscode')) {
      await $.ui.open({ id: PANE, title: 'Quiz' })
    }
  } catch {
    // No pane is fine: the band still draws on terminal and desktop.
  }
}

async function closePane($: $): Promise<void> {
  try {
    if ((await $.ui.panes()).some(p => p.id === PANE)) await $.ui.close({ id: PANE })
  } catch {
    // Already gone.
  }
}

/** Draws the next question from the deck (replacing whatever is on screen). */
async function showNext($: $): Promise<boolean> {
  if (await isMockRunning($)) {
    toast($, 'Practice is paused while a mock is running.')
    return true
  }
  const [examId, filter] = await Promise.all([getExam($), getSet($)])
  const deck = readDeck(await getSaved($, 'deck', examId))
  const drawn = drawFromDeck(deck, eligibleIds(filter, examId), Math.random, idsFor(examId))
  const q = drawn && questionById(drawn.id)
  if (!drawn || !q) return false
  await $.store.set(examKey('deck', examId), drawn.deck)
  const next: QuizQuestionPanel = {
    kind: 'question',
    qid: q.id,
    order: shuffleOrder(q, Math.random),
    selected: [],
    isGraded: false,
    isCorrect: false,
  }
  await update($, panel, () => next)
  await openPaneIfNeeded($)
  return true
}

/** A task started: count it, and show a question on every Nth one unless paused. */
async function onTask($: $, every: number): Promise<void> {
  if ((await getPaused($)) || (await isMockRunning($))) return
  const tasks = Number((await $.store.get(K.tasks)) ?? 0) + 1
  await $.store.set(K.tasks, tasks)
  if (tasks % every !== 0) return
  await showNext($)
}

// ── Answering ────────────────────────────────────────────────────────────

type Graded = { questionId: string; domain: string; isCorrect: boolean }

async function choose($: $, pos: number): Promise<void> {
  let graded: Graded | undefined
  await update($, panel, p => {
    graded = undefined
    if (p === null || p.kind !== 'question' || p.isGraded) return p
    const q = questionById(p.qid)
    if (!q) return p
    if (q.pick === 1) {
      const isCorrect = grade(q, p.order, [pos])
      graded = { questionId: q.id, domain: q.domain, isCorrect }
      return { ...p, selected: [pos], isGraded: true, isCorrect }
    }
    return { ...p, selected: toggle(p.selected, pos, q.pick) }
  })
  if (graded) await saveAnswer($, graded)
}

async function submit($: $): Promise<void> {
  let graded: Graded | undefined
  await update($, panel, p => {
    graded = undefined
    if (p === null || p.kind !== 'question' || p.isGraded) return p
    const q = questionById(p.qid)
    if (!q || p.selected.length !== q.pick) return p
    const isCorrect = grade(q, p.order, p.selected)
    graded = { questionId: q.id, domain: q.domain, isCorrect }
    return { ...p, isGraded: true, isCorrect }
  })
  if (graded) await saveAnswer($, graded)
}

async function saveAnswer($: $, { questionId, domain, isCorrect }: Graded): Promise<void> {
  const examId = examIdOf(questionId)
  const stats = recordAnswer(await getStats($, examId), domain, isCorrect)
  await $.store.set(examKey('stats', examId), stats)
  await refreshSummary($)
}

async function dismiss($: $): Promise<void> {
  await update($, panel, () => null)
  await closePane($)
}

// ── Choosing an exam ─────────────────────────────────────────────────────

/** Switches practice to an exam. Whatever is on screen from before is closed. */
async function selectExam($: $, examId: string): Promise<void> {
  const isChanged = examId !== (await getExam($))
  await $.store.set(K.exam, examId)
  let isClosed = false
  await update($, panel, p => {
    isClosed = p !== null && (isChanged || p.kind === 'exams')
    return isClosed ? null : p
  })
  if (isClosed) await closePane($)
  await refreshSummary($)
  toast($, `Quiz exam: ${examById(examId)?.name ?? examId}`)
}

// ── Drawing ──────────────────────────────────────────────────────────────

function drawQuestion($: $, ui: Table, p: QuizQuestionPanel, line: string): RenderElement | undefined {
  const { Box, Text, Button } = ui
  const q = questionById(p.qid)
  if (!q) return undefined
  const { options, correct } = present(q, p.order)

  const rows = options.map((text, pos) => {
    const letter = LETTERS[pos] ?? String(pos + 1)
    const isChosen = p.selected.includes(pos)
    const isRight = correct.includes(pos)
    if (p.isGraded) {
      const mark = isChosen ? (isRight ? '✓' : '✗') : isRight ? '→' : ' '
      const color = isRight ? 'success' : isChosen ? 'error' : undefined
      return (
        <Box key={`opt-${pos}`}>
          <Text color={color} bold={isRight} dimColor={!isRight && !isChosen}>
            {mark} {letter}. {text}
          </Text>
        </Box>
      )
    }
    const box = q.pick === 2 ? (isChosen ? '[x] ' : '[ ] ') : ''
    return (
      <Button key={`opt-${pos}`} plain onPress={() => choose($, pos)}>
        {box}
        <Text bold>{letter}.</Text> {text}
      </Button>
    )
  })

  return (
    <Box flexDirection="column">
      <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
        <Box key="domain">
          <Text bold color="claude">
            {q.domain}
          </Text>
        </Box>
        {(q.set ?? q.skill) !== undefined ? (
          <Box key="source">
            <Text dimColor>· {q.set ?? q.skill}</Text>
          </Box>
        ) : null}
        {q.pick === 2 ? (
          <Box key="pick2">
            <Text bold color="warning">
              · Pick 2
            </Text>
          </Box>
        ) : null}
        <Box key="summary">
          <Text dimColor>· {line}</Text>
        </Box>
      </Box>
      <Box key="question">
        <Text>{q.question}</Text>
      </Box>
      <Box flexDirection="column">{rows}</Box>
      {!p.isGraded && q.pick === 2 && p.selected.length === q.pick ? (
        <Box flexDirection="row">
          <Button key="submit" label="Submit" variant="primary" onPress={() => submit($)} />
        </Box>
      ) : null}
      {p.isGraded ? (
        <Box flexDirection="column">
          <Box key="verdict">
            <Text bold color={p.isCorrect ? 'success' : 'error'}>
              {p.isCorrect ? 'Correct.' : 'Not quite.'}
            </Text>
          </Box>
          <Box key="explanation">
            <Text dimColor>{q.explanation}</Text>
          </Box>
          <Box flexDirection="row" columnGap={1}>
            <Button key="next" label="Next question" variant="primary" onPress={() => showNext($)} />
            <Button key="dismiss" label="Dismiss" onPress={() => dismiss($)} />
          </Box>
        </Box>
      ) : null}
    </Box>
  )
}

function drawStats($: $, ui: Table, s: QuizStatsPanel): RenderElement {
  const { Box, Text, Button } = ui
  return (
    <Box flexDirection="column">
      <Box key="title">
        <Text bold color="claude">
          Quiz stats · {s.examName}
        </Text>
      </Box>
      <Box key="overall">
        <Text>
          {s.answered === 0
            ? 'No questions answered yet.'
            : `Overall ${percent(s.correct, s.answered)} (${s.correct}/${s.answered}) · streak ${s.streak}`}
        </Text>
      </Box>
      <Box key="filter">
        <Text dimColor>
          {s.setLabel === null ? 'Questions from the whole bank' : `Questions from ${s.setLabel}`}
          {s.isPaused ? ' · per-task quiz paused' : ''}
        </Text>
      </Box>
      {s.weakest.length > 0 ? <Text bold>Weakest domains</Text> : null}
      {s.answered > 0 && s.weakest.length === 0 ? (
        <Box key="too-few">
          <Text dimColor>Weak domains appear after {MIN_ANSWERS} answers in a domain.</Text>
        </Box>
      ) : null}
      {s.weakest.map((d, i) => (
        <Box key={`weak-${i}`}>
          <Text>
            {i + 1}. {d.domain}: {percent(d.correct, d.answered)} ({d.correct}/{d.answered})
          </Text>
        </Box>
      ))}
      <Box flexDirection="row">
        <Button key="dismiss" label="Dismiss" onPress={() => dismiss($)} />
      </Box>
    </Box>
  )
}

function drawExams($: $, ui: Table, p: QuizExamsPanel): RenderElement {
  const { Box, Text, Button } = ui
  return (
    <Box flexDirection="column">
      <Box key="title">
        <Text bold color="claude">
          Choose an exam
        </Text>
      </Box>
      {EXAMS.map(e => (
        <Button key={`exam-${e.id}`} plain onPress={() => selectExam($, e.id)}>
          {e.id === p.current ? '● ' : '○ '}
          <Text bold>{e.id}</Text> {e.name} · {e.items} items
        </Button>
      ))}
      <Box flexDirection="row">
        <Button key="dismiss" label="Dismiss" onPress={() => dismiss($)} />
      </Box>
    </Box>
  )
}

function drawPanel($: $, ui: Table, p: QuizPanel, line: string): RenderElement | undefined {
  if (p === null) return undefined
  if (p.kind === 'exams') return drawExams($, ui, p)
  return p.kind === 'question' ? drawQuestion($, ui, p, line) : drawStats($, ui, p)
}

// ── Hooks ────────────────────────────────────────────────────────────────

export const register: Register = (on, options) => {
  const every = everyN(options.every)

  on('session.start', async ($, e, next) => {
    // Commands run at once, even mid-turn, so the quiz never waits on a task.
    await Promise.all([
      $.command.register({ name: 'quiz', description: 'Show a practice question now', immediate: true }),
      $.command.register({
        name: 'quiz-off',
        description: 'Pause the per-task practice question',
        immediate: true,
      }),
      $.command.register({
        name: 'quiz-on',
        description: 'Resume the per-task practice question',
        immediate: true,
      }),
      $.command.register({
        name: 'quiz-stats',
        description: 'Show quiz accuracy and your 3 weakest domains',
        immediate: true,
      }),
      $.command.register({
        name: 'quiz-set',
        description: 'Limit quiz questions to one practice set',
        argumentHint: '<1-6|all>',
        immediate: true,
      }),
      $.command.register({
        name: 'quiz-exam',
        description: 'Choose which exam the quiz asks about',
        argumentHint: '[exam-id]',
        immediate: true,
      }),
      $.command.register({
        name: 'quiz-mock',
        description: 'Take a timed mock of the chosen exam',
        argumentHint: '[resume|new]',
        immediate: true,
      }),
      $.command.register({
        name: 'quiz-reset',
        description: "Clear the chosen exam's quiz stats and deck",
        immediate: true,
      }),
    ])
    try {
      await restoreMock($)
    } catch {
      // A mock that can't be restored is still saved.
    }
    await refreshSummary($)
    return next(e)
  })

  // The quiz is for the person only: the prompt goes on untouched (no text or
  // context change), and the question is drawn only after the turn has started.
  on('prompt.submit', async ($, e, next) => {
    const entered = await next(e)
    if (!HUMAN.has(e.origin.kind) || isQuizCommand(e.text) || 'drop' in entered) return entered
    try {
      await onTask($, every)
    } catch {
      // A quiz failure must never touch the task.
    }
    return entered
  }).catch(($, e, next) => next(e))

  // Commands answer with no text, so nothing about the quiz reaches the model.
  on('command.run', { command: 'quiz' }, async $ => {
    if (!(await showNext($))) toast($, 'No questions match the current set.')
    return {}
  })

  on('command.run', { command: 'quiz-off' }, async $ => {
    await $.store.set(K.paused, true)
    await refreshSummary($)
    toast($, 'Quiz paused. /quiz-on resumes it; /quiz still shows one.')
    return {}
  })

  on('command.run', { command: 'quiz-on' }, async $ => {
    await $.store.set(K.paused, false)
    await refreshSummary($)
    toast($, 'Quiz resumed.')
    return {}
  })

  on('command.run', { command: 'quiz-stats' }, async $ => {
    const examId = await getExam($)
    const [stats, isPaused, filter] = await Promise.all([getStats($, examId), getPaused($), getSet($)])
    const view: QuizStatsPanel = {
      kind: 'stats',
      answered: stats.answered,
      correct: stats.correct,
      streak: stats.streak,
      weakest: weakestDomains(stats, 3),
      examName: examById(examId)?.name ?? examId,
      setLabel: hasSets(examId) ? setLabel(filter) : null,
      isPaused,
    }
    await update($, panel, () => view)
    await openPaneIfNeeded($)
    return {}
  })

  on('command.run', { command: 'quiz-exam' }, async ($, e) => {
    if (e.args.trim() === '') {
      const picker: QuizExamsPanel = { kind: 'exams', current: await getExam($) }
      await update($, panel, () => picker)
      await openPaneIfNeeded($)
      return {}
    }
    const examId = parseExamArg(e.args)
    if (examId === undefined) toast($, `Unknown exam. Use one of: ${EXAMS.map(x => x.id).join(', ')}`)
    else await selectExam($, examId)
    return {}
  })

  on('command.run', { command: 'quiz-mock' }, async ($, e) => {
    if (await runMockCommand($, e.args, await getExam($))) await dismiss($)
    return {}
  })

  // Closing the mock's pane stops its clock.
  on('ui.close', { id: 'task-quiz-mock' }, async ($, e, next) => {
    const result = await next(e)
    try {
      await pauseMock($)
    } catch {
      // The answers are saved already; never hold up a close.
    }
    return result
  })

  on('ui.render', { component: 'Pane', requestId: 'task-quiz-mock' }, async ($, e) => drawMockPane($, $.ui.resolve(e)))

  on('command.run', { command: 'quiz-set' }, async ($, e) => {
    if (!hasSets(await getExam($))) {
      toast($, 'This exam has no practice sets; questions come from the whole bank.')
      return {}
    }
    const filter = parseSetArg(e.args)
    if (filter === undefined) {
      toast($, 'Usage: /quiz-set <1-6|all>')
      return {}
    }
    await $.store.set(K.set, filter)
    await refreshSummary($)
    toast($, `Quiz questions now come from ${setLabel(filter)}.`)
    return {}
  })

  on('command.run', { command: 'quiz-reset' }, async $ => {
    const examId = await getExam($)
    const keys = [examKey('stats', examId), examKey('deck', examId), K.tasks]
    if (examId === DEFAULT_EXAM_ID) keys.push(LEGACY.stats, LEGACY.deck)
    await Promise.all(keys.map(key => $.store.delete(key)))
    await refreshSummary($)
    toast($, `Quiz stats and deck cleared for ${examById(examId)?.name ?? examId}.`)
    return {}
  })

  // Terminal and desktop: the band above the prompt.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const p = await read($, panel)
    if (p === null) return next(e)
    const tree = drawPanel($, $.ui.resolve(e), p, await read($, summary))
    return tree ?? next(e)
  })

  // Mobile and VS Code have no band, so the quiz opens in a pane there.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const p = await read($, panel)
    if (e.surface === 'terminal' || e.surface === 'desktop') {
      return <ui.Text dimColor>The quiz is in the band above the prompt.</ui.Text>
    }
    return (
      drawPanel($, ui, p, await read($, summary)) ?? (
        <ui.Text dimColor>No question right now. /quiz shows one.</ui.Text>
      )
    )
  })

  // A phone that attaches while a question is up gets the pane too.
  on('session.attach', async ($, e, next) => {
    const result = await next(e)
    try {
      if ((await read($, panel)) !== null) await openPaneIfNeeded($)
    } catch {
      // Never hold up an attach.
    }
    return result
  })
}
