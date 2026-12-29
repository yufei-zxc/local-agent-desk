// Small, hand-drawn pixel sprites. All coordinates are in logical pixels.
const sprites = {
  sprout: [
    '......................',
    '................#####.',
    '..............##lllg#.',
    '...####......#llllgg#.',
    '..#llll##....#llgggg#.',
    '..#hllllg#..#lgghgg#..',
    '..#gghhlgg#.#ghgg##...',
    '...#ggghhg##hg###...y.',
    '....######h#h#.....yyy',
    '..........#g#.......y.',
    '..y.......#g#.........',
    '.yyy...#########......',
    '..y...#wwwwwwwww#.....',
    '......#pwwwwwwww#.....',
    '.......#########......',
    '.......#ppwwwwp#......',
    '.......#pp#ww#p#......',
    '.......#pawwwap#......',
    '........#ppppp#.......',
    '.........#####........',
  ],
  flame: [
    '......o.....', '......oo....', '.....orro...', '.....orro...',
    '..o.orrrro..', '..oorryyro..', '.orrryyyroo.', '.orryyyyrrro',
    'orrryywyyrro', 'orryywwwyrro', 'orrywwwwyrro', '.orywwwyyro.',
    '..oryyyyro..', '...oooooo...',
  ],
  trophy: [
    '..bbbbbbbbbb..', '..bywwyyyynb..', 'bbbywyyyyynbbb', 'bybywyyyyynbyb',
    'bybyyyyyynnbyb', '.bbbyyyynnbbb.', '....byynnb....', '.....byyb.....',
    '......bb......', '.....byyb.....', '....byyyyb....', '...bbbbbbbb...',
    '...bnnnnnnb...', '...bbbbbbbb...',
  ],
};

export function pixelIcon(doc, name) {
  const canvas = doc.createElement('canvas');
  const rows = sprites[name];
  canvas.width = rows[0].length;
  canvas.height = rows.length;
  canvas.className = `mw-${name}`;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext?.('2d');
  const colors = {
    '#': '#144c3c', l: '#b4ed66', g: '#47c77c', h: '#20895e', w: '#fffde8',
    p: '#9fddbd', y: '#ffcb3c', o: '#ea6533', r: '#ff9237', n: '#ec961f',
    b: '#b26a15', a: '#fc9579',
  };
  if (ctx) rows.forEach((row, y) => [...row].forEach((c, x) => {
    if (colors[c]) {
      ctx.fillStyle = colors[c];
      ctx.fillRect(x, y, 1, 1);
    }
  }));
  return canvas;
}

const bunny = [
  '.....###..###...', '....#www##www#..', '....#wpw##wpw#..', '....#wpw##wpw#..',
  '....#wpwwwwpw#..', '...#wwwwwwwww#..', '..#wwwwwwwwwww#.', '..#wwwwwwwwwww#.',
  '.#ww#wwww#wwww#.', '.#ww#wwww#wwww#.', '.#ppwwrwwwppww#.', '..#wwwwwwwwww#..',
  '...#swwwwwwww###', '..#wwwwwwwwwwsw#', '..#wswwwwswwss##', '...##########...',
];

// Render once per size/theme, never on the animation or input path.
export function paintLandscape(canvas, dark) {
  const ctx = canvas.getContext?.('2d');
  if (!ctx || !canvas.clientWidth || !canvas.clientHeight) return;
  const unit = Math.max(2, Math.min(4, canvas.clientWidth / 370, canvas.clientHeight / 225));
  const w = canvas.width = Math.round(canvas.clientWidth / unit);
  const h = canvas.height = Math.round(canvas.clientHeight / unit);
  let seed = 812;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rect = (x, y, width, height, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(width), Math.round(height));
  };
  const palette = (day, night) => (dark ? night : day).split(' ');
  const cloud = palette('#d3f2e8 #fafff8', '#162933 #22363f');
  const hills = palette('#b9e6d4 #95d7be #76c59f', '#193638 #1a4442 #1c554b');
  const grass = palette('#c8ec89 #9fdd7e #7dcb76 #4ba96b', '#4c976d #338061 #266655 #1b5348');
  const leaves = palette('#236d56 #30945f #4aba70 #83d465 #b7e96c', '#113b3a #17534a #22695a #338669 #51a875');
  const wood = palette('#604638 #986641 #bd8650', '#222333 #493743 #705046');
  const glow = dark ? '#ffdf83' : '#ffca45';
  const shine = (x, y, color) => {
    rect(x - 1, y, 3, 1, color);
    rect(x, y - 1, 1, 3, color);
  };

  if (dark) {
    for (let i = 0; i < w / 3; i++) {
      const x = rand() * w, y = rand() * h * 0.72;
      if (i % 13 === 0) shine(x, y, '#8cbbae');
      else rect(x, y, 1, 1, '#648e91');
    }
  }
  function drawCloud(x, y, scale) {
    const layers = [[0, 0, 40], [3, -2, 34], [6, -4, 27], [13, -6, 18], [15, -8, 12], [18, -10, 7]];
    for (const [dx, dy, width] of layers) {
      rect(x + dx * scale, y + dy * scale, width * scale, 3 * scale, dy ? cloud[1] : cloud[0]);
    }
    rect(x - 3 * scale, y - scale, 49 * scale, 2 * scale, cloud[1]);
    rect(x + 49 * scale, y, 5 * scale, scale, cloud[1]);
  }
  drawCloud(w * 0.06, h * 0.19, 1);
  drawCloud(w * 0.81, h * 0.25, 1.25);
  drawCloud(w * 0.18, h * 0.38, 0.65);
  drawCloud(w * 0.91, h * 0.46, 0.62);
  drawCloud(-20, h * 0.5, 0.85);
  drawCloud(w * 0.71, h * 0.115, 0.55);
  if (!dark) {
    for (const [x, y] of [[0, 0], [12, -6], [20, 2]]) {
      for (let i = -3; i <= 3; i++) {
        rect(w * 0.74 + x + i, h * 0.36 + y - Math.ceil(Math.abs(i) / 2), 1, 1, '#639b8c');
      }
    }
  }

  // Long stepped ridges, with distant treetops breaking the skyline.
  const edge = x => Math.abs(2 * x / w - 1);
  for (let layer = 0; layer < 3; layer++) {
    for (let x = 0; x < w; x += 2) {
      const y = h - (0.165 - layer * 0.043 + 0.11 * edge(x)) * h
        + 4 * Math.sin(x / 22 + layer * 4) + 2 * Math.sin(x / 9 + layer);
      rect(x, y, 2, h, hills[layer]);
      if (layer && rand() > 0.3) {
        const top = y - rand() * 7;
        rect(x, top, 2, 8, hills[layer]);
        rect(x - 1, top + 2, 4, 7, hills[layer]);
      }
    }
  }
  const margin = (canvas.clientWidth - 550) / (2 * unit);
  const rise = margin < 36 ? 0.035 : 0.078;
  const ground = x => Math.floor(h - rise * h * (0.45 + edge(x) ** 2) + 2 * Math.sin(x / 28));
  for (let x = 0; x < w; x++) {
    const y = ground(x);
    rect(x, y - 1, 1, h, grass[0]);
    rect(x, y + 1 + rand() * 2, 1, h, grass[1]);
    rect(x, y + 6 + 2 * Math.sin(x / 11) + rand() * 2, 1, h, grass[2]);
    rect(x, y + 2 + rand() * 14, 1 + rand() * 3, 1, rand() > 0.5 ? grass[0] : grass[3]);
  }

  // Overlap small, dappled leaf clusters to form both crowns and low bushes.
  function cluster(cx, cy, radius) {
    for (let j = 0; j < 4; j++) {
      const r = radius * (1 - j * 0.15);
      for (let x = -r; x <= r; x += 2) {
        const height = Math.sqrt(r * r - x * x) * 0.8;
        const top = cy - height - radius * j * 0.12 + rand() * 2;
        const bottom = cy + height - radius * j * 0.22 - rand() * 2;
        if (bottom > top) rect(cx + x - j, top, 2, bottom - top + 1, leaves[j]);
        if (j && rand() < 0.7) rect(cx + x - j, top + rand() * r * 0.7, 2, 1 + rand(), leaves[j + 1]);
      }
    }
  }
  function tree(x, scale, flip) {
    const base = ground(x) + 4;
    for (let n = 0; n < 58 * scale; n++) {
      const dx = x + Math.sin(n * 0.11) * 1.6;
      const r = Math.max(2, scale * 5 - n / 17) + Math.max(0, 4 - n);
      rect(dx - r, base - n, r * 2, 1, wood[0]);
      rect(dx - r + 1, base - n, r * 1.25, 1, wood[1]);
      if (n % 13 < 9) rect(dx - r + 2, base - n, 1, 1, wood[2]);
      if (n > 13 * scale) {
        for (const d of [-1, 1]) {
          const branch = x + flip * d * (n - 14 * scale) * (d > 0 ? 0.85 : 0.55);
          rect(branch - 2, base - n, 5, 1, wood[0]);
          rect(branch - 1, base - n, 2, 1, wood[1]);
        }
      }
    }
    for (const [cx, cy, r] of [[-25, 52, 19], [-4, 47, 17], [18, 50, 16], [33, 57, 14],
      [-28, 68, 19], [5, 66, 23], [22, 72, 15], [-12, 79, 20], [4, 87, 15], [-10, 60, 14]]) {
      cluster(x + cx * scale * flip, base - cy * scale, r * scale);
    }
  }
  const scale = Math.min(1, margin / 72, h / 222);
  if (scale > 0.48) {
    tree(margin * 0.23, scale, 1);
    tree(w - margin * 0.18, scale * 0.81, -1);
  }
  for (const side of [0, 1]) {
    for (let i = 0; i < 9; i++) {
      const x = Math.abs(side * w - rand() * Math.max(18, margin * 0.7));
      cluster(x, ground(x) + 2, 4 + rand() * 9);
    }
  }
  const bx = Math.round(w - Math.max(margin * 0.74, 19));
  const by = ground(bx) - 12;
  rect(bx - 6, by + 15, 15, 2, grass[3]);
  const fur = { '#': '#574a41', w: dark ? '#d8e0da' : '#fffdf0', s: '#ddcfb9', p: '#ffa3a4', r: '#b47163' };
  bunny.forEach((row, y) => [...row].forEach((c, x) => {
    if (fur[c]) rect(bx - 8 + x, by + y, 1, 1, fur[c]);
  }));
  for (let i = 0; i < w / 2; i++) {
    const x = Math.floor(rand() * w), y = ground(x) + 4 + rand() * 17;
    if (Math.abs(x - bx) < 10 && y < by + 19) continue;
    rect(x, y - 1, 1, 3, grass[3]);
    rect(x - 1, y, 3, 1, grass[3]);
    if (rand() > 0.65) {
      shine(x, y - 2, i % 3 ? '#fffce0' : glow);
      rect(x, y - 2, 1, 1, i % 3 ? glow : '#ef903c');
    }
  }
}
