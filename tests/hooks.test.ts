import { expect, test } from 'claude-code/testing'
import type { On, PromptSubmitInput, RenderElement } from 'claude-code'

import type { QuizPanel } from '../types'
import { present, questionById } from '../hooks/quiz'
import { EXAMS, questionsFor } from '../hooks/registry'

const BAND = {
  plugin: 'task-quiz',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: true,
    maxRows: 30,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 29 },
    view: {},
  },
} as const

type World = {
  /** Every prompt that reached the bottom (the model's side). */
  arrived: PromptSubmitInput[]
  /** Every value the plugin wrote to its `panel` state, oldest first. */
  panels: QuizPanel[]
  /** What `$.store` holds now. */
  store: Map<string, unknown>
  /** The panel as it stands now. */
  panel: () => QuizPanel
}

/** The engine beneath the plugin: a store, a quiet UI, and a prompt bottom that records what arrived. */
function world(on: On, entries: Record<string, unknown> = {}): World {
  const arrived: PromptSubmitInput[] = []
  const panels: QuizPanel[] = []
  // An in-memory `$.store` the test can read back.
  const store = new Map(Object.entries(entries))
  on('store.get', ($, e) => ({ value: store.get(e.key) }))
  on('store.set', ($, e) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', ($, e) => {
    store.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('prompt.submit', ($, e) => {
    arrived.push(e)
    return e.context === undefined ? { text: e.text } : { text: e.text, context: e.context }
  })
  on('state.set', { plugin: 'task-quiz', key: 'panel' }, async ($, e, next) => {
    const result = await next(e)
    if (result.value?.isSet) panels.push(e.value as QuizPanel)
    return result
  })
  on('session.surfaces', () => ({ value: [] }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('command.register', ($, e) => ({ value: { command: e.name } }))
  return { arrived, panels, store, panel: () => panels[panels.length - 1] ?? null }
}

const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' } }) as const

function command(name: string, args = '') {
  return {
    command: name,
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 100 },
  } as const
}

test('the submitted prompt reaches the model unchanged', async ($, on) => {
  const w = world(on)
  const text = 'Refactor the auth module.\n\nKeep the public API the same.'
  const entered = await $.prompt.submit(typed(text))

  expect(w.arrived).toHaveLength(1)
  expect(w.arrived[0]?.text).toBe(text)
  expect(w.arrived[0]?.context).toBeUndefined() // nothing added for the model
  expect(w.arrived[0]?.origin).toEqual({ kind: 'composer' })
  expect(entered).toEqual({ text })
  // ...and the person got a question for it.
  expect(w.panel()?.kind).toBe('question')
})

test('context another hook attached passes through untouched', async ($, on) => {
  const w = world(on)
  await $.prompt.submit({ ...typed('Do the thing'), context: ['from another hook'] })
  expect(w.arrived[0]?.text).toBe('Do the thing')
  expect(w.arrived[0]?.context).toEqual(['from another hook'])
})

test('prompts that are not the person starting a task get no question', async ($, on) => {
  const w = world(on)
  await $.prompt.submit({
    text: 'A background task finished',
    wait: false,
    origin: { kind: 'task-notification' },
  })
  await $.prompt.submit(typed('/quiz-stats'))
  expect(w.arrived).toHaveLength(2)
  expect(w.panels).toHaveLength(0)
})

test('every=1 (the default) shows a question on every task', async ($, on) => {
  const w = world(on)
  for (let i = 0; i < 4; i++) await $.prompt.submit(typed(`task ${i}`))
  expect(w.panels.filter(p => p?.kind === 'question')).toHaveLength(4)
  expect(w.arrived).toHaveLength(4)
})

test('every=3 shows a question on every third task only', { options: { every: 3 } }, async ($, on) => {
  const w = world(on)
  const shownOn: number[] = []
  for (let task = 1; task <= 7; task++) {
    const before = w.panels.length
    await $.prompt.submit(typed(`task ${task}`))
    if (w.panels.length > before) shownOn.push(task)
  }
  expect(shownOn).toEqual([3, 6])
  expect(w.arrived).toHaveLength(7) // every task still ran
})

test('a paused quiz shows nothing on tasks, and /quiz still shows one', async ($, on) => {
  const w = world(on, { paused: true })
  await $.prompt.submit(typed('task'))
  expect(w.panels).toHaveLength(0)
  await $.command.run(command('quiz'))
  expect(w.panel()?.kind).toBe('question')
  await $.command.run(command('quiz-on'))
  await $.prompt.submit(typed('task'))
  expect(w.panels).toHaveLength(2)
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`pick-1 grades on click and shows the explanation (${surface})`, async ($, on) => {
    const w = world(on, { deck: [1] }) // question 1 is pick-1
    await $.prompt.submit(typed('task'))
    const shown = w.panel()
    if (shown?.kind !== 'question') throw new Error('no question')
    const q = questionById(shown.qid)
    if (!q) throw new Error('unknown question')
    const right = present(q, shown.order).correct[0] as number

    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ key: 'domain' }))?.text).toContain(q.domain)
    expect((await ui.find({ key: 'question' }))?.text).toBe(q.question)
    expect(await ui.find({ key: 'pick2' })).toBeUndefined()
    expect(await ui.findAll({ type: 'Button' })).toHaveLength(4)

    await ui.press({ key: `opt-${right}` })
    expect((await ui.find({ key: 'verdict' }))?.text).toBe('Correct.')
    expect((await ui.find({ key: `opt-${right}` }))?.text).toMatch(/^✓/)
    expect((await ui.find({ key: 'explanation' }))?.text).toBe(q.explanation)
    expect((await ui.find({ key: 'summary' }))?.text).toContain('Quiz 1/1 · streak 1')
    expect(await ui.find({ key: 'next' })).toBeDefined()

    await ui.press({ key: 'dismiss' })
    expect(w.panel()).toBeNull()
    await ui.unmount()
  })

  test(`pick-2 needs both, then Submit; a half-right answer is wrong (${surface})`, async ($, on) => {
    const w = world(on, { deck: [2] }) // question 2 is pick-2
    await $.prompt.submit(typed('task'))
    const shown = w.panel()
    if (shown?.kind !== 'question') throw new Error('no question')
    const q = questionById(shown.qid)
    if (!q) throw new Error('unknown question')
    const { correct } = present(q, shown.order)
    const wrong = [0, 1, 2, 3].find(i => !correct.includes(i)) as number

    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ key: 'pick2' }))?.text).toContain('Pick 2')
    expect(await ui.find({ key: 'submit' })).toBeUndefined()

    await ui.press({ key: `opt-${correct[0]}` })
    expect(await ui.find({ key: 'submit' })).toBeUndefined() // one is not enough
    await ui.press({ key: `opt-${wrong}` })
    await ui.press({ key: 'submit' })

    expect((await ui.find({ key: 'verdict' }))?.text).toBe('Not quite.')
    expect((await ui.find({ key: `opt-${wrong}` }))?.text).toMatch(/^✗/)
    expect((await ui.find({ key: `opt-${correct[0]}` }))?.text).toMatch(/^✓/)
    expect((await ui.find({ key: `opt-${correct[1]}` }))?.text).toMatch(/^→/) // highlighted, not chosen
    expect((await ui.find({ key: 'summary' }))?.text).toContain('Quiz 0/1 · streak 0')

    // Next question replaces it with a fresh, unanswered one.
    await ui.press({ key: 'next' })
    const after = w.panel()
    expect(after?.kind === 'question' && !after.isGraded && after.qid !== q.id).toBe(true)
    await ui.unmount()
  })

  test(`pick-2 with exactly the right two is correct (${surface})`, async ($, on) => {
    const w = world(on, { deck: [2] })
    await $.command.run(command('quiz'))
    const shown = w.panel()
    if (shown?.kind !== 'question') throw new Error('no question')
    const q = questionById(shown.qid)
    if (!q) throw new Error('unknown question')
    const { correct } = present(q, shown.order)
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: `opt-${correct[1]}` })
    await ui.press({ key: `opt-${correct[0]}` })
    await ui.press({ key: 'submit' })
    expect((await ui.find({ key: 'verdict' }))?.text).toBe('Correct.')
    await ui.unmount()
  })
}

test('the pane draws the quiz on mobile', async ($, on) => {
  const w = world(on, { deck: [1] })
  await $.command.run(command('quiz'))
  expect(w.panel()?.kind).toBe('question')
  const ui = await $.ui.mount({
    plugin: 'task-quiz',
    surface: 'mobile',
    component: 'Pane',
    requestId: 'task-quiz',
    props: {
      title: 'Quiz',
      isFocused: false,
      bodyColumns: 40,
      placement: 'inline',
      scroll: { offset: 0, bodyRows: 20 },
      view: {},
    },
  })
  expect((await ui.find({ key: 'question' }))?.text).toBe(questionById('ccdv-f-2026-07:001')?.question)
  expect(await ui.findAll({ type: 'Button' })).toHaveLength(4)
  await ui.unmount()
})

test('an unanswered question is replaced when the next task starts', async ($, on) => {
  const w = world(on)
  await $.prompt.submit(typed('first task'))
  const first = w.panel()
  await $.prompt.submit(typed('second task'))
  const second = w.panel()
  if (first?.kind !== 'question' || second?.kind !== 'question') throw new Error('no question')
  expect(second.qid).not.toBe(first.qid)
  expect(second.isGraded).toBe(false)
})

test('/quiz-stats shows overall accuracy and the 3 weakest domains', async ($, on) => {
  const w = world(on, {
    stats: {
      answered: 21,
      correct: 10,
      streak: 0,
      domains: {
        // Old labels: the first two merge into one exam domain.
        'API Mechanics': { correct: 0, answered: 3 },
        'Configuration Management': { correct: 0, answered: 2 },
        'Tools & MCPs': { correct: 3, answered: 5 },
        'Prompt Engineering': { correct: 2, answered: 5 },
        'Model Selection': { correct: 5, answered: 5 },
        // Too few answers to rank, even at 0%.
        'Claude Code': { correct: 0, answered: 1 },
      },
    },
  })
  const answer = await $.command.run(command('quiz-stats'))
  expect(answer.text).toBeUndefined() // nothing for the model to read
  const view = w.panel()
  if (view?.kind !== 'stats') throw new Error('no stats view')
  expect(view.weakest.map(d => d.domain)).toEqual([
    'Applications and Integration',
    'Prompt and Context Engineering',
    'Tools and MCPs',
  ])
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ key: 'overall' }))?.text).toContain('48%')
  expect((await ui.find({ key: 'weak-0' }))?.text).toContain('Applications and Integration: 0% (0/5)')
  await ui.unmount()
})

test('/quiz-stats explains why no domain is ranked yet', async ($, on) => {
  const w = world(on, {
    stats: { answered: 4, correct: 0, streak: 0, domains: { 'Claude Code': { correct: 0, answered: 4 } } },
  })
  await $.command.run(command('quiz-stats'))
  const view = w.panel()
  if (view?.kind !== 'stats') throw new Error('no stats view')
  expect(view.weakest).toEqual([])
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ key: 'too-few' }))?.text).toContain('5 answers')
  await ui.unmount()
})

test('/quiz-set limits questions to one practice set', async ($, on) => {
  const w = world(on)
  await $.command.run(command('quiz-set', '4'))
  for (let i = 0; i < 5; i++) {
    await $.command.run(command('quiz'))
    const shown = w.panel()
    if (shown?.kind !== 'question') throw new Error('no question')
    expect(questionById(shown.qid)?.set).toBe('Practice Set IV')
  }
})

// ── State saved before ids became strings ────────────────────────────────

const JULY = 'ccdv-f-2026-07'

/** What version 0.2.0 left in the store, one domain still under an old label. */
const OLD_STATE = {
  stats: {
    answered: 12,
    correct: 7,
    streak: 3,
    domains: {
      'Tools & MCPs': { correct: 2, answered: 4 },
      'Tools and MCPs': { correct: 1, answered: 2 },
      'Claude Code': { correct: 4, answered: 6 },
    },
  },
  deck: [1, 7, 3],
  set: 0,
  taskCount: 40,
}

test('an old save carries over to the July profile with nothing lost', async ($, on) => {
  const w = world(on, OLD_STATE)
  await $.command.run(command('quiz'))
  const shown = w.panel()
  if (shown?.kind !== 'question') throw new Error('no question')
  expect(shown.qid).toBe(`${JULY}:001`) // the old deck's first card
  expect(w.store.get(`deck:${JULY}`)).toEqual([`${JULY}:007`, `${JULY}:003`])

  const q = questionById(shown.qid)
  if (!q) throw new Error('unknown question')
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: `opt-${present(q, shown.order).correct[0]}` })
  expect((await ui.find({ key: 'summary' }))?.text).toContain('Quiz 8/13 · streak 4')
  await ui.unmount()

  expect(w.store.get(`stats:${JULY}`)).toEqual({
    answered: 13,
    correct: 8,
    streak: 4,
    domains: {
      'Tools and MCPs': { correct: 3, answered: 6 },
      'Claude Code': { correct: 4, answered: 6 },
      [q.domain]: { correct: 1, answered: 1 },
    },
  })
  // The old keys stay as they were.
  expect(w.store.get('stats')).toEqual(OLD_STATE.stats)
  expect(w.store.get('deck')).toEqual(OLD_STATE.deck)
  expect(w.store.get('taskCount')).toBe(40)
})

test('once migrated, the new deck is used and the old one is not read again', async ($, on) => {
  const w = world(on, OLD_STATE)
  for (const id of ['001', '007', '003']) {
    await $.command.run(command('quiz'))
    const shown = w.panel()
    expect(shown?.kind === 'question' && shown.qid).toBe(`${JULY}:${id}`)
  }
  expect(w.store.get(`deck:${JULY}`)).toEqual([])
})

test('/quiz-reset clears old and new saves, so old stats do not come back', async ($, on) => {
  const w = world(on, { ...OLD_STATE, [`stats:${JULY}`]: OLD_STATE.stats, [`deck:${JULY}`]: [] })
  await $.command.run(command('quiz-reset'))
  expect([...w.store.keys()]).toEqual(['set'])
  await $.command.run(command('quiz-stats'))
  const view = w.panel()
  expect(view?.kind === 'stats' && view.answered).toBe(0)
})

// ── Choosing an exam ─────────────────────────────────────────────────────

function shownQuestion(w: World) {
  const shown = w.panel()
  if (shown?.kind !== 'question') throw new Error('no question')
  const q = questionById(shown.qid)
  if (!q) throw new Error('unknown question')
  return { shown, q, right: present(q, shown.order).correct }
}

test('with no exam chosen, practice uses July and stores no choice', async ($, on) => {
  const w = world(on)
  await $.command.run(command('quiz'))
  expect(shownQuestion(w).q.id.startsWith(`${JULY}:`)).toBe(true)
  expect(w.store.has('exam')).toBe(false)
})

test('an unknown saved exam falls back to July', async ($, on) => {
  const w = world(on, { exam: 'gone' })
  await $.command.run(command('quiz'))
  expect(shownQuestion(w).q.id.startsWith(`${JULY}:`)).toBe(true)
})

test('/quiz-exam <id> switches practice to that exam and drops the question on screen', async ($, on) => {
  const w = world(on)
  await $.command.run(command('quiz'))
  const answer = await $.command.run(command('quiz-exam', ' CCDV-P '))
  expect(answer.text).toBeUndefined()
  expect(w.store.get('exam')).toBe('ccdv-p')
  expect(w.panel()).toBeNull()
  await $.prompt.submit(typed('task'))
  expect(shownQuestion(w).q.id.startsWith('ccdv-p:')).toBe(true)
})

test('/quiz-exam with an unknown id changes nothing', async ($, on) => {
  const w = world(on, { exam: 'ccar-f' })
  await $.command.run(command('quiz-exam', 'nope'))
  expect(w.store.get('exam')).toBe('ccar-f')
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`/quiz-exam alone lists every exam to pick from (${surface})`, async ($, on) => {
    const w = world(on)
    await $.command.run(command('quiz-exam'))
    expect(w.panel()).toEqual({ kind: 'exams', current: JULY })
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await ui.findAll({ type: 'Button' })).toHaveLength(EXAMS.length + 1) // plus Dismiss
    await ui.press({ key: 'exam-ccao-f' })
    expect(w.store.get('exam')).toBe('ccao-f')
    expect(w.panel()).toBeNull()
    await ui.unmount()
  })
}

test('another exam never repeats a question and keeps its own deck', async ($, on) => {
  const w = world(on, { exam: 'ccdv-p', [`deck:${JULY}`]: [`${JULY}:004`] })
  const seen = new Set<string>()
  for (let i = 0; i < questionsFor('ccdv-p').length; i++) {
    await $.command.run(command('quiz'))
    seen.add(shownQuestion(w).q.id)
    const deck = w.store.get('deck:ccdv-p') as string[]
    expect(deck.every(id => id.startsWith('ccdv-p:'))).toBe(true)
    expect(deck).toHaveLength(200 - seen.size)
  }
  expect(seen.size).toBe(200)
  expect(w.store.get(`deck:${JULY}`)).toEqual([`${JULY}:004`]) // July's deck is untouched
})

test('another exam does not read the old July save', async ($, on) => {
  const w = world(on, { ...OLD_STATE, exam: 'ccdv-p' })
  await $.command.run(command('quiz-stats'))
  const view = w.panel()
  expect(view?.kind === 'stats' && view.answered).toBe(0)
  await $.command.run(command('quiz'))
  expect(shownQuestion(w).q.id.startsWith('ccdv-p:')).toBe(true)
})

test('stats are kept per exam and /quiz-stats follows the chosen one', async ($, on) => {
  const w = world(on, OLD_STATE)
  await $.command.run(command('quiz-exam', 'ccdv-f'))
  await $.command.run(command('quiz'))
  const { q, right } = shownQuestion(w)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  for (const pos of right) await ui.press({ key: `opt-${pos}` })
  if (q.pick === 2) await ui.press({ key: 'submit' })
  expect((await ui.find({ key: 'summary' }))?.text).toContain('Quiz 1/1 · streak 1 · CCDV-F')
  expect(w.store.get('stats:ccdv-f')).toEqual({
    answered: 1,
    correct: 1,
    streak: 1,
    domains: { [q.domain]: { correct: 1, answered: 1 } },
  })
  expect(w.store.has(`stats:${JULY}`)).toBe(false)

  await $.command.run(command('quiz-stats'))
  expect((await ui.find({ key: 'title' }))?.text).toContain('Claude Certified Developer – Foundations')
  expect((await ui.find({ key: 'overall' }))?.text).toContain('1/1')
  expect((await ui.find({ key: 'filter' }))?.text).not.toContain('sets')

  await $.command.run(command('quiz-exam', JULY))
  await $.command.run(command('quiz-stats'))
  expect((await ui.find({ key: 'title' }))?.text).toContain('July 2026 guide')
  expect((await ui.find({ key: 'overall' }))?.text).toContain('7/12')
  await ui.unmount()
})

test('domain names of other exams are left as the bank spells them', async ($, on) => {
  const w = world(on, {
    exam: 'ccdv-f',
    'stats:ccdv-f': { answered: 5, correct: 0, streak: 0, domains: { 'Tools and MCP': { correct: 0, answered: 5 } } },
  })
  await $.command.run(command('quiz-stats'))
  const view = w.panel()
  expect(view?.kind === 'stats' && view.weakest.map(d => d.domain)).toEqual(['Tools and MCP'])
})

test('a question without a practice set shows its skill instead', async ($, on) => {
  const w = world(on, { exam: 'ccar-f' })
  await $.command.run(command('quiz'))
  const { q } = shownQuestion(w)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ key: 'source' }))?.text).toBe(`· ${q.skill}`)
  await ui.unmount()
})

test('/quiz-set applies to July only and is ignored by other exams', async ($, on) => {
  const w = world(on, { exam: 'ccao-f', set: 4 })
  await $.command.run(command('quiz'))
  expect(shownQuestion(w).q.id.startsWith('ccao-f:')).toBe(true)
  await $.command.run(command('quiz-set', '2'))
  expect(w.store.get('set')).toBe(4)
})

test('/quiz-reset on another exam leaves July, old saves included, alone', async ($, on) => {
  const w = world(on, { ...OLD_STATE, exam: 'ccdv-p', 'stats:ccdv-p': OLD_STATE.stats, 'deck:ccdv-p': [] })
  await $.command.run(command('quiz-reset'))
  expect(w.store.has('stats:ccdv-p')).toBe(false)
  expect(w.store.has('deck:ccdv-p')).toBe(false)
  expect(w.store.get('stats')).toEqual(OLD_STATE.stats)
  expect(w.store.get('deck')).toEqual(OLD_STATE.deck)
  expect(w.store.get('exam')).toBe('ccdv-p')
})

test('a question left on screen by version 0.2.0 is dropped without breaking the band', async ($, on) => {
  const w = world(on)
  // What the old code kept in `$.state`, which outlives a reload: a numeric id.
  const old = { kind: 'question', qid: 5, order: [0, 1, 2, 3], selected: [], isGraded: false, isCorrect: false }
  on('state.get', { plugin: 'task-quiz', key: 'panel' }, () => ({ value: { value: old, version: 1 } }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return h(Text, {}, 'engine') as RenderElement
  })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
  expect(w.panels).toHaveLength(0)
  await ui.unmount()
})
