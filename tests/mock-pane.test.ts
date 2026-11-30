import { expect, mock as kit, test } from 'claude-code/testing'
import type { On, PromptSubmitInput } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import type { QuizPanel, SavedMock } from '../types'
import { drawMock, flagItem, goTo, selectOption } from '../hooks/mock'
import { present, questionById, seededRng } from '../hooks/quiz'
import { examById } from '../hooks/registry'

const JULY = 'ccdv-f-2026-07'
const MINUTE = 60_000

const PANE = {
  plugin: 'task-quiz',
  component: 'Pane',
  requestId: 'task-quiz-mock',
  props: {
    title: 'Mock exam',
    isFocused: true,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

function world(on: On, entries: Record<string, unknown> = {}, isPlaced = true) {
  const clock = kit.clock(on, { now: 1_000_000 })
  const store = new Map(Object.entries(entries))
  const arrived: PromptSubmitInput[] = []
  const panels: QuizPanel[] = []
  const toasts: string[] = []
  const opened: string[] = []
  on('store.get', ($, e) => ({ value: store.get(e.key) }))
  on('store.set', ($, e) => {
    store.set(e.key, JSON.parse(JSON.stringify(e.value)))
    return { value: undefined }
  })
  on('store.delete', ($, e) => {
    store.delete(e.key)
    return { value: undefined }
  })
  on('prompt.submit', ($, e) => {
    arrived.push(e)
    return { text: e.text }
  })
  on('state.set', { plugin: 'task-quiz', key: 'panel' }, async ($, e, next) => {
    const result = await next(e)
    if (result.value?.isSet) panels.push(e.value as QuizPanel)
    return result
  })
  on('session.surfaces', () => ({ value: [] }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', ($, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.open', ($, e) => {
    opened.push(e.id)
    return { value: isPlaced ? { isPlaced: true } : { isPlaced: false, reason: 'too narrow' } }
  })
  on('ui.close', () => ({ value: undefined }))
  on('ui.panes', () => ({ value: [] }))
  const saved = () => store.get('mock') as SavedMock | undefined
  return { clock, store, arrived, panels, toasts, opened, saved, panel: () => panels[panels.length - 1] ?? null }
}

const command = (name: string, args = '') =>
  ({ command: name, args, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 100 } }) as const
const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' } }) as const

/** Closes the running mock the way its "Pause and close" button does. */
async function pause($: Engine) {
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'pause' })
  await ui.unmount()
}

/** A mock as an earlier session left it: 90 minutes left, on item 3, with one answer and a flag. */
function leftBehind(): SavedMock {
  let m = drawMock(examById(JULY)!, seededRng(9), 'old-run')
  m = selectOption(m, 2, 1)
  m = flagItem(m, 2)
  return { ...goTo(m, 2), remainingMs: 90 * MINUTE }
}

test('/quiz-mock draws a pack for the chosen exam and opens its own pane', async ($, on) => {
  const w = world(on, { exam: 'ccar-f' })
  const answer = await $.command.run(command('quiz-mock'))
  expect(answer.text).toBeUndefined()
  expect(w.opened).toContain('task-quiz-mock')
  expect(w.saved()?.examId).toBe('ccar-f')
  expect(w.saved()?.items).toHaveLength(60)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ key: 'position' }))?.text).toContain('Question 1 of 60')
  expect((await ui.find({ key: 'time' }))?.text).toContain('120 min left')
  await ui.unmount()
})

test('a pane that cannot be drawn starts no mock and keeps the saved one', async ($, on) => {
  const before = leftBehind()
  const w = world(on, { mock: before }, false)
  await $.command.run(command('quiz-mock', 'new'))
  await $.command.run(command('quiz-mock', 'resume'))
  await w.clock.advance(10 * MINUTE)
  expect(w.saved()).toEqual(before)
  expect(w.toasts.join(' ')).toContain('too narrow')
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`answers, flags and moves are saved, with no feedback before submit (${surface})`, async ($, on) => {
    const w = world(on)
    await $.command.run(command('quiz-mock'))
    const ui = await $.ui.mount({ ...PANE, surface })
    const first = w.saved()!.items[0]!
    const q = questionById(first.qid)!
    for (const pos of present(q, first.order).correct) await ui.press({ key: `pick-${pos}` })
    expect(w.saved()!.items[0]!.selected.length).toBe(q.pick)
    for (const gone of ['verdict', 'explanation', 'score']) expect(await ui.find({ key: gone })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /^\s*(✓|✗|→|Correct\.|Not quite)/ })).toBeUndefined()
    expect(w.store.has(`stats:${JULY}`)).toBe(false)

    await ui.press({ key: 'flag' })
    expect(w.saved()!.items[0]!.flagged).toBe(true)
    await ui.press({ key: 'next' })
    expect(w.saved()!.at).toBe(1)
    await ui.press({ key: 'prev' })
    expect(w.saved()!.at).toBe(0)

    await ui.press({ key: 'review' })
    expect((await ui.find({ key: 'go-0' }))?.text).toContain('1●⚑')
    expect((await ui.find({ key: 'go-1' }))?.text).toContain('2·')
    await ui.press({ key: 'go-52' })
    expect(w.saved()!.at).toBe(52)
    await ui.unmount()
  })

  test(`submit confirms unanswered items, then shows the result (${surface})`, async ($, on) => {
    const w = world(on)
    await $.command.run(command('quiz-mock'))
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'review' })
    await ui.press({ key: 'submit' })
    expect((await ui.find({ key: 'confirm-text' }))?.text).toContain('53 unanswered')
    expect(w.saved()!.isSubmitted).toBe(false)
    await ui.press({ key: 'confirm' })
    expect(w.saved()!.isSubmitted).toBe(true)
    expect((await ui.find({ key: 'score' }))?.text).toContain('0% correct (0/53)')
    expect((await ui.find({ key: 'marker' }))?.text).toContain('72%')
    expect((await ui.find({ key: 'domain-1' }))?.text).toContain('Applications and Integration: 0% (0/17)')
    expect(await ui.find({ key: 'domain-7' })).toBeDefined()
    expect(w.store.has(`stats:${JULY}`)).toBe(false)
    await ui.unmount()
  })
}

test('/quiz-mock resume brings back a mock saved by an earlier session', async ($, on) => {
  const before = leftBehind()
  const w = world(on, { mock: before, exam: 'ccdv-p' }) // another exam chosen since
  await $.command.run(command('quiz-mock', 'resume'))
  expect(w.saved()!.items).toEqual(before.items) // same questions, option order, answers, flags
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ key: 'position' }))?.text).toContain('Question 3 of 53')
  expect((await ui.find({ key: 'time' }))?.text).toContain('90 min left')
  const item = before.items[2]!
  const shown = present(questionById(item.qid)!, item.order).options
  expect((await ui.find({ key: 'pick-1' }))?.text).toContain(`[x] ${shown[1]}`)
  await ui.unmount()
})

test('the timer runs while the pane is open and stops while it is closed', async ($, on) => {
  const w = world(on)
  await $.command.run(command('quiz-mock'))
  await w.clock.advance(10 * MINUTE)
  expect(w.saved()!.remainingMs).toBe(110 * MINUTE)
  await pause($)
  await w.clock.advance(300 * MINUTE)
  expect(w.saved()!.remainingMs).toBe(110 * MINUTE)
  await $.command.run(command('quiz-mock', 'resume'))
  await w.clock.advance(5 * MINUTE)
  expect(w.saved()!.remainingMs).toBe(105 * MINUTE)
})

test('the pause button saves the time left and closes the mock', async ($, on) => {
  const w = world(on)
  await $.command.run(command('quiz-mock'))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await w.clock.advance(MINUTE + 10_000)
  await ui.press({ key: 'pause' })
  expect(w.saved()!.remainingMs).toBe(120 * MINUTE - MINUTE - 10_000)
  await w.clock.advance(60 * MINUTE)
  expect(w.saved()!.remainingMs).toBe(120 * MINUTE - MINUTE - 10_000)
  await ui.unmount()
})

test('after 120 minutes the mock submits itself and shows the result', async ($, on) => {
  const w = world(on)
  await $.command.run(command('quiz-mock'))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await w.clock.advance(120 * MINUTE)
  expect(w.saved()!.isSubmitted).toBe(true)
  expect(w.saved()!.remainingMs).toBe(0)
  expect((await ui.find({ key: 'score' }))?.text).toContain('(0/53)')
  expect(w.toasts.join(' ')).toContain('Time is up')
  await ui.unmount()
})

test('a running mock pauses practice without turning it off', async ($, on) => {
  const w = world(on, { taskCount: 4 })
  await $.command.run(command('quiz'))
  await $.command.run(command('quiz-mock'))
  expect(w.panel()).toBeNull() // the practice question on screen is closed
  await $.prompt.submit(typed('do the work'))
  await $.command.run(command('quiz'))
  expect(w.arrived.map(p => p.text)).toEqual(['do the work'])
  expect(w.panel()).toBeNull()
  expect(w.store.get('taskCount')).toBe(4)
  expect(w.store.has('paused')).toBe(false)

  await pause($)
  await $.prompt.submit(typed('more work'))
  expect(w.panel()?.kind).toBe('question')
})

test('/quiz-mock never discards an unfinished mock unless told "new"', async ($, on) => {
  const before = leftBehind()
  const w = world(on, { mock: before })
  await $.command.run(command('quiz-mock'))
  expect(w.saved()).toEqual(before)
  expect(w.toasts.join(' ')).toContain('/quiz-mock resume')
  await $.command.run(command('quiz-mock', 'new'))
  expect(w.saved()!.runId).not.toBe('old-run')
  expect(w.saved()!.remainingMs).toBe(120 * MINUTE)
})

test('resume shows a finished mock result, and says so when there is nothing', async ($, on) => {
  const w = world(on, { mock: { ...leftBehind(), isSubmitted: true } })
  await $.command.run(command('quiz-mock', 'resume'))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ key: 'score' })).toBeDefined()
  await ui.press({ key: 'close' })
  w.store.delete('mock')
  await $.command.run(command('quiz-mock', 'resume'))
  expect(w.toasts.join(' ')).toContain('No saved mock')
  await ui.unmount()
})

test('a mock taken over by another session stops here without overwriting it', async ($, on) => {
  const w = world(on)
  await $.command.run(command('quiz-mock'))
  const theirs = leftBehind()
  w.store.set('mock', theirs)
  await w.clock.advance(10 * MINUTE)
  expect(w.saved()).toEqual(theirs)
})

test('after a reload the mock is left paused, and resumes with the same time', async ($, on) => {
  const w = world(on)
  on('command.register', ($, e) => ({ value: { command: e.name } }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  await $.command.run(command('quiz-mock'))
  await w.clock.advance(MINUTE)
  // A reload keeps `$.state` and runs session.start again.
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await w.clock.advance(30 * MINUTE)
  expect(w.saved()!.remainingMs).toBe(119 * MINUTE)
  await $.prompt.submit(typed('task'))
  expect(w.panel()?.kind).toBe('question') // practice is back while the mock is paused
  await $.command.run(command('quiz-mock', 'resume'))
  await w.clock.advance(MINUTE)
  expect(w.saved()!.remainingMs).toBe(118 * MINUTE)
})

test('choosing another exam leaves the running mock on its own exam', async ($, on) => {
  const w = world(on)
  await $.command.run(command('quiz-mock'))
  await $.command.run(command('quiz-exam', 'ccar-p'))
  await w.clock.advance(MINUTE)
  expect(w.saved()!.examId).toBe(JULY)
  expect(w.saved()!.remainingMs).toBe(119 * MINUTE)
})

test('/quiz-mock with an unknown word only explains itself', async ($, on) => {
  const w = world(on)
  await $.command.run(command('quiz-mock', 'stop'))
  expect(w.saved()).toBeUndefined()
  expect(w.opened).toEqual([])
  expect(w.toasts.join(' ')).toContain('Usage: /quiz-mock')
})
