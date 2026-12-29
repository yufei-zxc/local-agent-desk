const indices = [0, 1, 2, 3, 4, 5, 6, 7, 8]
const digits = indices.map(i => i + 1)

function grid(makeCell) {
  return indices.map(r => indices.map(c => makeCell(r, c)))
}

function decode(digits) {
  const clean = digits.replace(/\s+/g, '')
  const rows = grid((r, c) => Number(clean[r * 9 + c]))
  return Object.freeze(rows.map(row => Object.freeze(row)))
}

function entry(puzzle, solution) {
  return Object.freeze({ puzzle: decode(puzzle), solution: decode(solution) })
}

// 题面在离线筛选时按解题技巧分级。运行时只展开数据，不搜索答案。
export const PUZZLES = Object.freeze({
  easy: Object.freeze([
    entry(
      '500 903 018 820 700 503 010 028 760 940 087 050 038 000 490 070 490 036 094 170 080 701 009 024 380 604 001',
      '567 943 218 829 716 543 413 528 769 946 387 152 138 265 497 275 491 836 694 172 385 751 839 624 382 654 971',
    ),
    entry(
      '004 018 060 050 640 218 010 000 540 305 960 100 640 080 052 001 054 906 098 000 030 162 037 090 070 890 600',
      '234 518 769 957 643 218 816 279 543 385 962 174 649 781 352 721 354 986 598 126 437 162 437 895 473 895 621',
    ),
    entry(
      '006 195 070 900 040 030 025 003 690 590 001 380 084 000 120 031 800 045 063 900 850 050 060 003 010 538 700',
      '346 195 278 978 642 531 125 783 694 597 421 386 684 359 127 231 876 945 763 914 852 859 267 413 412 538 769',
    ),
  ]),
  medium: Object.freeze([
    entry(
      '050 184 203 000 075 900 004 203 000 010 040 006 006 518 300 500 020 010 000 801 700 002 450 000 705 932 080',
      '659 184 273 231 675 948 874 293 165 318 749 526 426 518 397 597 326 814 943 861 752 182 457 639 765 932 481',
    ),
    entry(
      '000 540 013 060 007 024 001 000 009 805 091 207 100 000 006 604 730 901 700 000 100 980 200 070 410 075 000',
      '278 549 613 369 187 524 541 326 789 835 691 247 197 452 836 624 738 951 753 864 192 986 213 475 412 975 368',
    ),
    entry(
      '806 900 004 000 020 360 000 170 285 500 009 800 004 080 500 008 500 006 167 035 000 083 060 000 400 008 603',
      '826 953 174 715 824 369 349 176 285 531 649 827 674 382 591 298 517 436 167 235 948 983 461 752 452 798 613',
    ),
  ]),
  hard: Object.freeze([
    entry(
      '000 050 408 104 092 005 000 001 020 300 020 100 080 070 060 001 080 007 070 400 000 900 260 704 608 030 000',
      '792 356 418 134 892 675 856 741 923 367 524 189 489 173 562 521 689 347 273 415 896 915 268 734 648 937 251',
    ),
    entry(
      '051 008 302 000 005 060 002 060 084 070 010 000 400 000 006 000 050 020 580 020 900 020 500 000 106 400 230',
      '651 948 372 847 235 169 932 761 584 278 619 453 415 372 896 369 854 721 583 126 947 724 593 618 196 487 235',
    ),
    entry(
      '050 002 090 900 060 040 203 000 001 385 000 000 000 827 000 000 000 869 100 000 903 030 040 005 090 200 070',
      '856 412 397 971 365 248 243 789 651 385 694 712 619 827 534 427 153 869 164 578 923 732 946 185 598 231 476',
    ),
  ]),
})

const HISTORY_LIMIT = 64
const isIndex = n => Number.isInteger(n) && n >= 0 && n < 9
const isDigit = n => Number.isInteger(n) && n >= 1 && n <= 9
const isNine = a => Array.isArray(a) && a.length === 9
const isGrid = a => isNine(a) && indices.every(i => isNine(a[i]))

export function inSameUnit(r, c, row, col) {
  return r === row || c === col ||
    (Math.floor(r / 3) === Math.floor(row / 3) && Math.floor(c / 3) === Math.floor(col / 3))
}

// 忽略目标格原有的值，因此也可以检查已填数字。
export function isValidPlacement(board, row, col, num) {
  if (!isIndex(row) || !isIndex(col) || !isDigit(num) || !isGrid(board)) return false
  const top = row - row % 3
  const left = col - col % 3
  for (let i = 0; i < 9; i++) {
    if (i !== col && board[row][i] === num) return false
    if (i !== row && board[i][col] === num) return false
    const r = top + Math.floor(i / 3)
    const c = left + i % 3
    if ((r !== row || c !== col) && board[r][c] === num) return false
  }
  return true
}

export function computeCandidates(board, row, col) {
  if (!isIndex(row) || !isIndex(col) || board?.[row]?.[col] !== 0) return []
  return digits.filter(n => isValidPlacement(board, row, col, n))
}

export function countRemainingDigits(board) {
  const remaining = Object.fromEntries(digits.map(n => [n, 9]))
  for (const row of board) {
    for (const n of row) {
      if (isDigit(n) && remaining[n] > 0) remaining[n]--
    }
  }
  return remaining
}

export function findConflicts(board) {
  const conflicts = new Set()
  board.forEach((row, r) => row.forEach((num, c) => {
    if (num !== 0 && !isValidPlacement(board, r, c, num)) conflicts.add(`${r},${c}`)
  }))
  return conflicts
}

export function isSolved(board) {
  return isGrid(board) && board.every(row => indices.every(c => isDigit(row[c]))) && findConflicts(board).size === 0
}

export function createSudokuGame(difficulty = 'easy', index = 0) {
  if (typeof difficulty !== 'string' || !Object.hasOwn(PUZZLES, difficulty)) difficulty = 'easy'
  const pool = PUZZLES[difficulty]
  index = Number.isSafeInteger(index) && index >= 0 ? index % pool.length : 0
  const { puzzle, solution } = pool[index]
  return {
    difficulty, index, solution,
    fixed: grid((r, c) => puzzle[r][c] !== 0),
    board: puzzle.map(row => row.slice()),
    notes: grid(() => []),
    history: [],
    elapsedSeconds: 0,
    stats: { easy: 0, medium: 0, hard: 0 },
    counted: false,
  }
}

function commit(state, board, notes) {
  const history = state.history.slice(1 - HISTORY_LIMIT)
  history.push({ board: state.board, notes: state.notes })
  const next = { ...state, board, notes, history }
  if (!state.counted && board !== state.board && isSolved(board)) {
    const key = state.difficulty
    next.stats = { ...state.stats, [key]: state.stats[key] + 1 }
    next.counted = true
  }
  return next
}

function editable(state, row, col) {
  return isIndex(row) && isIndex(col) && !state.fixed[row][col]
}

// 允许暂时冲突，交给界面实时标记。0 同时擦除数字和笔记。
export function setCell(state, row, col, value) {
  if (!editable(state, row, col) || !(value === 0 || isDigit(value))) return state
  if (state.board[row][col] === value && !state.notes[row][col].length) return state

  const board = state.board.slice()
  board[row] = board[row].slice()
  board[row][col] = value
  const notes = grid((r, c) => {
    if (r === row && c === col) return []
    const candidates = state.notes[r][c]
    if (value && candidates.includes(value) && inSameUnit(r, c, row, col)) {
      return candidates.filter(n => n !== value)
    }
    return candidates
  })
  return commit(state, board, notes)
}

export function toggleNote(state, row, col, num) {
  if (!editable(state, row, col) || !isDigit(num) || state.board[row][col]) return state
  const notes = state.notes.slice()
  notes[row] = notes[row].slice()
  const current = notes[row][col]
  notes[row][col] = current.includes(num) ? current.filter(n => n !== num) : [...current, num].sort()
  return commit(state, state.board, notes)
}

export function autoFillNotes(state) {
  let changed = false
  const notes = grid((r, c) => {
    const current = state.notes[r][c]
    if (state.fixed[r][c] || state.board[r][c] !== 0) return current
    const candidates = computeCandidates(state.board, r, c)
    if (current.length === candidates.length && current.every((n, i) => n === candidates[i])) return current
    changed = true
    return candidates
  })
  return changed ? commit(state, state.board, notes) : state
}

export function applyHint(state) {
  for (let r = 0; r < 9; r++) {
    const c = state.board[r].indexOf(0)
    if (c !== -1) return setCell(state, r, c, state.solution[r][c])
  }
  return state
}

export function undoMove(state) {
  if (!state.history.length) return state
  // 撤回只影响盘面。同一局反复填写最后一格不会重复计入成绩。
  return { ...state, ...state.history.at(-1), history: state.history.slice(0, -1) }
}

export function serializeSudoku(state) {
  const { difficulty, index, board, notes, history, elapsedSeconds, stats, counted } = state
  return JSON.stringify({ version: 1, difficulty, index, board, notes, history, elapsedSeconds, stats, counted })
}

function validBoard(board, puzzle) {
  return isGrid(board) && board.every((row, r) => row.every((n, c) =>
    (n === 0 || isDigit(n)) && (!puzzle[r][c] || n === puzzle[r][c])))
}

function validNotes(notes, board) {
  return isGrid(notes) && notes.every((row, r) => row.every((list, c) =>
    Array.isArray(list) && list.length <= 9 && (!board[r][c] || !list.length) &&
    list.every((n, i) => isDigit(n) && (i === 0 || n > list[i - 1]))))
}

const counter = n => Number.isSafeInteger(n) && n >= 0 ? n : 0

export function deserializeSudoku(json) {
  let saved
  try {
    saved = JSON.parse(json)
  } catch {
    return createSudokuGame()
  }
  if (saved?.version !== 1) return createSudokuGame()

  const game = createSudokuGame(saved.difficulty, saved.index)
  for (const key of Object.keys(PUZZLES)) game.stats[key] = counter(saved.stats?.[key])
  if (game.difficulty !== saved.difficulty || game.index !== saved.index) return game

  const { puzzle } = PUZZLES[game.difficulty][game.index]
  if (!validBoard(saved.board, puzzle)) return game
  game.board = saved.board
  if (validNotes(saved.notes, game.board)) game.notes = saved.notes
  game.elapsedSeconds = counter(saved.elapsedSeconds)
  game.counted = saved.counted === true || isSolved(game.board)

  // 只接纳合法的盘面快照，不能让撤回覆盖固定格、答案或统计。
  if (Array.isArray(saved.history)) {
    for (const item of saved.history.slice(-HISTORY_LIMIT)) {
      if (!validBoard(item?.board, puzzle) || !validNotes(item.notes, item.board)) {
        game.history = []
        break
      }
      game.history.push({ board: item.board, notes: item.notes })
    }
  }
  return game
}
