import type { Register } from 'claude-code'

// Sandglass: an hourglass of two lava lamps beside the chat.
//   Top lamp    = work queued. Each remaining task is a glowing blob of wax in
//                 its own colour, bigger for a more complex task (by how much
//                 its subject and description say); without a task list, one
//                 blob for the work in hand.
//   Neck        = the task being worked on sinks into the funnel, and each tool
//                 call pinches a droplet off it that falls through the neck.
//                 A completed task's blob drips away entirely.
//   Bottom lamp = work done. Droplets settle into a lava lamp of their own;
//                 wax of one colour fuses when it touches, so each task builds
//                 its own blob. Every droplet carries a twinkling fleck in the
//                 colour of what Claude was doing (read, search, edit, run,
//                 think, other). Old wax lasts across turns, slowly shrinking.
// Both lamps share one heat: thinking warms them, tool calls hold the heat,
// idle time cools them. Warm wax leaves the heater at each lamp's floor and
// rises, cools and sinks; cold wax lies in a pool. Whatever still waits drips
// through when the turn ends. Bases, pillars and glass cycle slowly through
// the spectrum. Half-block cells give two crisp pixels per cell; frames are
// blits (no redraw) and the timer stops once everything is at rest.

const PANE = 'sandglass'
const KEY = 'sand'
const FAST_MS = 70 // while anything moves; a quarter of that rate while settled
const DRIFT_AFTER_DONE_MS = 120_000 // then the timer stops: zero work at rest
const LABEL_ROWS = 2 // a blank line, then the flavor text
const ASPECT = 1.3 // cell rows per column: the glass keeps this shape (about 1:2.6 in pixels)
const MIN_W = 19 // narrowest glass, in columns (narrower bulbs are too cramped for the wax)
const MAX_W = 45 // widest glass
const INLINE_ROWS = 29 // tallest glass above the prompt (pane no taller than with the old legend)
const WORK = '' // the blob for the work in hand when there's no task list
const WORK_SIZE = 4
const MAX_FLECKS = 18 // per blob in the bottom lamp
const MAX_BOTTOM = 14 // blobs in the bottom lamp before the smallest fuse
const FADE_MS = 20 * 60_000 // the bottom lamp's wax shrinks with this time constant
const FILL = 0.3 // wax fills at most this much of a lamp (blobs shrink together beyond)
// A task's size from how much there is to it: 3 for a few words, up to 9.
const taskSize = (text: string) => Math.min(9, 3 + Math.floor(text.split(/\s+/).filter(Boolean).length / 10))

// Heat: thinking warms the lamps (WARM_MS from cold to hot), tool calls hold
// it, and between turns it fades (COOL_MS time constant). Kept across turns.
const WARM_MS = 25_000
const COOL_MS = 90_000
const HEAT_LEVELS = 8 // the liquid's glow steps

const BG = 0x110f1e
const INSIDE = 0x17142c
const WHITE = 0xffffff

// Static picture, per pixel.
const P_BG = 0
const P_WALL = 1
const P_LIQ = 3 // inside the glass: lamp liquid, lit from each lamp's floor
const P_GLOSS = 4 // a reflection streak on the glass
const P_BASE_HI = 5 // lacquered bases: lit face, body, shadow
const P_BASE = 6
const P_BASE_LO = 7
const P_METAL_HI = 8 // trim, pillars, knobs: lit, body, shadow
const P_METAL = 9
const P_METAL_LO = 10

// Where a blob is: the top lamp, the bottom lamp, or falling through the neck.
const TOP = 0
const BOTTOM = 1
const FALLING = 2

type Status = 'pending' | 'in_progress' | 'completed'
type Task = { id: string; subject: string; status: Status; size: number; body: number }
type Kind = 'read' | 'search' | 'edit' | 'run' | 'think' | 'other'
type Fleck = { k: number; a: number; d: number } // activity (KINDS index), angle, distance out (× radius)
type Blob = {
  group: string // the task it is (WORK without a task list)
  body: number // index into BODIES
  lamp: number // TOP, BOTTOM or FALLING
  x: number
  y: number
  vx: number
  vy: number
  temp: number // wax temperature
  up: boolean // rising (hot enough to have let go of the floor) or sinking
  sx: number // shape: sideways stretch, and stretch toward the way it moves
  lead: number // and away from it (the trailing tail of a rising teardrop)
  tail: number
  mass: number // wax left in it
  full: number // wax it started with
  pour: number // wax due to drip off into the neck
  kind: Kind // what Claude was doing when the drip was asked for
  melting: boolean // dripping away entirely; gone when empty
  flecks: Fleck[]
  seed: number
}

const KINDS: { kind: Kind; name: string; hue: number }[] = [
  { kind: 'read', name: 'read', hue: 0.55 },
  { kind: 'search', name: 'search', hue: 0.12 },
  { kind: 'edit', name: 'edit', hue: 0.88 },
  { kind: 'run', name: 'run', hue: 0.33 },
  { kind: 'think', name: 'think', hue: 0.74 },
  { kind: 'other', name: 'other', hue: 0.0 },
]

const TOOL_KIND: Record<string, [Kind, string]> = {
  Read: ['read', 'reading'],
  WebFetch: ['read', 'browsing'],
  Grep: ['search', 'searching'],
  Glob: ['search', 'searching'],
  WebSearch: ['search', 'searching the web'],
  ToolSearch: ['search', 'finding tools'],
  Edit: ['edit', 'editing'],
  Write: ['edit', 'writing'],
  NotebookEdit: ['edit', 'editing'],
  Bash: ['run', 'running a command'],
  PowerShell: ['run', 'running a command'],
  Agent: ['other', 'delegating'],
  Skill: ['other', 'loading a skill'],
}
const isBookkeeping = (tool: string) => tool.startsWith('Task') || tool === 'TodoWrite'

let W = 0
let H = 0
let mid = 0
let pix = new Uint8Array(0)
let interior = new Uint8Array(0)
let phase = 0
let frameNo = 0

// Glass profile: two bulbs meeting at a neck a few pixels wide.
let g0 = 0
let g1 = 0
let cx = 0
let half = 1
let wide = 0
let neck = 1.5
let lampPx = new Int32Array(0) // every pixel inside the glass, where the lava is drawn
let liquid = new Uint32Array(0) // the lamp liquid's colour per pixel
let liqBand = new Uint8Array(0) // how near the pixel is to its lamp's light (0 .. LIQ_LEVELS)
let owner = new Int16Array(0) // per pixel, this frame: the blob whose wax it is, else -1
let lampArea = [1, 1] // pixels in the top and bottom lamps
let unit = 20 // wax per point of task size
let drip = 6 // wax a tool call pinches off

let blobs: Blob[] = []
let heat = 0
let heatAt = 0
let fadeAt = 0
let liqLevel = -1
let nowMs = () => Date.now()

// Frame buffers, reused: pixel colours, per-pixel palette offsets of the static
// picture, the cells as last sent, and their encoding.
let px = new Uint32Array(0)
let bgOff = new Float32Array(0)
let words = new Uint32Array(0)
let wordBytes = new Uint8Array(0)
let sentOnce = false

let tasks: Task[] = []
let nextBody = 0 // colours go round so neighbouring tasks differ
let workBody = 0
let turnActive = false
let doneAt = 0
let turnStartedAt = 0
let running = 0
let kindNow: Kind = 'think'
let lastToolEnd = 0
let drips = 0 // tool calls not yet pinched into droplets
let activity = ''
let label = 'resting'
let labelDirty = false
let calm = false
let slowSkip = 0
let stopTimer: { cancel: () => void } | undefined

// ---------- colour ----------

function hsl(h: number, s: number, l: number): number {
  h = ((h % 1) + 1) % 1
  const k = (n: number) => (n + h * 12) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))
  return (Math.round(f(0) * 255) << 16) | (Math.round(f(8) * 255) << 8) | Math.round(f(4) * 255)
}
function mix(a: number, b: number, t: number): number {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t)
  return (ch(16) << 16) | (ch(8) << 8) | ch(0)
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

// Quantised palettes keep the terminal well under its 1024 colour pairs.
const STEPS = 64
const pal = (s: number, l: number) => Array.from({ length: STEPS }, (_, i) => hsl(i / STEPS, s, l))
const glassPalette = pal(0.42, 0.62)
const baseHi = pal(0.5, 0.44)
const baseMid = pal(0.5, 0.3)
const baseLo = pal(0.5, 0.19)
const metalHi = pal(0.9, 0.8)
const metalMid = pal(0.85, 0.6)
const metalLo = pal(0.75, 0.36)
const q = (h: number) => Math.floor((((h % 1) + 1) % 1) * STEPS) % STEPS
const GLOSS = mix(INSIDE, WHITE, 0.22)
const LIQ_LEVELS = 8
// The lamp liquid: deep violet at the top, lit blue by the light at the floor,
// brighter the hotter the lamps. f: 0 top .. 1 floor; h: heat 0..1.
const liqColor = (f: number, h: number) => hsl(0.75 - 0.09 * f, 0.5 + 0.3 * f, 0.13 + f * (0.07 + 0.2 * h))

// Task colours as [hue, saturation, lightness].
const BODIES: [number, number, number][] = [
  [0.12, 1, 0.55], // amber
  [0.97, 0.9, 0.62], // rose
  [0.5, 0.8, 0.5], // teal
  [0.07, 1, 0.56], // orange
  [0.8, 0.7, 0.66], // orchid
  [0.27, 0.65, 0.52], // lime
]
// Lava, per task colour: [faint halo, halo, skin, body, core, hot spot].
const LAVA = BODIES.map(([h, s, l]) => [
  hsl(h, s, l * 0.3),
  hsl(h, s, l * 0.45),
  hsl(h - 0.02, s, l * 0.72),
  hsl(h, s, l),
  hsl(h + 0.02, s, Math.min(0.85, l * 1.22)),
  mix(hsl(h, s, l), WHITE, 0.7),
])
// Flecks, per activity: bright, and dimmed mid-twinkle.
const FLECK = KINDS.map(k => hsl(k.hue, 1, 0.8))
const FLECK_DIM = KINDS.map(k => hsl(k.hue, 0.9, 0.62))
const kindIndex = (kind: Kind) => KINDS.findIndex(k => k.kind === kind)

// ---------- geometry ----------

// Half-width of the glass at height y: trumpet flanks from the neck swelling
// into round bulbs that close in a little at the bases.
function hwAt(y: number): number {
  const t = Math.min(1, Math.abs(y - mid) / half)
  const tw = 0.6
  if (t < tw) {
    const u = t / tw
    return neck + (wide - neck) * u * u * (3 - 2 * u)
  }
  const k = (t - tw) / (1 - tw)
  return wide * Math.sqrt(1 - 0.38 * k * k)
}

// Each lamp's ceiling and floor (FALLING: the neck between them).
function lampSpan(lamp: number): [number, number] {
  if (lamp === TOP) return [g0, mid - 2]
  if (lamp === BOTTOM) return [mid + 2, g1]
  return [mid - 2, mid + 2]
}

function build(w: number, rows: number) {
  const old = { cx, mid, wide, half, unit }
  W = w
  H = rows * 2
  pix = new Uint8Array(W * H)
  interior = new Uint8Array(W * H)
  const big = H >= 84
  const baseH = big ? 6 : 4
  g0 = baseH
  g1 = H - baseH
  mid = (g0 + g1) / 2
  half = (g1 - g0) / 2
  cx = W / 2 // pixel x is centred at x + 0.5
  const pw = W >= 31 ? 2 : 1 // pillar width
  const px0 = 2 // left pillar's outer column
  wide = cx - (px0 + pw) - 2.5 // a pixel's gap between pillar and glass
  neck = 1.5 // three pixels wide

  // Glass: every pixel whose centre is within the profile, full of liquid.
  for (let y = g0; y < g1; y++) {
    const hw = hwAt(y + 0.5)
    for (let x = 0; x < W; x++)
      if (Math.abs(x + 0.5 - cx) <= hw) {
        interior[y * W + x] = 1
        pix[y * W + x] = P_LIQ
      }
  }
  // Walls: every non-interior pixel touching the interior (8-neighbour).
  for (let y = g0; y < g1; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      if (interior[i]) continue
      let touches = false
      for (let dy = -1; dy <= 1 && !touches; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const yy = y + dy
          const xx = x + dx
          if (yy >= 0 && yy < H && xx >= 0 && xx < W && interior[yy * W + xx]) {
            touches = true
            break
          }
        }
      if (touches) pix[i] = P_WALL
    }
  // Reflections: a long streak down the left of each bulb, a short one at
  // the right, following the curve of the glass.
  for (let y = g0; y < g1; y++) {
    const hw = hwAt(y + 0.5)
    const t = Math.abs(y + 0.5 - mid) / half
    const streak = (f: number, lo: number, hi: number) => {
      if (t < lo || t > hi) return
      const x = Math.floor(cx + f * hw)
      if (interior[y * W + x]) pix[y * W + x] = P_GLOSS
    }
    streak(-0.7, 0.3, 0.85)
    if (big) streak(-0.52, 0.45, 0.75)
    streak(0.62, 0.55, 0.8)
  }

  // Bases: lacquered discs with a metal trim line and a collar holding the
  // glass; the lit face is the one we look down on.
  const row = (y: number, inset: number, p: number) => {
    for (let x = inset; x < W - inset; x++) pix[y * W + x] = p
  }
  const topRows = big
    ? [[1, P_BASE_HI], [0, P_BASE_HI], [0, P_BASE], [0, P_BASE_LO], [1, P_METAL], [2, P_BASE_LO]]
    : [[0, P_BASE_HI], [0, P_BASE], [1, P_METAL], [2, P_BASE_LO]]
  const bottomRows = big
    ? [[2, P_BASE_LO], [1, P_METAL], [0, P_BASE_HI], [0, P_BASE], [0, P_BASE], [1, P_BASE_LO]]
    : [[2, P_BASE_LO], [1, P_METAL], [0, P_BASE_HI], [1, P_BASE_LO]]
  topRows.forEach(([inset, p], r) => row(r, inset, p))
  bottomRows.forEach(([inset, p], r) => row(g1 + r, inset, p))

  // Pillars, lit on their left, with knobs at both ends and halfway.
  for (const left of [true, false]) {
    const cols = Array.from({ length: pw }, (_, k) => (left ? px0 + k : W - 1 - px0 - k)).sort((a, b) => a - b)
    for (let y = g0; y < g1; y++)
      cols.forEach((x, k) => (pix[y * W + x] = pw === 1 ? P_METAL : k === 0 ? P_METAL_HI : P_METAL_LO))
    const knob = (y: number) => {
      const xs = [cols[0] - 1, ...cols, cols[cols.length - 1] + 1]
      xs.forEach((x, k) => {
        if (x >= 0 && x < W && !interior[y * W + x] && pix[y * W + x] !== P_WALL)
          pix[y * W + x] = k === 0 ? P_METAL_HI : k === xs.length - 1 ? P_METAL_LO : P_METAL
      })
    }
    knob(g0)
    knob(g1 - 1)
    knob(Math.floor(mid) - 1)
    knob(Math.floor(mid))
    if (big) {
      knob(g0 + 1)
      knob(g1 - 2)
    }
  }

  // The lamps: their pixels, and how much of each lamp's light (at its floor)
  // reaches each one, more toward the floor and the middle.
  const n = W * H
  liquid = new Uint32Array(n)
  liqBand = new Uint8Array(n)
  owner = new Int16Array(n)
  const all: number[] = []
  lampArea = [0, 0]
  for (let i = 0; i < n; i++) {
    if (!interior[i]) continue
    all.push(i)
    const y = Math.floor(i / W) + 0.5
    const [c0, c1] = y < mid ? [g0, mid - 1] : [mid, g1]
    if (y < mid - 2) lampArea[TOP]++
    else if (y > mid + 2) lampArea[BOTTOM]++
    const down = clamp((y - c0) / Math.max(1, c1 - c0), 0, 1) ** 1.5
    const side = ((i % W) + 0.5 - cx) / Math.max(1, hwAt(y))
    liqBand[i] = Math.round(clamp(down * (1 - 0.35 * side * side), 0, 1) * LIQ_LEVELS)
  }
  lampPx = Int32Array.from(all)
  liqLevel = -1
  paintLiquid()

  // How much wax a task is worth: a lamp holds about 40 points.
  unit = Math.max(4, Math.floor(lampArea[BOTTOM] / 40))
  drip = Math.max(2, Math.round(unit / 3))

  // Blobs carried over from the old size, in proportion.
  if (old.wide > 0)
    for (const b of blobs) {
      b.x = cx + (b.x - old.cx) * (wide / old.wide)
      b.y = mid + (b.y - old.mid) * (half / old.half)
      const k = unit / old.unit
      b.mass *= k
      b.full *= k
      b.pour *= k
    }
  for (const b of blobs) confine(b)

  // Palette offsets of the static picture, so a frame only adds the phase.
  bgOff = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = i % W
    const y = (i - x) / W
    const p = pix[i]
    if (p === P_WALL) bgOff[i] = (y / H) * 0.35
    else if (p >= P_BASE_HI && p <= P_BASE_LO) bgOff[i] = 0.62 + (x / W) * 0.12
    else if (p >= P_METAL_HI) bgOff[i] = 0.12 + (y / H) * 0.15
  }
  px = new Uint32Array(n)
  words = new Uint32Array(W * (H / 2) * 3)
  for (let c = 0; c < words.length; c += 3) words[c] = 0x2580 // ▀ : foreground paints the upper pixel, background the lower
  wordBytes = new Uint8Array(words.buffer)
  sentOnce = false
}

// ---------- heat ----------

// The liquid's colours for the current heat (repainted only when the glow
// steps up or down a level).
function paintLiquid() {
  const lvl = Math.round(heat * HEAT_LEVELS)
  if (lvl === liqLevel) return
  liqLevel = lvl
  const cols = Array.from({ length: LIQ_LEVELS + 1 }, (_, b) => liqColor(b / LIQ_LEVELS, lvl / HEAT_LEVELS))
  for (let k = 0; k < lampPx.length; k++) liquid[lampPx[k]] = cols[liqBand[lampPx[k]]]
}

// Bring the heat up to now: thinking warms, tool calls hold, idle cools.
function updateHeat() {
  const now = nowMs()
  const dt = heatAt ? clamp(now - heatAt, 0, 3_600_000) : 0
  heatAt = now
  if (turnActive) {
    if (running === 0) heat = Math.min(1, heat + dt / WARM_MS)
  } else heat *= Math.exp(-dt / COOL_MS)
  paintLiquid()
}

// ---------- the lamps ----------

// A blob's size from the wax in it, all of a lamp's blobs shrunk together when
// it is crowded (`crowd`, set each step) so blobs stay blobs.
const crowd = [1, 1, 1]
const baseRadius = (b: Blob) => Math.min(Math.max(2.5, wide * 0.5), 0.85 * Math.sqrt(Math.max(0, b.mass)))
const radius = (b: Blob) => Math.max(1.6, baseRadius(b) * crowd[b.lamp])
const waxArea = (lamp: number) =>
  blobs.reduce((s, b) => (b.lamp === lamp ? s + Math.PI * baseRadius(b) ** 2 : s), 0)
function sizeCrowd() {
  for (const lamp of [TOP, BOTTOM]) {
    const area = waxArea(lamp)
    crowd[lamp] = area > 0 ? Math.min(1, Math.sqrt((FILL * lampArea[lamp]) / area)) : 1
  }
}

// Where a blob rests on its lamp's floor (the top one's is over the funnel).
const floorOf = (b: Blob) => lampSpan(b.lamp)[1] - radius(b) * (b.lamp === TOP ? 0.6 : 0.75)

// Keep a blob inside its lamp (a falling droplet only inside the neck's line).
function confine(b: Blob) {
  const r = radius(b)
  if (b.lamp !== FALLING) {
    const lo = lampSpan(b.lamp)[0] + r * (b.lamp === TOP ? 0.8 : 0.6)
    const hi = floorOf(b)
    if (b.y < lo) {
      b.y = lo
      b.vy = Math.abs(b.vy) * 0.3
    }
    if (b.y > hi) {
      b.y = hi
      b.vy = -Math.abs(b.vy) * 0.3
    }
  }
  const room = Math.max(0, hwAt(b.y) - r * 0.7)
  if (Math.abs(b.x - cx) > room) {
    b.x = cx + Math.sign(b.x - cx) * room
    b.vx *= -0.3
  }
}

// The blobs that should be in the top lamp, in task order.
function lampPlan(): { group: string; body: number; size: number }[] {
  if (!turnActive) return []
  if (tasks.length > 0)
    return tasks.filter(t => t.status !== 'completed').map(t => ({ group: t.id, body: t.body, size: t.size }))
  return [{ group: WORK, body: workBody, size: WORK_SIZE }]
}

// What Claude is doing, or did a moment ago; thinking otherwise.
const recentKind = (): Kind => (running > 0 || nowMs() - lastToolEnd < 4000 ? kindNow : 'think')

function newBlob(group: string, body: number, lamp: number, x: number, y: number, mass: number, temp: number): Blob {
  return {
    group,
    body,
    lamp,
    x,
    y,
    vx: 0,
    vy: 0,
    temp,
    up: false,
    sx: 1,
    lead: 1,
    tail: 1,
    mass,
    full: mass,
    pour: 0,
    kind: 'think',
    melting: false,
    flecks: [],
    seed: Math.random() * 1000,
  }
}

// Bring the top lamp in line with the plan: new blobs settle on its floor, as
// warm as the lamp is; ones no longer wanted drip away.
function syncBlobs() {
  const plan = lampPlan()
  const top = blobs.filter(b => b.lamp === TOP)
  for (const p of plan)
    if (!top.some(b => b.group === p.group && !b.melting))
      blobs.push(
        newBlob(p.group, p.body, TOP, cx + (Math.random() - 0.5) * wide, mid - 4, p.size * unit, 0.15 + 0.4 * heat * Math.random()),
      )
  for (const b of top)
    if (!b.melting && !plan.some(p => p.group === b.group)) {
      b.melting = true
      b.pour = b.mass
      b.kind = recentKind()
    }
}

// The blob a tool call drips: the task in progress, else the next one.
function dripTarget(): Blob | undefined {
  const live = blobs.filter(b => b.lamp === TOP && !b.melting)
  const doing = tasks.find(t => t.status === 'in_progress')
  return (doing && live.find(b => b.group === doing.id)) ?? live[0]
}

// Wax physics, the same in both lamps. A light under each lamp heats wax on or
// near its floor (as hot as the lamps are); everywhere else the liquid is cool.
// Each blob's temperature drifts toward its surroundings', faster near the
// light and for small blobs. Like real wax it has hysteresis: it lets go of
// the floor only once hot (T_LET_GO) and then rises, slowing as it cools, until
// it is well cooled (T_COOLED); then it sinks back to the floor to reheat. So
// blobs cycle rather than hover. Touching blobs share heat, cling together into
// one shape, and squeeze past each other when one rises and one sinks; in the
// bottom lamp, touching wax of one colour fuses. A rising blob stretches into
// a teardrop; one at rest slumps. Returns whether anything visibly moved.
const T_LET_GO = 0.62
const T_COOLED = 0.36
const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1)
  return u * u * (3 - 2 * u)
}

function moveBlobs(): boolean {
  const t = frameNo * 0.012
  for (const b of blobs) {
    if (b.lamp === FALLING) continue
    // Heat comes from the floor: full on contact, gone a little way above it,
    // so wax can't find a warm middle height to hover at.
    const [c0, c1] = lampSpan(b.lamp)
    const near = 1 - smooth(0, Math.max(3, 0.15 * (c1 - c0)), floorOf(b) - b.y)
    const env = 0.08 + 1.1 * heat * near
    const small = clamp(3 / radius(b), 0.55, 1.4)
    b.temp += (env - b.temp) * (0.004 + 0.045 * near) * small
    if (b.up && b.temp < T_COOLED) b.up = false
    else if (!b.up && b.temp > T_LET_GO && b.pour <= 0) b.up = true
  }
  // Touching blobs in one lamp: share heat, cling, and don't pass through each
  // other; in the bottom lamp, one colour fuses.
  for (let a = 0; a < blobs.length; a++)
    for (let c = a + 1; c < blobs.length; c++) {
      const p = blobs[a]
      const o = blobs[c]
      if (p.lamp !== o.lamp || p.lamp === FALLING || p.mass <= 0 || o.mass <= 0) continue
      const dx = p.x - o.x
      const dy = p.y - o.y
      const d = Math.hypot(dx, dy) || 0.01
      const sum = radius(p) + radius(o)
      if (p.lamp === BOTTOM && p.body === o.body && d < sum * 1.6) {
        if (d < sum * 0.7) {
          fuse(p, o)
          continue
        }
        // Like wax finds like: a gentle pull between blobs of one colour.
        p.vx -= (dx / d) * 0.006
        p.vy -= (dy / d) * 0.006
        o.vx += (dx / d) * 0.006
        o.vy += (dy / d) * 0.006
      }
      if (d > sum * 1.1) continue
      const share = (o.temp - p.temp) * 0.01
      p.temp += share
      o.temp -= share
      // Wax dripping into the funnel slides past the rest (pushing them down
      // would jam the funnel).
      if (p.pour > 0 || o.pour > 0) continue
      // Rising wax squeezes past sinking wax: they press closer, and one
      // stacked on another slips aside rather than holding it down.
      const passing = p.up !== o.up
      const rest = sum * (passing ? 0.45 : 0.62)
      const f = d < rest ? (rest - d) * 0.025 : -Math.min(0.003, (d - rest) * 0.003)
      const slip = d < rest && Math.abs(dx) < Math.abs(dy) ? (dx >= 0 ? 1 : -1) * f * 0.8 : 0
      const fx = (dx / d) * f + slip
      const fy = (dy / d) * f
      p.vx += fx
      p.vy += fy
      o.vx -= fx
      o.vy -= fy
      // Viscous drag between them, so a clump moves as one.
      const gx = (o.vx - p.vx) * 0.015
      const gy = (o.vy - p.vy) * 0.015
      p.vx += gx
      p.vy += gy
      o.vx -= gx
      o.vy -= gy
    }
  blobs = blobs.filter(b => b.mass > 0 || (b.lamp === TOP && !b.melting))

  let moved = false
  for (const b of blobs) {
    const r = radius(b)
    if (b.lamp === FALLING) {
      // A droplet: falls through the neck and drops into the bottom lamp.
      b.vy = Math.min(0.5, b.vy + 0.03)
      b.vx += (cx - b.x) * 0.05
      b.vx *= 0.8
      b.x += b.vx
      b.y += b.vy
      if (b.y > mid + 3 + r * 0.4) b.lamp = BOTTOM
      confine(b)
      moved = true
    } else {
      const onFloor = b.y >= floorOf(b) - 0.6
      const pouring = b.pour > 0
      if (pouring) {
        b.vy += 0.02
        b.vx += (cx - b.x) * 0.01
      } else {
        // Rising: lift fades as it cools. Sinking: steady, slower when warm.
        b.vy -= (b.up ? b.temp - (T_COOLED - 0.06) : -(T_LET_GO + 0.05 - b.temp)) * 0.045
        // A gentle wander of its own across the lamp, while afloat and warm.
        if (!onFloor) {
          const lane = cx + Math.sin(t * 0.3 + b.seed * 1.7) * Math.max(0, hwAt(b.y) - r) * 0.55
          b.vx += (lane - b.x) * 0.0012 * heat
        }
      }
      b.vx *= onFloor ? 0.85 : 0.93
      b.vy *= 0.93
      if (onFloor && !b.up && b.vy > 0) b.vy = 0 // resting on the floor, not bouncing on it
      b.x += b.vx
      b.y += b.vy
      confine(b)
      if (Math.abs(b.vx) + Math.abs(b.vy) > 0.004) moved = true
    }
    // Shape: a teardrop with its tail behind it while moving; a slump at rest.
    const v = Math.min(0.35, Math.abs(b.vy))
    const resting = b.lamp !== FALLING && b.y >= floorOf(b) - 0.6 && v < 0.03
    const tl = resting ? 0.82 : 1 + v * (b.vy < 0 ? 4.5 : 2)
    const ld = resting ? 0.82 : 1 + v * 1.2
    const sx = resting ? 1.22 : 1 / Math.sqrt((tl + ld) / 2)
    if (Math.abs(tl - b.tail) + Math.abs(ld - b.lead) + Math.abs(sx - b.sx) > 0.02) moved = true
    b.tail += (tl - b.tail) * 0.06
    b.lead += (ld - b.lead) * 0.06
    b.sx += (sx - b.sx) * 0.06
    for (const f of b.flecks) f.a += 0.004 * (b.seed > 500 ? 1 : -1) // flecks swirl slowly inside
  }
  return moved
}

// Two blobs of wax become one: `a` takes `o`'s wax, momentum, heat and flecks.
function fuse(a: Blob, o: Blob) {
  const m = a.mass + o.mass
  const wa = a.mass / m
  const wo = o.mass / m
  a.x = a.x * wa + o.x * wo
  a.y = a.y * wa + o.y * wo
  a.vx = a.vx * wa + o.vx * wo
  a.vy = a.vy * wa + o.vy * wo
  a.temp = a.temp * wa + o.temp * wo
  // Flecks keep roughly their place: pulled in toward the new centre.
  a.flecks = a.flecks.concat(o.flecks.map(f => ({ ...f, d: f.d * 0.8 })))
  while (a.flecks.length > MAX_FLECKS) a.flecks.splice(Math.floor(Math.random() * a.flecks.length), 1)
  a.mass = m
  a.full = Math.max(a.full, m)
  o.mass = 0
}

// Pinch droplets off the blobs dripping into the funnel, one every few ticks.
function pourDrops(): boolean {
  let any = false
  for (const b of blobs) {
    if (b.lamp !== TOP || b.pour <= 0) continue
    if (b.y < floorOf(b) - 3) continue // still sinking
    if ((frameNo + Math.floor(b.seed)) % 7 !== 0) continue
    const n = Math.min(b.pour, drip, b.mass)
    const d = newBlob(b.group, b.body, FALLING, cx, mid - 2, n, 0.38) // cooled a little in the neck
    d.vy = 0.15
    d.flecks.push({ k: kindIndex(b.kind), a: Math.random() * Math.PI * 2, d: 0.2 + Math.random() * 0.5 })
    blobs.push(d)
    b.pour -= n
    b.mass -= n
    any = true
  }
  blobs = blobs.filter(b => !(b.melting && b.mass <= 0))
  return any
}

// The bottom lamp's wax slowly shrinks, faster when it's crowded; too many
// blobs and the smallest fuses into its nearest neighbour.
function fadeBottom() {
  const now = nowMs()
  const dt = fadeAt ? clamp(now - fadeAt, 0, 24 * 3_600_000) : 0
  fadeAt = now
  const bottom = blobs.filter(b => b.lamp === BOTTOM)
  if (bottom.length === 0) return
  const over = Math.max(1, waxArea(BOTTOM) / (FILL * lampArea[BOTTOM]))
  const keep = Math.exp((-dt / FADE_MS) * over * over)
  for (const b of bottom) b.mass *= keep
  if (bottom.length > MAX_BOTTOM) {
    const small = bottom.reduce((s, b) => (b.mass < s.mass ? b : s))
    let near: Blob | undefined
    let nd = Infinity
    for (const b of bottom) {
      const d = Math.hypot(b.x - small.x, b.y - small.y)
      if (b !== small && d < nd) {
        nd = d
        near = b
      }
    }
    if (near) fuse(near, small)
  }
  blobs = blobs.filter(b => !(b.lamp === BOTTOM && b.mass < 1.5))
}

// ---------- simulation ----------

function step(): boolean {
  frameNo++
  if (H === 0) return false
  updateHeat()
  syncBlobs()
  // Each tool call pinches a droplet off the blob being worked on; a task
  // keeps a little until it's done.
  while (drips > 0) {
    drips--
    const b = dripTarget()
    if (!b) continue
    const n = Math.min(drip, b.mass - b.pour - (b.group === WORK ? 0 : unit))
    if (n > 0) {
      b.pour += n
      b.kind = recentKind()
    }
  }
  // The work in hand slowly re-forms, so it never runs out.
  for (const b of blobs)
    if (b.lamp === TOP && b.group === WORK && !b.melting && b.mass < b.full && frameNo % 3 === 0) b.mass++

  fadeBottom()
  sizeCrowd()
  let moved = moveBlobs()
  if (pourDrops()) moved = true
  if (blobs.some(b => b.lamp === TOP)) moved = true
  return moved
}

// A new turn: whatever was still dripping is gone; the bottom lamp keeps its wax.
function resetGlass() {
  blobs = blobs.filter(b => b.lamp === BOTTOM)
  drips = 0
  workBody = Math.floor(Math.random() * BODIES.length)
}

// ---------- frames ----------

const tinted = new Map<number, number>()
const tint = (c: number) => {
  let t = tinted.get(c)
  if (t === undefined) tinted.set(c, (t = mix(c, WHITE, 0.3)))
  return t
}
const halo = new Map<string, number>()
const glow = (bg: number, c: number, strong: boolean) => {
  const k = `${bg},${c},${strong}`
  let t = halo.get(k)
  if (t === undefined) halo.set(k, (t = mix(bg, c, strong ? 0.3 : 0.14)))
  return t
}

function frame(): Uint32Array {
  const out = px
  const n = W * H
  const p3 = phase * 3
  for (let i = 0; i < n; i++) {
    const o = p3 + bgOff[i]
    switch (pix[i]) {
      case P_WALL:
        out[i] = glassPalette[q(o)]
        break
      case P_LIQ:
        out[i] = liquid[i]
        break
      case P_GLOSS:
        out[i] = tint(liquid[i])
        break
      case P_BASE_HI:
        out[i] = baseHi[q(o)]
        break
      case P_BASE:
        out[i] = baseMid[q(o)]
        break
      case P_BASE_LO:
        out[i] = baseLo[q(o)]
        break
      case P_METAL_HI:
        out[i] = metalHi[q(o)]
        break
      case P_METAL:
        out[i] = metalMid[q(o)]
        break
      case P_METAL_LO:
        out[i] = metalLo[q(o)]
        break
      default:
        out[i] = BG
    }
  }

  // Lava: a metaball field, the sum of r²/d², with each blob's distance
  // stretched by its shape (a teardrop's tail trails behind it). A pixel sees
  // the blobs of its own lamp and any droplet. Inside the surface (field ≥ 1)
  // a pixel takes the colour of the blob that counts most there, brighter
  // toward its core, with a hot spot up and to the left; where two blobs of
  // different colours have merged, their colours swirl together. Just
  // outside, a soft halo.
  owner.fill(-1)
  const nb = blobs.length
  if (nb > 0) {
    const rs = blobs.map(b => radius(b) ** 2)
    const ix = blobs.map(b => 1 / (b.sx * b.sx))
    const iLead = blobs.map(b => 1 / (b.lead * b.lead))
    const iTail = blobs.map(b => 1 / (b.tail * b.tail))
    const up = blobs.map(b => b.vy < 0) // rising: the tail hangs below
    const lampOf = blobs.map(b => b.lamp)
    const swirlT = frameNo * 0.05
    for (let k = 0; k < lampPx.length; k++) {
      const i = lampPx[k]
      const x = (i % W) + 0.5
      const y = Math.floor(i / W) + 0.5
      const side = y < mid ? TOP : BOTTOM
      let f = 0
      let best = 0
      let second = 0
      let bi = -1
      let si = -1
      for (let j = 0; j < nb; j++) {
        if (lampOf[j] !== side && lampOf[j] !== FALLING) continue
        const dx = x - blobs[j].x
        const dy = y - blobs[j].y
        const c = rs[j] / (dx * dx * ix[j] + dy * dy * (dy > 0 === up[j] ? iTail[j] : iLead[j]) + 0.3)
        f += c
        if (c > best) {
          second = best
          si = bi
          best = c
          bi = j
        } else if (c > second) {
          second = c
          si = j
        }
      }
      if (f < 0.55 || bi < 0) continue
      const b = blobs[bi]
      const lava = LAVA[b.body]
      const gloss = pix[i] === P_GLOSS
      if (f < 1) {
        const g = glow(liquid[i], lava[3], f >= 0.75)
        out[i] = gloss ? tint(g) : g
        continue
      }
      owner[i] = bi
      const r = Math.sqrt(rs[bi])
      const hx = x - (b.x - r * 0.38)
      const hy = y - (b.y - r * 0.42)
      const other = si >= 0 ? blobs[si].body : b.body
      // Shaded by the blob's own field, so each keeps its own round core even
      // inside a merged shape. Where two colours have merged, the line between
      // them wavers and drifts, so they seem to swirl.
      const c =
        second > 0.6 * best && other !== b.body
          ? best > second * (1 + 0.35 * Math.sin(x * 0.45 + y * 0.6 + swirlT))
            ? lava[3]
            : LAVA[other][3]
          : hx * hx + hy * hy < (r * 0.26) ** 2
            ? lava[5]
            : best > 2.6
              ? lava[4]
              : best > 1.35
                ? lava[3]
                : lava[2]
      out[i] = gloss ? tint(c) : c
    }
    // Flecks: a twinkle in the colour of the activity, wherever the wax is
    // still the fleck's own blob.
    for (let j = 0; j < nb; j++) {
      const b = blobs[j]
      if (b.flecks.length === 0) continue
      const r = Math.sqrt(rs[j])
      for (const fl of b.flecks) {
        const fx = Math.floor(b.x + Math.cos(fl.a) * fl.d * r * b.sx)
        const fy = Math.floor(b.y + Math.sin(fl.a) * fl.d * r * (b.lead + b.tail) * 0.5)
        if (fx < 0 || fx >= W || fy < 0 || fy >= H) continue
        const i = fy * W + fx
        if (owner[i] !== j) continue
        const lit = Math.floor((frameNo + fl.a * 40) / 9) % 3 !== 0
        out[i] = lit ? FLECK[fl.k] : FLECK_DIM[fl.k]
      }
    }
  }
  return out
}

// Base64, kept up to date cell by cell: a cell is 12 bytes, exactly 16
// characters, so only the cells that changed are re-encoded.
const B64 = Uint8Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', ch => ch.charCodeAt(0))
let encoded: string[] = []
const codes = new Array<number>(16)

function encodeCell(cell: number) {
  let i = cell * 12
  for (let o = 0; o < 16; i += 3, o += 4) {
    const n = (wordBytes[i] << 16) | (wordBytes[i + 1] << 8) | wordBytes[i + 2]
    codes[o] = B64[n >> 18]
    codes[o + 1] = B64[(n >> 12) & 63]
    codes[o + 2] = B64[(n >> 6) & 63]
    codes[o + 3] = B64[n & 63]
  }
  encoded[cell] = String.fromCharCode.apply(null, codes)
}

const encodedString = () => encoded.join('')

// The frame's cells, encoded; undefined when `onlyIfChanged` and nothing on
// screen would change, so no blit.
function cells(onlyIfChanged = false): string | undefined {
  const p = frame()
  const rows = H / 2
  if (encoded.length !== words.length / 3) {
    encoded = new Array<string>(words.length / 3).fill('')
    sentOnce = false
  }
  let changed = !sentOnce
  for (let r = 0; r < rows; r++) {
    const up = 2 * r * W
    const down = up + W
    for (let x = 0; x < W; x++) {
      const cell = r * W + x
      const o = cell * 3
      const f = p[up + x]
      const b = p[down + x]
      if (!sentOnce || words[o + 1] !== f || words[o + 2] !== b) {
        words[o + 1] = f
        words[o + 2] = b
        encodeCell(cell)
        changed = true
      }
    }
  }
  if (onlyIfChanged && !changed) return undefined
  sentOnce = true
  return encodedString()
}

function setLabel(text: string) {
  if (text === label) return
  label = text
  labelDirty = true
}

function describe() {
  if (!turnActive) return
  const what = running > 0 ? activity : 'thinking'
  if (tasks.length > 0) {
    const done = tasks.filter(t => t.status === 'completed').length
    setLabel(`${done}/${tasks.length} tasks · ${what}`)
  } else setLabel(`working · ${what}`)
}

// A new task list (or an update). A task keeps its colour and size; a new one
// takes the next colour and a size from how much there is to it (`text`). A
// completed task's blob drips away (syncBlobs).
function setTasks(next: { id: string; subject: string; status: Status; text?: string }[]) {
  const was = new Map(tasks.map(t => [t.id, t]))
  tasks = next.map(t => {
    const old = was.get(t.id)
    if (old) return { ...old, subject: t.subject, status: t.status }
    const body = nextBody++ % BODIES.length
    return { id: t.id, subject: t.subject, status: t.status, body, size: taskSize(t.text ?? t.subject) }
  })
  labelDirty = true
}

// One frame of work; the timer a hook starts paints what it returns.
function tickWork(): { cells?: string; invalidate: boolean; stop: boolean } {
  const invalidate = labelDirty
  labelDirty = false
  if (H === 0) return { invalidate, stop: false }
  if (calm && !turnActive && slowSkip++ % 4 !== 0) return { invalidate, stop: false }
  const moved = step()
  calm = !moved
  phase = (phase + (moved ? 0.0009 : 0.0025)) % 1
  // Stop once all is still and the liquid has cooled to its dimmest glow.
  const stop = !moved && !turnActive && Date.now() - doneAt > DRIFT_AFTER_DONE_MS && liqLevel === 0
  return { cells: cells(true), invalidate, stop }
}

function stopFrames() {
  stopTimer?.cancel()
  stopTimer = undefined
}

function elapsed(ms: number) {
  const s = Math.round(ms / 1000)
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`
}

const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

// ---------- hooks ----------
// Each hook that changes the picture makes sure the frame timer runs; the
// timer stops itself once the wax has settled and the lamps have cooled after
// the work is done.

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'sand', description: 'Open the sandglass pane' })
    void $.ui.open({ id: PANE, title: 'Sandglass' })
    return next(e)
  })

  on('command.run', { command: 'sand' }, async $ => {
    const opened = await $.ui.open({ id: PANE, title: 'Sandglass' })
    return { text: opened.isPlaced ? 'Sandglass open.' : 'Sandglass is waiting for room in the terminal.' }
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      updateHeat() // the lamps cooled while idle
      turnActive = true
      turnStartedAt = Date.now()
      running = 0
      if (tasks.every(t => t.status === 'completed')) tasks = []
      resetGlass()
      describe()
      labelDirty = true
      if (!stopTimer)
        stopTimer = $.clock.every(FAST_MS, () => {
          const t = tickWork()
          if (t.invalidate) $.ui.invalidate('ui.render')
          if (t.cells) void $.ui.blit({ requestId: PANE, key: KEY, cells: t.cells }).catch(() => {})
          if (t.stop) stopFrames()
        })
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined && turnActive) {
      updateHeat()
      turnActive = false
      running = 0
      doneAt = Date.now()
      setLabel(`done · ${elapsed(doneAt - turnStartedAt)}`)
      if (!stopTimer)
        stopTimer = $.clock.every(FAST_MS, () => {
          const t = tickWork()
          if (t.invalidate) $.ui.invalidate('ui.render')
          if (t.cells) void $.ui.blit({ requestId: PANE, key: KEY, cells: t.cells }).catch(() => {})
          if (t.stop) stopFrames()
        })
    }
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    if (e.tool === 'TodoWrite') {
      setTasks(e.todos.map((t, i) => ({ id: String(i), subject: t.content, status: t.status })))
    } else if (e.tool === 'TaskUpdate' && e.status !== undefined) {
      const status = e.status
      if (status === 'deleted') setTasks(tasks.filter(t => t.id !== e.taskId))
      else setTasks(tasks.map(t => (t.id === e.taskId ? { ...t, status } : t)))
    }
    const bookkeeping = isBookkeeping(e.tool)
    const [kind, verb] = TOOL_KIND[e.tool] ?? ['other', e.tool.replace(/^mcp__.*__/, '').toLowerCase()]
    running++
    if (!bookkeeping) kindNow = kind // task-list updates aren't an activity
    activity = verb
    describe()
    try {
      const ran = await next(e)
      if (e.tool === 'TaskCreate') {
        const id = (ran as { result?: { task?: { id?: string } } }).result?.task?.id
        if (typeof id === 'string')
          setTasks([...tasks, { id, subject: e.subject, status: 'pending', text: `${e.subject} ${e.description ?? ''}` }])
      }
      return ran
    } finally {
      running = Math.max(0, running - 1)
      if (!bookkeeping) {
        lastToolEnd = nowMs()
        if (turnActive) drips++ // pinches a droplet off the blob being worked on
      }
      describe()
    }
  }).catch(($, e, next) => next(e)) // a sandglass fault never gets in a tool's way

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Raster } = $.ui.resolve(e) as any
    const isDock = e.props.placement === 'dock'
    const cols = e.props.bodyColumns
    const room = e.props.scroll.bodyRows
    // The largest glass of the one fixed shape that fits the pane, odd-width so
    // it is symmetric about a pixel.
    const tall = isDock ? room - LABEL_ROWS : Math.min(room - LABEL_ROWS, INLINE_ROWS)
    let w = Math.min(cols - 2, MAX_W, Math.floor(tall / ASPECT))
    if (w % 2 === 0) w--
    w = Math.max(MIN_W, w)
    const rows = Math.round(w * ASPECT)
    if (W !== w || H !== rows * 2) build(w, rows)
    labelDirty = false
    if (!stopTimer)
      stopTimer = $.clock.every(FAST_MS, () => {
        const t = tickWork()
        if (t.invalidate) $.ui.invalidate('ui.render')
        if (t.cells) void $.ui.blit({ requestId: PANE, key: KEY, cells: t.cells }).catch(() => {})
        if (t.stop) stopFrames()
      })

    // The glass, and under it one line of flavor text.
    const lw = Math.max(W, Math.min(cols - 1, 30))
    return (
      <Box flexDirection="column" alignItems="center">
        {Raster ? (
          <Raster key={KEY} columns={W} rows={H / 2} cells={cells()} />
        ) : (
          <Text dimColor>The sandglass draws in the terminal only.</Text>
        )}
        <Box width={lw} marginTop={1} justifyContent="center">
          <Text color="#e6dcff" bold>
            {short(label, lw)}
          </Text>
        </Box>
      </Box>
    )
  })
}
