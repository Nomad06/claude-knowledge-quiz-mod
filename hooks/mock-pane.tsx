// The mock exam: its saved run, its timer and its pane.

import { atom, read, update } from 'claude-code'
import type { Elements, EngineInterface, RenderElement, Timer } from 'claude-code'

import type { QuizMockPane, SavedMock } from '../types'
import {
  answeredCount,
  drawMock,
  elapse,
  flagItem,
  goTo,
  isAnswered,
  readMock,
  scoreMock,
  selectOption,
  submitMock,
} from './mock'
import { LETTERS, percent, present, questionById } from './quiz'
import { examById } from './registry'

const MOCK_PANE = 'task-quiz-mock'

/** The one saved mock, kept across sessions. */
const KEY = 'mock'

/** How often a running mock takes time off the clock and saves it. */
const TICK_MS = 30_000

/** Cells in the result's score bar. */
const BAR = 25

// Non-null and not submitted means a mock is running in this session.
const mockPane = atom({ plugin: 'task-quiz', key: 'mock' } as const, null)

type $ = EngineInterface
type Table = Pick<Elements['mobile'], 'Box' | 'Text' | 'Button'>
type View = QuizMockPane['view']

let timer: Timer | undefined
let queue: Promise<unknown> = Promise.resolve()

/** Runs reads-then-writes of the saved mock one at a time, so quick presses both land. */
function serial<T>(job: () => Promise<T>): Promise<T> {
  const done = queue.then(job)
  queue = done.catch(() => undefined)
  return done
}

function stopTimer(): void {
  timer?.cancel()
  timer = undefined
}

function startTimer($: $): void {
  stopTimer()
  timer = $.clock.every(TICK_MS, () => void act($, m => m))
}

async function closePane($: $): Promise<void> {
  try {
    await $.ui.close({ id: MOCK_PANE })
  } catch {
    // Already gone.
  }
}

export async function isMockRunning($: $): Promise<boolean> {
  const p = await read($, mockPane)
  return p !== null && !p.mock.isSubmitted
}

/**
 * Applies a change to the running mock after taking the time that has passed off
 * the clock, saves it, and submits it if the time is up. It stops here, saving
 * nothing, if another session has taken the saved mock over.
 */
async function act($: $, change: (mock: SavedMock) => SavedMock, view?: View): Promise<void> {
  const outcome = await serial(async () => {
    const p = await read($, mockPane)
    if (p === null || p.mock.isSubmitted) return 'idle'
    const saved = readMock(await $.store.get(KEY))
    if (!saved || saved.runId !== p.mock.runId) {
      stopTimer()
      await update($, mockPane, () => null)
      return 'lost'
    }
    const now = await $.clock.now()
    const timed = elapse(saved, now - p.since)
    const isOver = timed.remainingMs === 0
    const mock = isOver ? submitMock(timed) : change(timed)
    await $.store.set(KEY, mock)
    await update($, mockPane, () => ({ mock, view: view ?? p.view, since: now }))
    if (mock.isSubmitted) stopTimer()
    return isOver ? 'over' : 'saved'
  })
  // Closing waits until the queue is free: it raises ui.close, which pauses.
  if (outcome === 'lost') {
    await closePane($)
    $.ui.toast('This mock was resumed or replaced elsewhere, so it stopped here.')
  }
  if (outcome === 'over') $.ui.toast('Time is up: the mock was submitted.')
}

/** Saves the time left and stops the clock; `/quiz-mock resume` carries on. */
export async function pauseMock($: $): Promise<void> {
  await act($, m => m)
  await serial(async () => {
    stopTimer()
    await update($, mockPane, () => null)
  })
}

/** After a reload the timer is gone though the pane's state is not: leave the mock paused. */
export async function restoreMock($: $): Promise<void> {
  if (!(await isMockRunning($))) return
  stopTimer()
  await update($, mockPane, () => null)
  await closePane($)
}

/** Opens the pane; false, with a toast saying why, when nothing can draw it. */
async function openPane($: $): Promise<boolean> {
  const opened = await $.ui.open({ id: MOCK_PANE, title: 'Mock exam', focus: true })
  if (opened.isPlaced) return true
  await closePane($)
  $.ui.toast(`The mock was not started: its pane can't be shown (${opened.reason}).`)
  return false
}

/** Puts a mock on screen; an unfinished one starts its clock. */
async function show($: $, mock: SavedMock): Promise<void> {
  await serial(async () => {
    const now = await $.clock.now()
    const run = mock.isSubmitted ? mock : { ...mock, runId: `${now}-${Math.floor(Math.random() * 1e9)}` }
    if (!run.isSubmitted) await $.store.set(KEY, run)
    await update($, mockPane, () => ({ mock: run, view: 'question' as const, since: now }))
    if (run.isSubmitted) stopTimer()
    else startTimer($)
  })
}

/** `/quiz-mock [new|resume]`. True when a mock is now running. */
export async function runMockCommand($: $, arg: string, examId: string): Promise<boolean> {
  const mode = arg.trim().toLowerCase()
  if (mode !== '' && mode !== 'new' && mode !== 'resume') {
    $.ui.toast('Usage: /quiz-mock [resume|new]')
    return false
  }
  await act($, m => m) // bring a running mock's saved time up to date
  const saved = readMock(await $.store.get(KEY))
  if (mode === 'resume' && !saved) {
    $.ui.toast('No saved mock. /quiz-mock starts one.')
    return false
  }
  if (mode === '' && saved && !saved.isSubmitted) {
    $.ui.toast('A mock is unfinished: /quiz-mock resume continues it, /quiz-mock new discards it.')
    return false
  }
  const exam = examById(examId)
  if (!exam || !(await openPane($))) return false
  await pauseMock($)
  // Read again: pausing just saved the time left.
  const mock = mode === 'resume' ? readMock(await $.store.get(KEY)) : drawMock(exam, Math.random, '')
  if (!mock) return false
  await show($, mock)
  return !mock.isSubmitted
}

// ── Drawing ──────────────────────────────────────────────────────────────

function drawQuestion($: $, ui: Table, mock: SavedMock): RenderElement {
  const { Box, Text, Button } = ui
  const i = mock.at
  const item = mock.items[i]
  const q = item && questionById(item.qid)
  if (!item || !q) return <Text dimColor>This question is no longer in the bank.</Text>
  const { options } = present(q, item.order)
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
        <Box key="position">
          <Text bold color="claude">
            Question {i + 1} of {mock.items.length}
          </Text>
        </Box>
        <Box key="time">
          <Text dimColor>· {Math.ceil(mock.remainingMs / 60_000)} min left</Text>
        </Box>
        {q.pick === 2 ? (
          <Text bold color="warning">
            · Pick 2
          </Text>
        ) : null}
        {item.flagged ? <Text color="warning">· ⚑ flagged</Text> : null}
      </Box>
      <Text>{q.question}</Text>
      <Box flexDirection="column">
        {options.map((text, pos) => (
          <Button
            key={`pick-${pos}`}
            plain
            hotkey={(LETTERS[pos] ?? 'A').toLowerCase()}
            onPress={() => act($, m => selectOption(m, i, pos))}
          >
            {item.selected.includes(pos) ? '[x] ' : '[ ] '}
            {text}
          </Button>
        ))}
      </Box>
      <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
        <Button key="prev" label="Previous" hotkey="p" onPress={() => act($, m => goTo(m, i - 1))} />
        <Button key="next" label="Next" hotkey="n" variant="primary" onPress={() => act($, m => goTo(m, i + 1))} />
        <Button key="flag" label={item.flagged ? 'Unflag' : 'Flag'} hotkey="f" onPress={() => act($, m => flagItem(m, i))} />
        <Button key="review" label="Review" hotkey="r" onPress={() => act($, m => m, 'review')} />
        <Button key="pause" label="Pause and close" onPress={() => pauseAndClose($)} />
      </Box>
    </Box>
  )
}

async function pauseAndClose($: $): Promise<void> {
  await pauseMock($)
  await closePane($)
  $.ui.toast('Mock paused. /quiz-mock resume continues it.')
}

function drawReview($: $, ui: Table, mock: SavedMock): RenderElement {
  const { Box, Text, Button } = ui
  const unanswered = mock.items.length - answeredCount(mock)
  return (
    <Box flexDirection="column">
      <Text bold color="claude">
        Review · {answeredCount(mock)} of {mock.items.length} answered ·{' '}
        {Math.ceil(mock.remainingMs / 60_000)} min left
      </Text>
      <Text dimColor>● answered · ◐ one of two · · unanswered · ⚑ flagged</Text>
      <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
        {mock.items.map((item, i) => (
          <Button key={`go-${i}`} plain onPress={() => act($, m => goTo(m, i), 'question')}>
            {`${i + 1}${isAnswered(item) ? '●' : item.selected.length > 0 ? '◐' : '·'}${item.flagged ? '⚑' : ''}`}
          </Button>
        ))}
      </Box>
      <Box flexDirection="row" columnGap={1}>
        <Button key="back" label="Back to question" onPress={() => act($, m => m, 'question')} />
        <Button
          key="submit"
          label="Submit exam"
          variant="primary"
          onPress={() => (unanswered > 0 ? act($, m => m, 'confirm') : act($, submitMock))}
        />
        <Button key="pause" label="Pause and close" onPress={() => pauseAndClose($)} />
      </Box>
    </Box>
  )
}

function drawConfirm($: $, ui: Table, mock: SavedMock): RenderElement {
  const { Box, Text, Button } = ui
  return (
    <Box flexDirection="column">
      <Box key="confirm-text">
        <Text bold color="warning">
          Submit with {mock.items.length - answeredCount(mock)} unanswered? They count as wrong.
        </Text>
      </Box>
      <Box flexDirection="row" columnGap={1}>
        <Button key="back" label="Keep working" variant="primary" onPress={() => act($, m => m, 'review')} />
        <Button key="confirm" label="Submit anyway" onPress={() => act($, submitMock)} />
      </Box>
    </Box>
  )
}

function drawResult($: $, ui: Table, mock: SavedMock): RenderElement {
  const { Box, Text, Button } = ui
  const exam = examById(mock.examId)
  const result = scoreMock(mock)
  const mark = Math.round(((exam?.passPercent ?? 0) * BAR) / 100)
  const filled = Math.round((result.correct * BAR) / result.total)
  const cells: string[] = Array.from({ length: BAR }, (_, i) => (i < filled ? '█' : '░'))
  cells.splice(mark, 0, '│')
  return (
    <Box flexDirection="column">
      <Text bold color="claude">
        Mock result · {exam?.name} · {exam?.guideVersion}
      </Text>
      <Box key="score">
        <Text bold color={result.isPass ? 'success' : 'error'}>
          {result.percent}% correct ({result.correct}/{result.total})
        </Text>
      </Box>
      <Box key="marker">
        <Text>
          {cells.join('')} {result.isPass ? 'at or above' : 'below'} the {exam?.passPercent}% pass marker
        </Text>
      </Box>
      <Text dimColor>The real exam reports a scaled score, so the marker is only a guide.</Text>
      <Text bold>By domain</Text>
      {result.domains.map((d, i) => (
        <Box key={`domain-${i}`}>
          <Text>
            {d.domain}: {percent(d.correct, d.total)} ({d.correct}/{d.total})
          </Text>
        </Box>
      ))}
      <Box flexDirection="row">
        <Button
          key="close"
          label="Close"
          onPress={async () => {
            await update($, mockPane, () => null)
            await closePane($)
          }}
        />
      </Box>
    </Box>
  )
}

export async function drawMockPane($: $, ui: Table): Promise<RenderElement> {
  const p = await read($, mockPane)
  if (p === null) return <ui.Text dimColor>No mock is running. /quiz-mock starts or resumes one.</ui.Text>
  if (p.mock.isSubmitted) return drawResult($, ui, p.mock)
  if (p.view === 'review') return drawReview($, ui, p.mock)
  return p.view === 'confirm' ? drawConfirm($, ui, p.mock) : drawQuestion($, ui, p.mock)
}
