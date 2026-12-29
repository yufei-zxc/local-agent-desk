import {
  applyHint, autoFillNotes, countRemainingDigits, createSudokuGame, deserializeSudoku,
  findConflicts, inSameUnit, isSolved, serializeSudoku, setCell, toggleNote, undoMove,
} from './sudoku-core.mjs'
import { injectSudokuStyles } from './sudoku-styles.mjs'

const LEVELS = { easy: '简单', medium: '中等', hard: '困难' }
const SAVE_KEY = 'sudoku-lite:v1'
const memory = new Map()

// 同步存储直接读写；异步存储串行写入，慢写期间仅保留最新快照。
function createStore(doc, api) {
  const sources = [() => api.storage, () => (doc.defaultView ?? globalThis).localStorage]
  let source = 0
  let writing = false
  let queued = null

  function access(value) {
    if (source === sources.length) {
      return value === undefined ? memory.get(SAVE_KEY) : memory.set(SAVE_KEY, value)
    }
    function fallback() {
      source++
      return access(value)
    }
    try {
      const storage = sources[source]()
      if (!storage) return fallback()
      const [read, write] = typeof storage.getItem === 'function' ? ['getItem', 'setItem'] : ['get', 'set']
      if (typeof storage[read] !== 'function' || typeof storage[write] !== 'function') return fallback()
      const result = value === undefined ? storage[read](SAVE_KEY) : storage[write](SAVE_KEY, value)
      return result?.then ? Promise.resolve(result).catch(fallback) : result
    } catch {
      return fallback()
    }
  }

  function save(game) {
    if (writing) {
      queued = game
      return
    }
    const result = access(serializeSudoku(game))
    if (!result?.then) return
    writing = true
    result.then(() => {
      writing = false
      if (queued) {
        const latest = queued
        queued = null
        save(latest)
      }
    })
  }
  return { load: () => access(), save }
}

const paths = {
  logo: 'M3 3h4v4H3z M10 3h4v4h-4z M17 3h4v4h-4z M3 10h4v4H3z M17 10h4v4h-4z M3 17h4v4H3z M10 17h4v4h-4z M17 17h4v4h-4z M12 9l3 3-3 3-3-3z',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 6.8V12l3.3 2',
  next: 'M3 10a9 9 0 0 1 15-4l2.5 2.5M21 4v5h-5 M21 14a9 9 0 0 1-15 4l-2.5-2.5M3 20v-5h5',
  check: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M8 12l2.6 2.6L16 9',
  alert: 'M12 3 2 21h20L12 3z M12 9v5 M12 17v.2',
  win: 'M9 3q1 8 7 9-6 1-7 9-1-8-7-9 6-1 7-9z M19 2v6m-3-3h6 M19 16v5m-2.5-2.5h5',
  trophy: 'M6 3h12v5a6 6 0 0 1-12 0z M6 5H2q0 7 5 7M18 5h4q0 7-5 7 M12 14v6m-4 1h8',
  note: 'M4 16 16 4q2-2 4 0t0 4L8 20l-5 1z M14 6l4 4 M13 21h8',
  auto: 'M3 18 14 7l3 3L6 21z M11 10l3 3 M6 3v5M3.5 5.5h5 M19 2v4m-2-2h4 M19 14v6m-3-3h6',
  erase: 'M3 14 14 3q1-1 2 0l5 5q1 1 0 2L10 21H7l-4-4q-1.5-1.5 0-3z M8 9l8 8M9 21h12',
  hint: 'M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9z M10 21h4',
  undo: 'M4 10h10a6 6 0 1 1 0 12h-2 M9 5l-5 5 5 5',
}

function icon(doc, name) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = doc.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('fill', name === 'logo' ? 'currentColor' : 'none')
  if (name !== 'logo') {
    svg.setAttribute('stroke', 'currentColor')
    svg.setAttribute('stroke-width', '1.8')
    svg.setAttribute('stroke-linecap', 'round')
    svg.setAttribute('stroke-linejoin', 'round')
  }
  const path = doc.createElementNS(ns, 'path')
  path.setAttribute('d', paths[name])
  svg.append(path)
  return svg
}

function formatTime(seconds) {
  const pad = n => String(n).padStart(2, '0')
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument
  const releaseStyles = injectSudokuStyles(doc)
  const store = createStore(doc, api)
  const off = []
  let disposed = false
  let game = null
  let cursor = 0
  let noteMode = false
  let solved = false
  let timer = null
  let lastTick = 0
  let lastSaved = 0

  function listen(target, event, handler) {
    target.addEventListener(event, handler)
    off.push(() => target.removeEventListener(event, handler))
  }

  function el(tag, className, text) {
    const node = doc.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }

  function button(label, action, graphic) {
    const node = el('button')
    node.type = 'button'
    if (graphic) node.append(icon(doc, graphic))
    if (label) node.append(label)
    listen(node, 'click', action)
    return node
  }

  function group(className, label) {
    const node = el('div', className)
    node.setAttribute('role', 'group')
    node.setAttribute('aria-label', label)
    return node
  }

  const shell = el('section', 'sudoku-lite')
  shell.setAttribute('aria-label', '数独')
  const panel = el('div', 'sl-panel')
  const header = el('div', 'sl-row')
  const brand = el('div', 'sl-brand')
  const logo = el('span', 'sl-logo')
  logo.append(icon(doc, 'logo'))
  brand.append(logo, '数独', el('span', 'sl-caption', 'SUDOKU LITE'))
  const clock = el('div', 'sl-clock')
  const time = el('span', '', '00:00')
  clock.setAttribute('role', 'timer')
  clock.append(icon(doc, 'clock'), time)
  header.append(brand, clock)

  const toolbar = el('div', 'sl-row sl-toolbar')
  const levels = group('sl-levels', '难度')
  const levelButtons = new Map()
  for (const [key, label] of Object.entries(LEVELS)) {
    const node = button(label, () => {
      if (key !== game.difficulty) newGame(key, 0)
    })
    levels.append(node)
    levelButtons.set(key, node)
  }
  const restart = button('重开本题', () => newGame(game.difficulty, game.index))
  restart.className = 'sl-restart'
  const next = button('换一题', () => newGame(game.difficulty, game.index + 1), 'next')
  next.className = 'sl-next'
  toolbar.append(levels, restart, next)

  const play = el('div')
  const board = group('sl-board', '数独棋盘，方向键移动，数字键填写')
  const cells = Array.from({ length: 81 }, (_, i) => {
    const node = button('', () => select(i))
    node.className = 'sl-cell'
    board.append(node)
    return node
  })
  const info = el('div', 'sl-row sl-info')
  info.setAttribute('role', 'status')
  const message = el('span', 'sl-message')
  const score = el('span', 'sl-score')
  const scoreText = el('span')
  score.append(icon(doc, 'trophy'), scoreText)
  info.append(message, score)

  const keyboard = group('sl-digits', '数字键盘')
  const digits = Array.from({ length: 9 }, (_, i) => {
    const value = i + 1
    const node = button(String(value), () => enter(value))
    const badge = el('span', 'sl-count')
    node.append(badge)
    keyboard.append(node)
    return { node, badge, value }
  })
  play.append(board, info, keyboard)

  const tools = group('sl-tools', '操作')
  const note = button('笔记', switchMode, 'note')
  const erase = button('擦除', () => enter(0), 'erase')
  const hint = button('提示', giveHint, 'hint')
  const undo = button('撤回', () => move(undoMove), 'undo')
  const auto = button('自动候选', () => move(autoFillNotes), 'auto')
  tools.append(note, erase, hint, undo, auto)
  panel.append(header, toolbar, play, tools)
  shell.append(panel)

  function drawCell(node, r, c, conflicts) {
    const value = game.board[r][c]
    const notes = game.notes[r][c]
    const fixed = game.fixed[r][c]
    const error = conflicts.has(`${r},${c}`)
    const description = value ? `${fixed ? '题面' : '已填'} ${value}` : notes.length ? `笔记 ${notes.join('、')}` : '空格'
    node.setAttribute('aria-label', `第 ${r + 1} 行第 ${c + 1} 列，${description}${error ? '，冲突' : ''}`)
    node.classList.toggle('is-fixed', fixed)
    node.classList.toggle('is-conflict', error)
    node.textContent = value || ''
    if (!notes.length) return
    const list = el('span', 'sl-notes')
    for (const n of notes) {
      const item = el('span', '', n)
      item.style.gridRow = Math.ceil(n / 3)
      item.style.gridColumn = (n - 1) % 3 + 1
      list.append(item)
    }
    node.append(list)
  }

  function select(index) {
    cursor = index
    const row = Math.floor(index / 9)
    const col = index % 9
    const value = game.board[row][col]
    cells.forEach((node, i) => {
      const r = Math.floor(i / 9)
      const c = i % 9
      node.tabIndex = i === cursor ? 0 : -1
      node.setAttribute('aria-pressed', String(i === cursor))
      node.classList.toggle('is-selected', i === cursor)
      node.classList.toggle('is-peer', inSameUnit(r, c, row, col))
      node.classList.toggle('is-match', value !== 0 && value === game.board[r][c])
    })
    const locked = solved || game.fixed[row][col]
    for (const { node } of digits) node.disabled = locked || (noteMode && !!value)
    erase.disabled = locked || (!value && !game.notes[row][col].length)
  }

  function render() {
    const { difficulty, stats, board: values } = game
    const conflicts = findConflicts(values)
    solved = isSolved(values)
    for (const [key, node] of levelButtons) node.setAttribute('aria-pressed', String(difficulty === key))
    time.textContent = formatTime(game.elapsedSeconds)
    cells.forEach((cell, i) => drawCell(cell, Math.floor(i / 9), i % 9, conflicts))
    const remaining = countRemainingDigits(values)
    for (const { node, badge, value } of digits) {
      const count = remaining[value]
      badge.textContent = count
      node.classList.toggle('is-exhausted', count === 0)
      node.setAttribute('aria-label', `数字 ${value}，剩余 ${count} 个`)
    }
    select(cursor)
    info.classList.toggle('is-error', conflicts.size > 0)
    info.classList.toggle('is-solved', solved)
    const label = solved ? '恭喜通关！' : conflicts.size ? `${conflicts.size} 格冲突` : '暂无冲突'
    if (message.textContent !== label) {
      message.replaceChildren(icon(doc, solved ? 'win' : conflicts.size ? 'alert' : 'check'), label)
    }
    scoreText.textContent = `${LEVELS[difficulty]} · 通关 ${stats[difficulty]} 次`
    note.setAttribute('aria-pressed', String(noteMode))
    note.disabled = solved
    hint.disabled = !values.some(row => row.includes(0))
    auto.disabled = hint.disabled
    undo.disabled = !game.history.length
  }

  function save() {
    lastSaved = game.elapsedSeconds
    store.save(game)
  }

  function updateClock() {
    if (timer === null) return
    const seconds = Math.floor((Date.now() - lastTick) / 1000)
    if (seconds < 1) return
    lastTick += seconds * 1000
    game = { ...game, elapsedSeconds: game.elapsedSeconds + seconds }
    time.textContent = formatTime(game.elapsedSeconds)
  }

  function stopTimer() {
    if (timer !== null) clearInterval(timer)
    timer = null
  }

  function syncTimer() {
    if (solved || doc.hidden) return stopTimer()
    if (timer !== null) return
    lastTick = Date.now()
    timer = setInterval(() => {
      updateClock()
      if (game.elapsedSeconds - lastSaved >= 5) save()
    }, 1000)
  }

  function start(state) {
    stopTimer()
    game = state
    lastSaved = state.elapsedSeconds
    noteMode = false
    cursor = Math.max(0, game.board.flat().indexOf(0))
    render()
    syncTimer()
  }

  function newGame(difficulty, index) {
    start({ ...createSudokuGame(difficulty, index), stats: game.stats })
    save()
  }

  function move(operation, ...args) {
    updateClock()
    const result = operation(game, ...args)
    if (result === game) return
    game = result
    render()
    syncTimer()
    save()
  }

  function enter(n) {
    if (solved) return
    move(noteMode && n ? toggleNote : setCell, Math.floor(cursor / 9), cursor % 9, n)
  }

  function switchMode() {
    if (solved) return
    noteMode = !noteMode
    note.setAttribute('aria-pressed', String(noteMode))
    select(cursor)
  }

  function giveHint() {
    const empty = game.board.flat().indexOf(0)
    if (empty < 0) return
    cursor = empty
    move(applyHint)
  }

  function onKey(event) {
    if (!game || event.defaultPrevented || event.isComposing || event.altKey) return
    const { key } = event
    if (event.ctrlKey || event.metaKey) {
      if (key.toLowerCase() !== 'z' || event.shiftKey) return
      move(undoMove)
    } else if (/^[0-9]$/.test(key)) enter(Number(key))
    else if (key === 'Backspace' || key === 'Delete') enter(0)
    else if (key.toLowerCase() === 'n') switchMode()
    else {
      let target = cursor
      if (key === 'ArrowLeft') target -= cursor % 9 ? 1 : 0
      else if (key === 'ArrowRight') target += cursor % 9 < 8 ? 1 : 0
      else if (key === 'ArrowUp') target -= cursor >= 9 ? 9 : 0
      else if (key === 'ArrowDown') target += cursor < 72 ? 9 : 0
      else return
      select(target)
      cells[target].focus()
    }
    event.preventDefault()
  }

  function restore(saved) {
    if (disposed) return
    start(deserializeSudoku(saved))
    shell.removeAttribute('aria-busy')
    panel.inert = false
  }

  listen(shell, 'keydown', onKey)
  listen(doc, 'visibilitychange', () => {
    if (!game) return
    updateClock()
    syncTimer()
    if (doc.hidden) save()
  })
  root.append(shell)
  const saved = store.load()
  if (saved?.then) {
    shell.setAttribute('aria-busy', 'true')
    panel.inert = true
    message.textContent = '正在恢复…'
    saved.then(restore)
  } else restore(saved)

  return {
    dispose() {
      if (disposed) return
      disposed = true
      updateClock()
      stopTimer()
      if (game) save()
      for (const remove of off) remove()
      shell.remove()
      releaseStyles()
    },
  }
}
