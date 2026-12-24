// Original side-view drawings of each exercise, built from pure geometry so they work offline,
// follow light and dark themes, and can be unit tested cleanly without a browser DOM.

export type Vec2 = [number, number];
export type SvgAttrs = Record<string, string | number>;
export interface SvgSpec {
  tag: string;
  attrs: SvgAttrs;
  text?: string;
}

export interface PoseInput {
  hip: Vec2;
  sh?: Vec2;
  head?: Vec2;
  lean?: number;
  arm?: number;
  arm2?: number;
  leg?: number;
  leg2?: number;
  hand: Vec2;
  hand2?: Vec2;
  foot: Vec2;
  foot2?: Vec2;
  toe?: number;
  toe2?: number;
  /** Places the elbow directly, for an arm that points partly at the viewer. */
  elbow?: Vec2;
}

export interface SolvedPose extends PoseInput {
  sh: Vec2;
  head: Vec2;
  up: Vec2;
  rear: Vec2;
  el: Vec2;
  ha: Vec2;
  kn: Vec2;
  an: Vec2;
  el2?: Vec2;
  ha2?: Vec2;
  kn2?: Vec2;
  an2?: Vec2;
}

type Muscle = 'chest' | 'shoulders' | 'triceps' | 'back' | 'core' | 'glutes' | 'quads' | 'hamstrings' | 'calves' | 'hips' | 'sides' | 'lower-back';

/** Equipment behind and in front of the person. */
interface Drawing {
  back: SvgSpec[];
  front: SvgSpec[];
}

interface SceneDef {
  poses: PoseInput[];
  hold?: boolean;
  arrow?: [Vec2, Vec2];
  /** Muscles to highlight. */
  works: Muscle[];
  /** Pose values that follow a curve, for joints that turn around a fixed machine pivot. */
  track?: (t: number) => Partial<PoseInput>;
  draw: (p: SolvedPose, t: number) => Drawing;
  extra?: (p: SolvedPose) => SvgSpec[];
  /** Draws the scene at this size, standing on the same floor, to leave room for the caption. */
  scale?: number;
  /** Repeats smoothly, with `t` running 0 to 2 over `ms`. `reverse` alternates two turns each way. */
  cycle?: { ms: number; reverse?: boolean };
}

/** A pose seen from the front, for movements that go sideways. Left and right are the viewer's. */
interface FrontPose {
  hip: Vec2;
  lean?: number;
  /** Elbow and hand of the left arm, then the right. Shorter arms look like they point at the viewer. */
  arms: [[Vec2, Vec2], [Vec2, Vec2]];
  /** Ankles, when not standing on the floor. */
  feet?: [Vec2, Vec2];
  /** Set when the right arm only helps, so just the left one is highlighted. */
  leftOnly?: boolean;
}

interface FrontScene {
  front: (t: number) => FrontPose;
  works: Muscle[];
  hold?: boolean;
  arrow?: [Vec2, Vec2];
  scale?: number;
  cycle?: undefined;
  /** Equipment held in the hands. */
  held?: (p: FrontPose, t: number) => SvgSpec[];
  /** Equipment behind the body. */
  back?: () => SvgSpec[];
}

const G = 168; // floor height
const BODY = { torso: 46, upper: 25, fore: 24, thigh: 34, shin: 33, neck: 18, head: 10, toe: 13 };

const rad = (d: number): number => (d * Math.PI) / 180;
const add = (a: Vec2, b: Vec2, k = 1): Vec2 => [a[0] + b[0] * k, a[1] + b[1] * k];
/** The point `r` away from `c`, at `deg` clockwise from straight ahead. */
const orbit = (c: Vec2, r: number, deg: number): Vec2 => add(c, [Math.cos(rad(deg)), Math.sin(rad(deg))], r);

/** Finds the middle joint of a limb. `bend` picks which side it folds to. */
function limb(from: Vec2, to: Vec2, a: number, b: number, bend: number): { mid: Vec2; end: Vec2 } {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const full = Math.hypot(dx, dy) || 1;
  const ux = dx / full;
  const uy = dy / full;
  const d = Math.min(full, a + b - 0.5);
  const x = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  return {
    mid: [from[0] + ux * x - uy * h * bend, from[1] + uy * x + ux * h * bend],
    end: [from[0] + ux * d, from[1] + uy * d],
  };
}

function solve(pose: PoseInput): SolvedPose {
  const { hip, lean = 0, arm = 1, leg = -1 } = pose;
  const up: Vec2 = pose.sh
    ? (() => {
        const v: Vec2 = [pose.sh[0] - hip[0], pose.sh[1] - hip[1]];
        const n = Math.hypot(...v) || 1;
        return [v[0] / n, v[1] / n];
      })()
    : [Math.sin(rad(lean)), -Math.cos(rad(lean))];
  const sh = pose.sh || add(hip, up, BODY.torso);
  const rear: Vec2 = [up[1], -up[0]];
  const p: SolvedPose = {
    ...pose,
    hip,
    sh,
    up,
    rear,
    head: pose.head || add(sh, up, BODY.neck),
    el: [0, 0],
    ha: [0, 0],
    kn: [0, 0],
    an: [0, 0],
  };
  const a = limb(sh, pose.hand, BODY.upper, BODY.fore, arm);
  p.el = pose.elbow ?? a.mid;
  p.ha = pose.elbow ? pose.hand : a.end;
  const l = limb(hip, pose.foot, BODY.thigh, BODY.shin, leg);
  p.kn = l.mid;
  p.an = l.end;
  if (pose.hand2) {
    const b = limb(sh, pose.hand2, BODY.upper, BODY.fore, pose.arm2 ?? arm);
    p.el2 = b.mid;
    p.ha2 = b.end;
  }
  if (pose.foot2) {
    const b = limb(hip, pose.foot2, BODY.thigh, BODY.shin, pose.leg2 ?? leg);
    p.kn2 = b.mid;
    p.an2 = b.end;
  }
  return p;
}

/* ---------- Drawing pieces ---------- */

const spec = (tag: string, attrs: SvgAttrs, text?: string): SvgSpec => ({ tag, attrs, text });
const ln = (a: Vec2, b: Vec2, cls: string, w?: number): SvgSpec =>
  spec('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: cls, ...(w != null ? { 'stroke-width': w } : {}) });
const dot = (c: Vec2, r: number, cls: string): SvgSpec =>
  spec('circle', { cx: c[0], cy: c[1], r, class: cls });
const box = (x: number, y: number, w: number, h: number, cls: string, r = 1.5): SvgSpec =>
  spec('rect', { x, y, width: w, height: h, rx: r, class: cls });
const frame = (a: Vec2, b: Vec2, w = 6) => ln(a, b, 'art-frame', w);
const pad = (a: Vec2, b: Vec2, w = 13) => ln(a, b, 'art-pad', w);
const lever = (a: Vec2, b: Vec2, w = 6) => ln(a, b, 'art-lever', w);
const grip = (a: Vec2, b: Vec2, w = 7) => ln(a, b, 'art-grip', w);
const cable = (...points: Vec2[]): SvgSpec =>
  spec('polyline', { points: points.map(q => q.join(',')).join(' '), class: 'art-cable' });
const pulley = (c: Vec2) => dot(c, 5, 'art-pulley');
const floorBar = (a: number, b: number) => frame([a, G - 2], [b, G - 2], 7);

/** A point along the torso, `off` units towards the back (or the chest if negative). */
const along = (p: SolvedPose, f: number, off = 0): Vec2 =>
  add(add(p.hip, p.up, BODY.torso * f), p.rear, off);
function stack(x: number, t: number, top = 34): { parts: SvgSpec[]; lid: Vec2 } {
  const plate = 7;
  const count = 10;
  const moving = 4;
  const base = G - 7;
  const width = 26;
  const out: SvgSpec[] = [
    box(x + 3, top, width - 6, G - top - 3, 'art-tower', 3),
    frame([x, top], [x, G]),
    frame([x + width, top], [x + width, G]),
    frame([x - 3, top], [x + width + 3, top], 7),
  ];
  let lid: Vec2 = [x + width / 2, top];
  for (let i = 0; i < count; i++) {
    const y = base - (i + 1) * plate - (i >= count - moving ? t * 24 : 0);
    out.push(box(x + 4, y, width - 8, plate - 1.2, 'art-plate'));
    if (i === count - moving) out.push(dot([x + width / 2, y + 2.9], 2.6, 'art-pin'));
    lid = [x + width / 2, y];
  }
  return { parts: out, lid };
}

function dumbbell(c: Vec2, angle = 0, len = 24): SvgSpec[] {
  const u: Vec2 = [Math.cos(rad(angle)), Math.sin(rad(angle))];
  const a = add(c, u, -len / 2);
  const b = add(c, u, len / 2);
  return [
    ln(a, b, 'art-grip', 3.5),
    ln(add(a, u, -1), add(a, u, 3), 'art-grip', 12),
    ln(add(b, u, 1), add(b, u, -3), 'art-grip', 12),
  ];
}

function bench(x1: number, x2: number, y: number): SvgSpec[] {
  return [
    frame([x1 + 10, y + 6], [x1 + 10, G - 1]),
    frame([x2 - 10, y + 6], [x2 - 10, G - 1]),
    floorBar(x1 + 2, x2 - 2),
    pad([x1, y], [x2, y], 12),
  ];
}

/* ---------- Detailed figure ---------- */

const r2 = (n: number): number => Math.round(n * 100) / 100;
const xy = (q: Vec2): string => `${r2(q[0])} ${r2(q[1])}`;
const path = (d: string, cls: string, attrs: SvgAttrs = {}): SvgSpec => spec('path', { d, class: cls, ...attrs });
const mid = (a: Vec2, b: Vec2, f: number): Vec2 => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];

/** A smooth closed outline through every point. */
function blob(pts: Vec2[]): string {
  const at = (i: number) => pts[(i + pts.length) % pts.length];
  const parts = pts.map((a, i) => {
    const b = at(i + 1);
    const c1 = add(a, [b[0] - at(i - 1)[0], b[1] - at(i - 1)[1]], 1 / 6);
    const c2 = add(b, [at(i + 2)[0] - a[0], at(i + 2)[1] - a[1]], -1 / 6);
    return `C${xy(c1)} ${xy(c2)} ${xy(b)}`;
  });
  return `M${xy(pts[0])}${parts.join('')}Z`;
}

/** A limb with round ends of radius `ra` and `rb`, and muscle bulging on its back and front. */
function flesh(a: Vec2, b: Vec2, ra: number, rb: number, back = 0, front = 0): string {
  const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const side: Vec2 = [-(b[1] - a[1]) / n, (b[0] - a[0]) / n];
  const belly = mid(a, b, 0.4);
  const r = (ra + rb) / 2;
  return (
    `M${xy(add(a, side, ra))}Q${xy(add(belly, side, r + back))} ${xy(add(b, side, rb))}` +
    `A${rb} ${rb} 0 0 0 ${xy(add(b, side, -rb))}` +
    `Q${xy(add(belly, side, -r - front))} ${xy(add(a, side, -ra))}` +
    `A${ra} ${ra} 0 0 0 ${xy(add(a, side, ra))}Z`
  );
}

function detailedLeg(hip: Vec2, kn: Vec2, an: Vec2, toe: number, far = ''): SvgSpec[] {
  const d: Vec2 = [Math.cos(rad(toe)), Math.sin(rad(toe))];
  const at = (x: number, y: number): Vec2 => add(add(an, d, x), [d[1], -d[0]], y);
  return [
    path(flesh(kn, an, 5.6, 3.6, 3.4, 0.4), `art-skin${far}`),
    path(flesh(hip, kn, 8.6, 5.8, 1.5, 2), `art-skin${far}`),
    path(flesh(hip, mid(hip, kn, 0.62), 9.4, 8, 1, 1.4), `art-shorts${far}`),
    path(flesh(mid(kn, an, 0.8), an, 4.1, 4), `art-sock${far}`),
    path(blob([at(-5, 2), at(3, 3), at(8, -0.5), at(14, -2.2), at(15, -5), at(5, -5.4), at(-6, -5.2)]), `art-shoe${far}`),
  ];
}

function detailedArm(sh: Vec2, el: Vec2, ha: Vec2, far = ''): SvgSpec[] {
  return [
    path(flesh(sh, el, 5.8, 4.2, 1.6, 1.2), `art-skin${far}`),
    path(flesh(el, ha, 4.4, 2.9, 1.6, 1), `art-skin${far}`),
    path(flesh(sh, mid(sh, el, 0.5), 7, 5.9, 0.8, 0.6), `art-sleeve${far}`),
    spec('circle', { cx: r2(ha[0]), cy: r2(ha[1]), r: 4.4, class: `art-skin${far}` }),
  ];
}

/** Shifts a joint away from the viewer, so the far limb shows beside the near one. */
const farOff = (q: Vec2): Vec2 => add(q, [4, -2.5]);

function detailedFigure(p: SolvedPose): SvgSpec[] {
  const t = (f: number, off: number) => along(p, f, off);
  const h = (x: number, y: number): Vec2 => add(add(p.head, p.rear, -x), p.up, y);
  const foot = p.an2 ?? p.an;
  const farLeg = limb(farOff(p.hip), [farOff(foot)[0], foot[1]], BODY.thigh, BODY.shin, (p.an2 && p.leg2) ?? p.leg ?? -1);
  const farToe = (p.an2 ? p.toe2 : p.toe) ?? 0;
  return [
    ...detailedArm(farOff(p.sh), farOff(p.el2 ?? p.el), farOff(p.ha2 ?? p.ha), '-far'),
    ...detailedLeg(farOff(p.hip), farLeg.mid, farLeg.end, farToe, '-far'),
    path(flesh(t(0.98, 0), h(-1, -5), 5.4, 4.6), 'art-skin'),
    path(
      blob([t(-0.1, 8), t(0.25, 7), t(0.7, 10), t(0.98, 7), t(1.1, 2), t(1.05, -5), t(0.8, -11.5), t(0.55, -9.5), t(0.25, -8.5), t(-0.1, -8)]),
      'art-shirt',
    ),
    ...detailedLeg(p.hip, p.kn, p.an, p.toe ?? 0),
    path(
      blob([h(0, 10.5), h(6, 9), h(8.8, 4.8), h(8.6, 1.8), h(11, -1.4), h(8.9, -3), h(9, -5), h(7.6, -8.6), h(3, -9.2), h(-3, -5), h(-8, -4), h(-9.5, 2), h(-7, 8)]),
      'art-skin',
    ),
    path(
      blob([h(8, 6.4), h(5.5, 10.6), h(0, 12.2), h(-7, 10), h(-10.8, 3), h(-9, -4.6), h(-5, -4), h(-3.6, 1.4), h(-0.5, 2.6), h(1.6, 6)]),
      'art-hair',
    ),
    spec('circle', { cx: r2(h(-1.8, -0.8)[0]), cy: r2(h(-1.8, -0.8)[1]), r: 2, class: 'art-ear' }),
    spec('circle', { cx: r2(h(6, 1.4)[0]), cy: r2(h(6, 1.4)[1]), r: 0.95, class: 'art-hair' }),
  ];
}

/** A point along a limb, `off` units towards its back (or its front if negative). */
function beside(a: Vec2, b: Vec2): (f: number, off: number) => Vec2 {
  const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const side: Vec2 = [-(b[1] - a[1]) / n, (b[0] - a[0]) / n];
  return (f, off) => add(mid(a, b, f), side, off);
}

const glowAt = (t: number): SvgAttrs => ({ 'fill-opacity': r2(0.65 + 0.35 * t) });

/** Working muscles, glowing more as the effort `t` rises. */
function muscleGlow(p: SolvedPose, works: Muscle[], t: number, layer: 'torso' | 'arm'): SvgSpec[] {
  const glow = glowAt(t);
  const q = (f: number, off: number) => along(p, f, off);
  const out: SvgSpec[] = [];
  if (layer === 'torso') {
    const e = beside(p.hip, p.kn);
    const c = beside(p.kn, p.an);
    const shapes: Partial<Record<Muscle, Vec2[]>> = {
      chest: [q(1, -2), q(0.96, -7), q(0.8, -11), q(0.58, -9.6), q(0.52, -5), q(0.6, 0), q(0.8, 1)],
      back: [q(0.94, 7), q(0.68, 9.4), q(0.4, 7.4), q(0.22, 5.4), q(0.3, 1), q(0.52, -3.5), q(0.8, -4)],
      'lower-back': [q(0.52, 8), q(0.28, 7.4), q(0.06, 8), q(0.06, 2.6), q(0.28, 2.4), q(0.48, 3.4)],
      core: [q(0.6, -9.2), q(0.32, -8.4), q(0.1, -7.6), q(0.12, -2), q(0.36, -1), q(0.58, -3.4)],
      glutes: [q(0.14, 8), q(-0.04, 9.4), q(-0.18, 6), q(-0.18, 0), q(-0.04, 1), q(0.08, 3.4)],
      quads: [e(0.2, -6.5), e(0.5, -8.6), e(0.8, -7.2), e(0.96, -4), e(0.8, -1), e(0.45, -0.8)],
      hamstrings: [e(0.2, 7), e(0.5, 8.4), e(0.8, 6.8), e(0.96, 4), e(0.8, 0.8), e(0.45, 0.4)],
      calves: [c(0.08, 4.6), c(0.3, 7.4), c(0.55, 6), c(0.8, 3.4), c(0.55, 0.8), c(0.25, 0.4)],
      hips: [q(0.18, -8), q(0.02, -8.8), e(0.25, -8.8), e(0.5, -7.4), e(0.36, -2), q(0.06, -1.5)],
    };
    for (const m of works) {
      const shape = shapes[m];
      if (shape) out.push(path(blob(shape), 'art-work', glow));
    }
  }
  if (layer === 'arm' && works.includes('triceps')) {
    const e = beside(p.sh, p.el);
    out.push(path(blob([e(0.25, 4.6), e(0.55, 5.4), e(0.95, 3.2), e(0.75, 1.2), e(0.4, 1)]), 'art-work', glow));
  }
  if (layer === 'arm' && works.includes('shoulders')) {
    out.push(path(flesh(add(p.sh, p.up, 1), mid(p.sh, p.el, 0.26), 5.2, 3.4), 'art-work', glow));
  }
  return out;
}

/* ---------- Front view ---------- */

const FRONT = { shoulder: 13.5, hip: 5.5 };
const frontUp = (p: Pick<FrontPose, 'lean'>): Vec2 => [Math.sin(rad(p.lean ?? 0)), -Math.cos(rad(p.lean ?? 0))];
/** A point on the torso, `f` of the way up and `x` to the viewer's right. */
const frontAt = (p: FrontPose, f: number, x: number): Vec2 => {
  const up = frontUp(p);
  return add(add(p.hip, up, BODY.torso * f), [-up[1], up[0]], x);
};
const frontShoulder = (p: FrontPose, side: -1 | 1): Vec2 => frontAt(p, 0.95, side * FRONT.shoulder);

function frontFigure(p: FrontPose, works: Muscle[], effort: number, held: SvgSpec[]): SvgSpec[] {
  const q = (f: number, x: number) => frontAt(p, f, x);
  const h = (x: number, y: number): Vec2 => add(q(1.42, x), frontUp(p), y);
  const both = (half: Vec2[], at: (a: number, b: number) => Vec2): Vec2[] => [
    ...half.map(([x, y]) => at(-x, y)),
    ...half.slice().reverse().map(([x, y]) => at(x, y)),
  ];
  const glow = glowAt(effort);
  const leg = (side: -1 | 1): SvgSpec[] => {
    const hip: Vec2 = p.feet ? q(0, side * FRONT.hip) : [p.hip[0] + side * FRONT.hip, p.hip[1]];
    const an: Vec2 = p.feet?.[side < 0 ? 0 : 1] ?? [p.hip[0] + side * 11, G - 6];
    const kn = mid(hip, an, 0.52);
    const out = beside(kn, an); // positive is to the viewer's left of a hanging leg
    const n = Math.hypot(an[0] - kn[0], an[1] - kn[1]);
    const at = (x: number, y: number): Vec2 => out(1 - y / n, -side * x);
    return [
      path(flesh(kn, an, 5.4, 3.5, 1.6, 1.6), 'art-skin'),
      path(flesh(hip, kn, 8, 5.6, 1, 1), 'art-skin'),
      path(flesh(hip, mid(hip, kn, 0.62), 8.8, 8, 0.6, 0.6), 'art-shorts'),
      path(flesh(mid(kn, an, 0.8), an, 4, 4), 'art-sock'),
      path(blob([at(-4.4, 1), at(-4.6, -4), at(0, -5.4), at(6, -5), at(6.4, -1.4), at(3.4, 2)]), 'art-shoe'),
    ];
  };
  const arm = (side: -1 | 1): SvgSpec[] => {
    const [el, ha] = p.arms[side < 0 ? 0 : 1];
    const sh = frontShoulder(p, side);
    return [
      ...detailedArm(sh, el, ha),
      ...(works.includes('shoulders') && !(p.leftOnly && side > 0) ? [path(flesh(sh, mid(sh, el, 0.3), 5.2, 3.6), 'art-work', glow)] : []),
    ];
  };
  return [
    ...leg(-1),
    ...leg(1),
    path(flesh(q(0.98, 0), q(1.3, 0), 5.6, 5), 'art-skin'),
    path(blob(both([[10.5, -0.12], [9.6, 0.25], [12.4, 0.68], [16, 0.92], [12.5, 1.04], [5, 1.08]], (x, f) => q(f, x))), 'art-shirt'),
    ...(works.includes('sides')
      ? [path(blob([q(0.88, -13), q(0.6, -11), q(0.28, -9.2), q(0.02, -9.4), q(0.06, -4.6), q(0.32, -3.6), q(0.62, -4.6)]), 'art-work', glow)]
      : []),
    dot(h(-8.6, 0), 2.2, 'art-ear'),
    dot(h(8.6, 0), 2.2, 'art-ear'),
    path(blob(both([[2.6, -10], [7, -6.4], [8.4, 0], [7.4, 6.4], [3, 10]], h)), 'art-skin'),
    path(blob([h(-8.8, 1.6), h(-9.2, 7), h(-5, 11.4), h(0, 12.4), h(5, 11.4), h(9.2, 7), h(8.8, 1.6), h(6.8, 5), h(0, 6.4), h(-6.8, 5)]), 'art-hair'),
    dot(h(-3.2, 0.6), 1, 'art-hair'),
    dot(h(3.2, 0.6), 1, 'art-hair'),
    dot(h(0, -2.6), 1.1, 'art-ear'),
    ...arm(-1),
    ...arm(1),
    ...held,
  ];
}

/** A cushion with a soft highlight along its upper face. */
const cushion = (a: Vec2, b: Vec2, w: number, light: Vec2): SvgSpec[] => [
  pad(a, b, w),
  ln(add(a, light, w * 0.26), add(b, light, w * 0.26), 'art-shine', 1.6),
];

/** A back cushion that follows the torso. */
const backCushion = (p: SolvedPose, from = 0.1, to = 1.02): SvgSpec[] =>
  cushion(along(p, from, 13), along(p, to, 13), 12, [-p.rear[0], -p.rear[1]]);

const shinBack = (p: SolvedPose): Vec2 => {
  const v: Vec2 = [p.an[0] - p.kn[0], p.an[1] - p.kn[1]];
  const n = Math.hypot(...v) || 1;
  return [-v[1] / n, v[0] / n];
};

/** Direction of a bar that runs away from the viewer. */
const DEPTH: Vec2 = [0.85, -0.53];

function legPressMachine(p: SolvedPose, t: number): Drawing {
  const s = stack(8, t);
  const carriage = add(p.hip, [-2, 27]);
  return {
    back: [
      floorBar(10, 196),
      ...s.parts,
      cable(carriage, [168, 139], [48, 158], [48, 31], [21, 31], s.lid),
      pulley([168, 139]),
      pulley([48, 158]),
      frame([34, 34], [48, 34], 6),
      pulley([48, 34]),
      frame([62, 147], [62, G - 2], 6),
      frame([56, 148], [182, 128.5], 7),
      frame([180, 80], [182, G - 2], 7),
      lever(add(p.hip, [-16, 18]), carriage, 8),
      lever(add(p.hip, [10, 16]), carriage, 8),
      ...cushion(add(p.hip, [-14, 17]), add(p.hip, [16, 13]), 12, [0, -1]),
      ...backCushion(p),
    ],
    front: [
      ...cushion([172, 76], [175, 128], 8, [-1, 0]),
      lever(add(p.hip, [10, 16]), p.ha, 4),
      grip(add(p.ha, [-5, 1]), add(p.ha, [6, -1]), 6),
    ],
  };
}

/** `bar` draws the wide bar, otherwise a single handle. */
function pulldownMachine(p: SolvedPose, t: number, bar: boolean): Drawing {
  const s = stack(180, t, 36);
  return {
    back: [
      floorBar(66, 208),
      ...s.parts,
      frame([193, 32], [112, 32], 8),
      frame([148, 112], [148, G - 2], 6),
      frame([148, 112], [122, 112], 5),
      frame([94, 146], [94, G - 2], 7),
      ...cushion([76, 146], [110, 146], 12, [0, -1]),
      cable(add(p.ha, DEPTH, 3), [118, 35], [193, 35], s.lid),
      pulley([118, 34]),
      pulley([193, 34]),
      ...(bar ? [grip(p.ha, add(p.ha, DEPTH, 20), 5)] : []),
    ],
    front: [...cushion([113, 112], [127, 112], 11, [0, -1]), bar ? grip(add(p.ha, DEPTH, -12), p.ha, 5) : grip(add(p.ha, [-7, 0]), add(p.ha, [7, 0]), 6)],
  };
}

/* ---------- Warm-up and stretch scenes, shared between routines ---------- */

const nothing = (): Drawing => ({ back: [], front: [] });
const post = (x: number): SvgSpec => frame([x, 36], [x, G - 2], 7);

/** A dashed loop showing the path of a circling joint. */
const loop = (c: Vec2, rx: number, ry: number): SvgSpec =>
  spec('polyline', {
    points: Array.from({ length: 41 }, (_, i) => `${r2(c[0] + rx * Math.cos((i * Math.PI) / 20))},${r2(c[1] + ry * Math.sin((i * Math.PI) / 20))}`).join(' '),
    class: 'art-cable',
    'stroke-dasharray': '4 5',
  });

/** One foot through a walking step: on the ground for the first half of `s` (0 to 2), swinging forward for the rest. */
function stepFoot(s: number): { x: number; y: number; toe: number } {
  const u = s % 2;
  if (u < 1) {
    const toe = u < 0.2 ? -14 * (1 - u / 0.2) : u < 0.6 ? 0 : (26 * (u - 0.6)) / 0.4;
    return { x: 19 - 38 * u, y: -13 * Math.max(0, Math.sin(rad(toe))), toe };
  }
  const v = u - 1;
  return { x: -19 + 38 * ease(v), y: -5.7 * (1 - v) - 7 * Math.sin(Math.PI * v), toe: 26 - 40 * v };
}

/** Walking on the spot at `x`, with the ankles `ground` high. */
const walk = (x: number, ground: number) => (t: number): Partial<PoseInput> => {
  const near = stepFoot(t);
  const far = stepFoot(t + 1);
  const hip: Vec2 = [x, ground - 66 + 2 * Math.cos(Math.PI * t) ** 2];
  const swing = 20 * Math.cos(Math.PI * t);
  const hand = (k: number): Vec2 => [hip[0] + 5 + swing * k, hip[1] - 1 - Math.abs(swing) * 0.15];
  return {
    hip,
    hand: hand(-1),
    hand2: hand(1),
    foot: [x + near.x, ground + near.y],
    foot2: [x + far.x, ground + far.y],
    toe: near.toe,
    toe2: far.toe,
  };
};

const STANDING: PoseInput = { hip: [112, 96], hand: [116, 96], foot: [112, 162] };

const WALK: SceneDef = {
  poses: [{ ...STANDING, lean: 3 }],
  arrow: [[150, 62], [180, 62]],
  works: [],
  scale: 0.9,
  cycle: { ms: 1300 },
  track: walk(112, 162),
  draw: nothing,
};

const TREADMILL: SceneDef = {
  poses: [{ ...STANDING, lean: 3 }],
  arrow: [[62, 150], [36, 150]],
  works: [],
  scale: 0.9,
  cycle: { ms: 1300 },
  track: walk(108, 157),
  draw: () => ({
    back: [box(48, 162, 138, 6, 'art-pad-fill', 3), frame([178, 66], [170, 162], 6), frame([148, 90], [175, 88], 5), ...cushion([170, 62], [180, 70], 8, [0, -1])],
    front: [],
  }),
};

const LEG_SWINGS: SceneDef = {
  poses: [{ hip: [112, 96], lean: 0, hand: [152, 74], foot: [112, 162], foot2: [112, 162] }],
  arrow: [[176, 112], [204, 104]],
  works: ['glutes', 'hamstrings'],
  scale: 0.9,
  track: t => {
    const deg = 118 - 66 * t;
    return { foot: orbit([112, 96], 65.5, deg), toe: deg - 90, lean: 4 - 7 * t };
  },
  draw: () => ({ back: [post(156)], front: [] }),
};

const HIP_CIRCLES: SceneDef = {
  poses: [STANDING],
  arrow: [[152, 100], [180, 100]],
  works: ['core', 'glutes'],
  scale: 0.9,
  cycle: { ms: 1800, reverse: true },
  track: t => {
    const x = -9 * Math.cos(Math.PI * t);
    const hip: Vec2 = [112 + x, 98 + 2 * Math.sin(Math.PI * t)];
    return { hip, lean: -1.2 * x, hand: add(hip, [3, -7]) };
  },
  draw: () => ({ back: [loop([112, 100], 30, 8)], front: [] }),
};

const ARM_CIRCLES: SceneDef = {
  poses: [{ ...STANDING, hip: [124, 96], foot: [124, 162] }],
  arrow: [[182, 76], [182, 30]],
  works: ['shoulders'],
  scale: 0.84,
  cycle: { ms: 1500, reverse: true },
  track: t => ({ hand: orbit([124, 50], 48, 50 - 180 * t) }),
  draw: () => ({ back: [loop([124, 50], 48, 48)], front: [] }),
};

const SQUAT: SceneDef = {
  poses: [
    { hip: [112, 96], lean: 2, hand: [120, 95], foot: [112, 162] },
    { hip: [88, 130], lean: 34, hand: [160, 86], foot: [112, 162] },
  ],
  arrow: [[172, 84], [172, 122]],
  works: ['quads', 'glutes'],
  scale: 0.9,
  draw: nothing,
};

const ANKLE_CIRCLES: SceneDef = {
  poses: [
    { hip: [112, 96], hand: [152, 74], foot: [134, 144], foot2: [112, 162], toe: -32 },
    { hip: [112, 96], hand: [152, 74], foot: [134, 144], foot2: [112, 162], toe: 42 },
  ],
  arrow: [[170, 132], [170, 156]],
  works: ['calves'],
  scale: 0.9,
  draw: () => ({ back: [post(156)], front: [] }),
};

const QUAD_STRETCH: SceneDef = {
  poses: [{ hip: [116, 96], lean: 1, hand: [97, 94], hand2: [152, 76], foot: [100, 99], foot2: [116, 162], toe: 172 }],
  hold: true,
  works: ['quads'],
  scale: 0.9,
  draw: () => ({ back: [post(158)], front: [] }),
};

const SEATED_HAMSTRING: SceneDef = {
  poses: [{ hip: [84, 119], lean: 36, hand: [134, 124], foot: [138, 157], foot2: [104, 162], toe: -62, toe2: 0 }],
  hold: true,
  works: ['hamstrings'],
  draw: () => ({ back: [frame([68, 136], [68, G - 2], 7), ...cushion([50, 134], [96, 134], 12, [0, -1])], front: [] }),
};

const STANDING_HAMSTRING: SceneDef = {
  poses: [{ hip: [92, 97], lean: 38, hand: [128, 107], foot: [140, 141], foot2: [92, 162], toe: -58, toe2: 0 }],
  hold: true,
  works: ['hamstrings'],
  draw: () => ({ back: [box(126, 149, 46, 19, 'art-pad-fill', 3)], front: [] }),
};

const DOORWAY_CHEST: SceneDef = {
  poses: [{ hip: [124, 99], lean: 6, hand: [105, 34], foot: [146, 162], foot2: [104, 159], arm: -1, toe2: 16 }],
  hold: true,
  works: ['chest'],
  scale: 0.9,
  draw: () => ({ back: [frame([103, 6], [103, G - 2], 9)], front: [] }),
};

const FIGURE_FOUR: SceneDef = {
  poses: [{ hip: [120, 151], sh: [74, 154], head: [56, 153], hand: [116, 131], foot: [136, 122], foot2: [166, 126], leg: 1, leg2: -1, toe: -30, toe2: -70 }],
  hold: true,
  works: ['glutes', 'hamstrings'],
  draw: () => ({ back: [pad([30, 165], [204, 165], 6)], front: [] }),
};

const CALF_STRETCH: SceneDef = {
  poses: [{ hip: [116, 104], lean: 16, hand: [169, 72], foot: [84, 162], foot2: [138, 162], toe2: 0 }],
  hold: true,
  works: ['calves'],
  scale: 0.9,
  draw: () => ({ back: [frame([178, 8], [178, G - 2], 9)], front: [] }),
};

const HIP_FLEXOR: SceneDef = {
  poses: [{ hip: [120, 122], lean: 0, hand: [148, 115], foot: [76, 155], foot2: [152, 157], toe: 170, toe2: 0 }],
  hold: true,
  works: ['hips'],
  draw: () => ({ back: [pad([56, 165], [184, 165], 6)], front: [] }),
};

const SHOULDER_ROLLS: SceneDef = {
  poses: [{ ...STANDING, head: [112, 32] }],
  arrow: [[142, 66], [142, 40]],
  works: ['shoulders'],
  scale: 0.9,
  cycle: { ms: 1700, reverse: true },
  track: t => {
    const sh: Vec2 = [112 + 5 * Math.sin(Math.PI * t), 49 + 5 * Math.cos(Math.PI * t)];
    return { sh, hand: add(sh, [5, 46]) };
  },
  draw: nothing,
};

const PULL_APART: FrontScene = {
  works: ['shoulders'],
  scale: 0.9,
  arrow: [[166, 32], [196, 32]],
  front: t => {
    const out = Math.sin(rad(8 + 82 * t));
    const near = Math.cos(rad(8 + 82 * t));
    const arm = (side: -1 | 1): [Vec2, Vec2] => {
      const el: Vec2 = [120 + side * (FRONT.shoulder + 25 * out), 53 + 7 * near];
      return [el, add(el, [side * (24 * out - 5 * near), -near])];
    };
    return { hip: [120, 96], arms: [arm(-1), arm(1)] };
  },
  held: (p, t) => [ln(p.arms[0][1], p.arms[1][1], 'art-band', 4 - 1.5 * t)],
};

const SIDE_REACH: FrontScene = {
  hold: true,
  works: ['sides'],
  scale: 0.9,
  front: () => ({ hip: [112, 96], lean: 18, arms: [[[117, 26], [139, 13]], [[151, 78], [127, 90]]] }),
};

const CROSS_BODY: FrontScene = {
  hold: true,
  works: ['shoulders'],
  scale: 0.9,
  front: () => ({ hip: [120, 96], arms: [[[131, 59], [154, 55]], [[147, 74], [127, 60]]], leftOnly: true }),
};

const SCENES: Record<string, SceneDef | FrontScene> = {
  'leg-press': {
    poses: [
      { hip: [126, 114], lean: -24, hand: [130, 114], foot: [164, 104], toe: -78 },
      { hip: [102, 118], lean: -24, hand: [106, 118], foot: [164, 104], toe: -78 },
    ],
    arrow: [[118, 34], [88, 38]],
    works: ['quads', 'glutes'],
    draw: legPressMachine,
  },
  'chest-press': {
    poses: [
      { hip: [70, 128], lean: -6, hand: [89, 94], foot: [118, 162] },
      { hip: [70, 128], lean: -6, hand: [111, 91], foot: [118, 162] },
    ],
    arrow: [[112, 66], [138, 66]],
    works: ['chest', 'shoulders', 'triceps'],
    draw: (p, t) => {
      const s = stack(186, t, 36);
      const pivot: Vec2 = [93, 38]; // the same distance from both hand positions, so the arm swings rigidly
      const swing: Vec2 = [p.ha[0] - pivot[0], p.ha[1] - pivot[1]];
      const n = Math.hypot(...swing);
      const crank: Vec2 = [-swing[1] / n, swing[0] / n];
      return {
        back: [
          floorBar(30, 212),
          ...s.parts,
          frame([42, G - 2], [42, 38], 7),
          frame([42, 38], [199, 38], 7),
          frame([42, 122], [66, 142], 6),
          frame([70, 146], [70, G - 2], 7),
          ...cushion([54, 142], [90, 142], 12, [0, -1]),
          ...backCushion(p),
          cable(add(pivot, crank, -9), [187, 45], [199, 45], s.lid),
          pulley([187, 45]),
          lever(farOff(pivot), farOff(p.ha), 4),
        ],
        front: [
          lever(pivot, p.ha, 6),
          dot(pivot, 9, 'art-pulley'),
          dot(pivot, 3.2, 'art-pin'),
          grip(add(p.ha, [0, -8]), add(p.ha, [0, 8]), 6),
        ],
      };
    },
  },
  'lat-pulldown': {
    poses: [
      { hip: [92, 130], lean: -4, hand: [117, 50], foot: [132, 162] },
      { hip: [92, 130], lean: -14, hand: [104, 87], foot: [132, 162] },
    ],
    arrow: [[146, 56], [146, 88]],
    works: ['back'],
    draw: (p, t) => pulldownMachine(p, t, true),
  },
  'seated-row': {
    poses: [
      { hip: [74, 130], lean: 2, hand: [122, 98], foot: [122, 162] },
      { hip: [74, 130], lean: 0, hand: [88, 95], foot: [122, 162] },
    ],
    arrow: [[162, 98], [138, 98]],
    works: ['back'],
    track: t => ({ hand: orbit([110, 39], 60.4, 78.5 + 33 * t) }),
    draw: (p, t) => {
      const s = stack(178, t, 36);
      const pivot: Vec2 = [110, 39];
      const crank = add(pivot, [p.ha[0] - pivot[0], p.ha[1] - pivot[1]], 0.15);
      return {
        back: [
          floorBar(46, 206),
          ...s.parts,
          frame([110, 39], [191, 39], 8),
          frame([74, 146], [74, G - 2], 7),
          ...cushion([56, 146], [94, 146], 12, [0, -1]),
          frame([114, 112], [114, G - 2], 6),
          frame([114, 112], [96, 102], 6),
          ...cushion([94, 112], [94, 84], 11, [-1, 0]),
          cable(crank, [180, 46], [191, 46], s.lid),
          pulley([180, 46]),
          lever(farOff(pivot), farOff(p.ha), 4),
        ],
        front: [
          lever(pivot, p.ha, 6),
          dot(pivot, 9, 'art-pulley'),
          dot(pivot, 3.2, 'art-pin'),
          grip(add(p.ha, [0, -8]), add(p.ha, [0, 8]), 6),
        ],
      };
    },
  },
  'leg-curl': {
    poses: [
      { hip: [68, 118], lean: -14, hand: [92, 97], foot: [134, 120], toe: -76 },
      { hip: [68, 118], lean: -14, hand: [92, 97], foot: [94, 150], toe: 22 },
    ],
    arrow: [[152, 132], [126, 160]],
    works: ['hamstrings'],
    track: t => ({ foot: orbit([102, 118], 32.8, 4 + 100 * t) }),
    draw: (p, t) => {
      const s = stack(8, t);
      const cam: Vec2 = [102, 118];
      const roller = add(mid(p.kn, p.an, 0.86), shinBack(p), 11.5);
      return {
        back: [
          floorBar(8, 170),
          ...s.parts,
          cable(s.lid, [21, 31], [42, 31], [42, 158], cam),
          frame([34, 34], [42, 34], 6),
          pulley([42, 34]),
          pulley([42, 158]),
          frame([72, 134], [72, G - 2], 7),
          frame([128, 103], [128, G - 2], 6),
          frame([128, 103], [108, 103], 5),
          ...cushion([52, 134], [94, 134], 12, [0, -1]),
          ...backCushion(p),
          lever(cam, roller, 6),
          dot(cam, 9, 'art-pulley'),
          dot(roller, 7, 'art-pad-fill'),
        ],
        front: [...cushion([92, 103], [112, 103], 10, [0, -1]), grip(add(p.ha, [0, 5]), add(p.ha, [0, -8]), 6)],
      };
    },
  },
  'leg-extension': {
    poses: [{ hip: [68, 118], lean: -14, hand: [78, 111], foot: [94, 150] }],
    arrow: [[126, 160], [152, 132]],
    works: ['quads'],
    track: t => {
      const deg = 100 - 94 * t;
      return { foot: orbit([102, 118], 32.8, deg), toe: deg - 82 };
    },
    draw: (p, t) => {
      const s = stack(8, t);
      const cam: Vec2 = [102, 118];
      const roller = add(mid(p.kn, p.an, 0.84), shinBack(p), -10.5);
      return {
        back: [
          floorBar(8, 150),
          ...s.parts,
          cable(s.lid, [21, 31], [42, 31], [42, 158], cam),
          frame([34, 34], [42, 34], 6),
          pulley([42, 34]),
          pulley([42, 158]),
          frame([72, 134], [72, G - 2], 7),
          ...cushion([52, 134], [94, 134], 12, [0, -1]),
          ...backCushion(p),
          lever(cam, roller, 6),
          dot(cam, 9, 'art-pulley'),
          dot(roller, 7, 'art-pad-fill'),
        ],
        front: [lever([80, 130], p.ha, 4), grip(add(p.ha, [-5, 0]), add(p.ha, [6, 0]), 6)],
      };
    },
  },
  plank: {
    poses: [{ hip: [96, 138], lean: 81, hand: [166, 157], foot: [30, 148], arm: 1, toe: 72 }],
    hold: true,
    works: ['core'],
    draw: () => ({ back: [pad([18, 165], [200, 165], 6)], front: [] }),
  },
  'hack-squat': {
    poses: [
      { hip: [106, 112], sh: [72, 81], hand: [102, 82], foot: [160, 146], toe: -28 },
      { hip: [128, 132], sh: [94, 101], hand: [124, 102], foot: [160, 146], toe: -28 },
    ],
    arrow: [[122, 54], [148, 78]],
    works: ['quads', 'glutes'],
    draw: p => ({
      back: [
        floorBar(16, 196),
        frame([30, 76], [126, 162], 7),
        frame([30, 76], [30, G - 2], 7),
        frame([170, 150], [170, G - 2], 7),
        lever(along(p, 0.4, 13), along(p, 0.4, 25), 7),
        ...backCushion(p, 0, 0.98),
        lever(along(p, 0.98, 14), p.ha, 4),
      ],
      front: [pad([151, 160], [187, 139], 7), pad(along(p, 1.12, 5), along(p, 1.12, -5), 7), grip(add(p.ha, [-4, -4]), add(p.ha, [4, 4]), 6)],
    }),
  },
  'goblet-squat': {
    poses: [
      { hip: [112, 96], lean: 3, hand: [130, 66], foot: [112, 162] },
      { hip: [88, 130], lean: 28, hand: [126, 104], foot: [112, 162] },
    ],
    arrow: [[166, 84], [166, 122]],
    works: ['quads', 'glutes'],
    scale: 0.9,
    draw: nothing,
    extra: p => dumbbell(add(p.ha, [3, 0]), 90, 20),
  },
  'step-up': {
    poses: [
      { hip: [100, 98], lean: 10, hand: [110, 99], foot: [140, 142], foot2: [86, 161], toe2: 8 },
      { hip: [142, 77], lean: 1, hand: [146, 78], foot: [140, 142], foot2: [132, 135], toe2: 24 },
    ],
    arrow: [[66, 100], [90, 66]],
    works: ['quads', 'glutes'],
    scale: 0.82,
    draw: () => ({ back: [box(118, 148, 66, 20, 'art-pad-fill', 3)], front: [] }),
    extra: p => dumbbell(add(p.ha, [0, 3]), 0, 18),
  },
  'db-bench': {
    poses: [
      { hip: [122, 104], lean: -90, hand: [90, 82], foot: [146, 161] },
      { hip: [122, 104], lean: -90, hand: [78, 57], foot: [146, 161] },
    ],
    arrow: [[44, 80], [44, 50]],
    works: ['chest', 'shoulders', 'triceps'],
    draw: () => ({ back: bench(40, 142, 120), front: [] }),
    extra: p => dumbbell(add(p.ha, [0, -2]), 0, 20),
  },
  'cable-press': {
    poses: [
      { hip: [108, 100], lean: 8, hand: [132, 70], foot: [130, 162], foot2: [86, 161], toe2: 8 },
      { hip: [108, 100], lean: 12, hand: [164, 60], foot: [130, 162], foot2: [86, 161], toe2: 8 },
    ],
    arrow: [[150, 36], [182, 36]],
    works: ['chest', 'shoulders', 'triceps'],
    scale: 0.9,
    draw: (p, t) => {
      const s = stack(6, t, 36);
      return {
        back: [floorBar(4, 38), ...s.parts, pulley([34, 64]), cable(s.lid, [19, 40], [34, 40], [34, 64], p.ha)],
        front: [grip(add(p.ha, [0, -7]), add(p.ha, [0, 7]), 6)],
      };
    },
  },
  'incline-pushup': {
    poses: [
      { hip: mid([42, 154], [136, 103], 0.6), sh: [136, 103], hand: [150, 122], foot: [42, 154], toe: 64 },
      { hip: mid([42, 154], [124, 82], 0.6), sh: [124, 82], hand: [150, 122], foot: [42, 154], toe: 58 },
    ],
    arrow: [[92, 84], [92, 56]],
    works: ['chest', 'shoulders', 'triceps'],
    draw: () => ({ back: bench(134, 204, 133), front: [] }),
  },
  'single-arm-pulldown': {
    poses: [
      { hip: [92, 130], lean: -2, hand: [117, 50], hand2: [118, 116], foot: [132, 162] },
      { hip: [92, 130], lean: -8, hand: [108, 94], hand2: [118, 116], foot: [132, 162] },
    ],
    arrow: [[146, 56], [146, 88]],
    works: ['back'],
    draw: (p, t) => pulldownMachine(p, t, false),
  },
  'straight-arm-pulldown': {
    poses: [{ hip: [92, 98], lean: 14, hand: [146, 40], foot: [98, 162] }],
    arrow: [[160, 72], [146, 108]],
    works: ['back'],
    scale: 0.9,
    track: t => ({ hand: orbit([103, 53], 46.5, -18 + 88 * t) }),
    draw: (p, t) => {
      const s = stack(180, t, 24);
      return {
        back: [
          floorBar(174, 210),
          ...s.parts,
          pulley([180, 30]),
          cable(s.lid, [193, 26], [180, 30], p.ha),
          grip(p.ha, add(p.ha, DEPTH, 16), 5),
        ],
        front: [grip(add(p.ha, DEPTH, -10), p.ha, 5)],
      };
    },
  },
  'band-pulldown': {
    poses: [
      { hip: [100, 96], lean: 2, hand: [134, 21], foot: [102, 162] },
      { hip: [100, 96], lean: -3, hand: [118, 76], foot: [102, 162] },
    ],
    arrow: [[152, 56], [152, 90]],
    works: ['back'],
    scale: 0.9,
    draw: p => ({
      back: [
        frame([190, 10], [190, G], 9),
        dot([186, 16], 5, 'art-pulley'),
        spec('line', { x1: 186, y1: 16, x2: p.ha[0], y2: p.ha[1], class: 'art-band', 'stroke-width': 4 }),
      ],
      front: [],
    }),
  },
  'chest-supported-row': {
    poses: [{ hip: [76, 124], lean: 36, hand: [134, 124], foot: [104, 162] }],
    arrow: [[170, 126], [148, 116]],
    works: ['back'],
    track: t => ({ hand: orbit([149.5, 49], 76.6, 101.7 + 22.9 * t) }),
    draw: p => {
      const pivot: Vec2 = [149.5, 49];
      return {
        back: [
          floorBar(44, 200),
          frame([72, 138], [72, G - 2], 7),
          ...cushion([56, 140], [90, 140], 12, [0, -1]),
          frame([186, 49], [186, G - 2], 8),
          frame(pivot, [186, 49], 8),
          frame(along(p, 0.55, -20), [142, G - 2], 6),
          ...cushion(along(p, 0.32, -17), along(p, 0.96, -17), 10, p.rear),
          lever(farOff(pivot), farOff(p.ha), 4),
        ],
        front: [
          lever(pivot, p.ha, 6),
          dot(pivot, 9, 'art-pulley'),
          dot(pivot, 3.2, 'art-pin'),
          grip(add(p.ha, [0, -8]), add(p.ha, [0, 8]), 6),
        ],
      };
    },
  },
  'cable-row': {
    poses: [
      { hip: [66, 132], lean: 12, hand: [118, 108], foot: [128, 136], toe: -82 },
      { hip: [66, 132], lean: -4, hand: [86, 106], foot: [128, 136], toe: -82 },
    ],
    arrow: [[132, 72], [102, 72]],
    works: ['back'],
    draw: (p, t) => {
      const s = stack(178, t);
      return {
        back: [
          floorBar(40, 206),
          ...s.parts,
          frame([66, 148], [66, G - 2], 7),
          ...cushion([44, 147], [92, 147], 12, [0, -1]),
          frame([139, 144], [146, G - 2], 7),
          pulley([164, 110]),
          cable(p.ha, [164, 110], [174, 34], [191, 34], s.lid),
        ],
        front: [pad([137, 118], [139, 150], 7), grip(add(p.ha, [0, -7]), add(p.ha, [0, 7]), 6)],
      };
    },
  },
  'db-row': {
    poses: [
      { hip: [84, 98], lean: 80, hand: [130, 135], hand2: [138, 132], foot: [80, 162], foot2: [54, 131], leg2: -1, toe2: 172 },
      { hip: [84, 98], lean: 80, hand: [112, 105], hand2: [138, 132], foot: [80, 162], foot2: [54, 131], leg2: -1, toe2: 172 },
    ],
    arrow: [[176, 128], [176, 98]],
    works: ['back'],
    draw: () => ({ back: bench(44, 170, 143), front: [] }),
    extra: p => dumbbell(add(p.ha, [0, 3]), 0, 18),
  },
  'lying-curl': {
    poses: [{ hip: [106, 97], lean: 90, hand: [166, 122], foot: [40, 98] }],
    arrow: [[26, 84], [38, 54]],
    works: ['hamstrings'],
    track: t => {
      const deg = 180 + 88 * t;
      return { foot: orbit([72.5, 98], 32.6, deg), toe: deg - 78 };
    },
    draw: p => {
      const roller = add(mid(p.kn, p.an, 0.84), shinBack(p), 11.5);
      const cam: Vec2 = [72, 99];
      return {
        back: [
          floorBar(56, 196),
          frame([92, 114], [92, G - 2], 7),
          frame([166, 114], [166, G - 2], 7),
          frame([72, 99], [92, 124], 6),
          ...cushion([86, 113], [182, 113], 12, [0, -1]),
          lever(cam, roller, 6),
          dot(cam, 9, 'art-pulley'),
          dot(roller, 7, 'art-pad-fill'),
        ],
        front: [grip(add(p.ha, [-6, 0]), add(p.ha, [6, 0]), 6)],
      };
    },
  },
  'romanian-deadlift': {
    poses: [
      { hip: [108, 96], lean: 2, hand: [115, 97], foot: [108, 162] },
      { hip: [84, 103], lean: 72, hand: [122, 135], foot: [108, 162] },
    ],
    arrow: [[54, 80], [54, 112]],
    works: ['hamstrings', 'glutes'],
    scale: 0.9,
    draw: nothing,
    extra: p => dumbbell(add(p.ha, [0, 3]), 0, 18),
  },
  'glute-bridge': {
    poses: [
      { hip: [108, 151], sh: [62, 152], head: [44, 151], hand: [109, 157], foot: [146, 157] },
      { hip: [101, 126], sh: [62, 151], head: [44, 151], hand: [108, 157], foot: [146, 157] },
    ],
    arrow: [[172, 142], [172, 112]],
    works: ['glutes', 'hamstrings'],
    draw: () => ({ back: [pad([24, 165], [190, 165], 6)], front: [] }),
  },
  'smith-squat': {
    poses: [
      { hip: [108, 97], lean: 6, hand: [121, 49], foot: [116, 162] },
      { hip: [88, 130], lean: 32.6, hand: [121, 89], foot: [116, 162] },
    ],
    arrow: [[160, 84], [160, 122]],
    works: ['quads', 'glutes'],
    scale: 0.9,
    draw: p => {
      const bar: Vec2 = [104, p.sh[1] - 5];
      return {
        back: [floorBar(66, 160), frame([104, 20], [104, G - 2], 7), dot(bar, 11, 'art-plate'), dot(bar, 3.2, 'art-pin')],
        front: [],
      };
    },
  },
  'split-squat': {
    poses: [
      { hip: [110, 101], lean: 3, hand: [114, 102], foot: [136, 162], foot2: [76, 151], toe2: 58 },
      { hip: [108, 125], lean: 6, hand: [115, 126], foot: [136, 162], foot2: [76, 151], toe2: 58 },
    ],
    arrow: [[166, 92], [166, 126]],
    works: ['quads', 'glutes'],
    scale: 0.9,
    draw: nothing,
    extra: p => dumbbell(add(p.ha, [0, 3]), 0, 18),
  },
  'smith-bench': {
    poses: [
      { hip: [122, 104], lean: -90, hand: [84, 82], foot: [146, 161] },
      { hip: [122, 104], lean: -90, hand: [84, 58], foot: [146, 161] },
    ],
    arrow: [[44, 80], [44, 50]],
    works: ['chest', 'shoulders', 'triceps'],
    draw: p => ({
      back: [...bench(40, 142, 120), floorBar(28, 182), frame([84, 36], [84, G - 2], 7), dot(p.ha, 12, 'art-plate')],
      front: [],
    }),
    extra: p => [dot(p.ha, 3.2, 'art-pin')],
  },
  'db-floor-press': {
    poses: [
      { hip: [122, 151], lean: -90, hand: [88, 128], foot: [160, 157] },
      { hip: [122, 151], lean: -90, hand: [78, 104], foot: [160, 157] },
    ],
    arrow: [[44, 126], [44, 98]],
    works: ['chest', 'shoulders', 'triceps'],
    draw: () => ({ back: [pad([24, 165], [190, 165], 6)], front: [] }),
    extra: p => dumbbell(add(p.ha, [0, -2]), 0, 20),
  },
  'assisted-pullup': {
    poses: [
      { hip: [104, 116], lean: 2, hand: [118, 26], foot: [74, 151], toe: 172 },
      { hip: [104, 86], lean: 2, hand: [118, 26], foot: [74, 121], toe: 172 },
    ],
    arrow: [[54, 92], [54, 60]],
    works: ['back'],
    scale: 0.88,
    draw: (p, t) => {
      const s = stack(172, 1 - t, 26);
      const y = p.kn[1] + 10;
      return {
        back: [
          floorBar(66, 200),
          ...s.parts,
          frame([146, 26], [146, G - 2], 7),
          frame([146, 26], [175, 26], 7),
          frame([118, 26], [146, 26], 6),
          grip(p.ha, add(p.ha, DEPTH, 16), 5),
          lever([146, y], [112, y], 6),
          ...cushion([70, y], [114, y], 9, [0, -1]),
        ],
        front: [grip(add(p.ha, DEPTH, -10), p.ha, 5)],
      };
    },
  },
  'kneeling-pulldown': {
    poses: [
      { hip: [96, 122], lean: 4, hand: [130, 43], hand2: [124, 114], foot: [53, 155], foot2: [130, 157], toe: 170, toe2: 0 },
      { hip: [96, 122], lean: -4, hand: [112, 94], hand2: [124, 114], foot: [53, 155], foot2: [130, 157], toe: 170, toe2: 0 },
    ],
    arrow: [[152, 62], [142, 94]],
    works: ['back'],
    draw: (p, t) => {
      const s = stack(178, t, 24);
      return {
        back: [floorBar(172, 208), ...s.parts, pulley([178, 30]), cable(s.lid, [191, 26], [178, 30], p.ha), pad([34, 165], [156, 165], 6)],
        front: [grip(add(p.ha, [-6, -2]), add(p.ha, [6, -2]), 6)],
      };
    },
  },
  'incline-db-row': {
    poses: [
      { hip: [72, 118], lean: 48, hand: [112, 133], foot: [50, 158], toe: 22 },
      { hip: [72, 118], lean: 48, hand: [90, 108], foot: [50, 158], toe: 22 },
    ],
    arrow: [[148, 132], [130, 106]],
    works: ['back'],
    draw: p => ({
      back: [
        floorBar(68, 142),
        frame(along(p, 0.2, -20), [88, G - 2], 7),
        frame(along(p, 0.8, -20), [126, G - 2], 7),
        ...cushion(along(p, -0.1, -17), along(p, 1, -17), 11, p.rear),
      ],
      front: [],
    }),
    extra: p => dumbbell(add(p.ha, [0, 3]), 0, 18),
  },
  'inverted-row': {
    poses: [
      { hip: mid([204, 156], [101, 118], 0.6), sh: [101, 118], hand: [102, 72], foot: [204, 156], arm: -1, toe: -98 },
      { hip: mid([204, 156], [113, 95], 0.6), sh: [113, 95], hand: [102, 72], foot: [204, 156], arm: -1, toe: -88 },
    ],
    arrow: [[152, 104], [138, 78]],
    works: ['back'],
    draw: p => ({
      back: [floorBar(74, 122), frame([98, 64], [98, G - 2], 7), grip(p.ha, add(p.ha, DEPTH, 14), 5)],
      front: [grip(add(p.ha, DEPTH, -10), p.ha, 5)],
    }),
  },
  'standing-curl': {
    poses: [{ hip: [106, 96], lean: 6, hand: [146, 82], foot: [106, 162], foot2: [106, 162], toe2: 0 }],
    arrow: [[88, 152], [68, 122]],
    works: ['hamstrings'],
    scale: 0.9,
    track: t => {
      const deg = 92 + 92 * t;
      return { foot: orbit([108, 129.5], 32.6, deg), toe: deg - 88 };
    },
    draw: (p, t) => {
      const s = stack(178, t);
      const cam: Vec2 = [108, 129.5];
      const roller = add(mid(p.kn, p.an, 0.84), shinBack(p), 10.5);
      return {
        back: [
          floorBar(92, 206),
          ...s.parts,
          cable(s.lid, [191, 34], [166, 34], [166, 156], cam),
          pulley([166, 156]),
          frame([150, 44], [150, G - 2], 7),
          frame([126, 118], [150, 118], 6),
          pad([125, 106], [125, 124], 9),
          lever(cam, roller, 6),
          dot(cam, 9, 'art-pulley'),
          dot(roller, 6.5, 'art-pad-fill'),
        ],
        front: [],
      };
    },
  },
  'ball-curl': {
    poses: [
      { hip: [98, 131], sh: [56, 151], head: [38, 151], hand: [102, 157], foot: [158, 121], toe: -78 },
      { hip: [97, 129], sh: [56, 151], head: [38, 151], hand: [102, 157], foot: [128, 121], toe: -34 },
    ],
    arrow: [[212, 104], [186, 104]],
    works: ['hamstrings', 'glutes'],
    draw: p => ({ back: [pad([20, 165], [116, 165], 6), dot([p.an[0] + 2, 147], 20, 'art-pad-fill')], front: [] }),
  },
  'incline-plank': {
    poses: [
      { hip: add(mid([54, 154], [142, 90], 0.59), [4, 6]), sh: [142, 91], hand: [167, 114], foot: [54, 154], toe: 62 },
      { hip: mid([54, 154], [142, 90], 0.59), sh: [142, 90], hand: [167, 114], foot: [54, 154], toe: 62 },
    ],
    arrow: [[74, 112], [74, 88]],
    works: ['core'],
    draw: () => ({ back: bench(132, 204, 124), front: [] }),
  },
  'side-plank': {
    works: ['sides'],
    arrow: [[182, 118], [182, 94]],
    front: t => {
      const lean = -(60 + 14 * t);
      const up = frontUp({ lean });
      const hip = add([100, 119], up, -44);
      return {
        hip,
        lean,
        feet: [[205, 157], [206, 149]],
        arms: [[[93, 156], [72, 158]], [add(hip, [-20, -28]), add(hip, [-3, -9])]],
      };
    },
    back: () => [pad([40, 165], [222, 165], 6)],
  },
  'dead-bug': {
    poses: [
      { hip: [120, 151], sh: [74, 152], head: [56, 151], hand: [76, 106], hand2: [76, 106], foot: [154, 118], foot2: [154, 118], toe: -58, toe2: -58 },
      { hip: [120, 151], sh: [74, 152], head: [56, 151], hand: [76, 106], hand2: [76, 106], foot: [154, 118], foot2: [184, 146], toe: -58, toe2: -70 },
    ],
    arrow: [[182, 104], [204, 128]],
    works: ['core'],
    track: t => ({ hand: orbit([74, 152], 46.5, -88 - 84 * t) }),
    draw: () => ({ back: [pad([18, 165], [212, 165], 6)], front: [] }),
  },
  'bird-dog': {
    poses: [
      { hip: [86, 122], sh: [131, 112], hand: [133, 157], hand2: [133, 157], foot: [54, 155], foot2: [54, 155], toe: 170, toe2: 170 },
      { hip: [86, 122], sh: [131, 112], hand: [133, 157], hand2: [133, 157], foot: [54, 155], foot2: [22, 114], toe: 170, toe2: 112 },
    ],
    arrow: [[186, 128], [186, 100]],
    works: ['core'],
    track: t => ({ hand: orbit([131, 112], 46, 88 - 98 * t) }),
    draw: () => ({ back: [pad([20, 165], [200, 165], 6)], front: [] }),
  },
  'pallof-press': {
    poses: [
      { hip: [104, 96], lean: 2, hand: [124, 68], foot: [106, 162] },
      { hip: [104, 96], lean: 2, hand: [152, 61], foot: [106, 162] },
    ],
    arrow: [[134, 40], [166, 40]],
    works: ['core'],
    scale: 0.9,
    draw: (p, t) => {
      const s = stack(64, t, 20);
      return {
        back: [floorBar(60, 96), ...s.parts, pulley([90, 66]), cable(s.lid, [77, 24], [90, 24], [90, 66], p.ha)],
        front: [grip(add(p.ha, [0, -6]), add(p.ha, [0, 6]), 6)],
      };
    },
  },
  'shoulder-press': {
    poses: [
      { hip: [122, 130], lean: -6, hand: [132, 77], foot: [156, 162] },
      { hip: [122, 130], lean: -6, hand: [129, 38], foot: [156, 162] },
    ],
    arrow: [[158, 82], [158, 48]],
    works: ['shoulders', 'triceps'],
    track: t => ({ hand: orbit([76, 62], 58, 15 - 39 * t) }),
    draw: (p, t) => {
      const s = stack(38, t);
      const pivot: Vec2 = [76, 62];
      const crank = add(pivot, [p.ha[0] - pivot[0], p.ha[1] - pivot[1]], -0.15);
      return {
        back: [
          floorBar(40, 176),
          ...s.parts,
          frame([64, 34], [76, 34], 7),
          frame([76, 34], [76, G - 2], 7),
          frame([76, 112], [104, 112], 6),
          frame([122, 146], [122, G - 2], 7),
          ...cushion([104, 146], [142, 146], 12, [0, -1]),
          cable(crank, [67, 34], [51, 34], s.lid),
          pulley([67, 34]),
          lever(farOff(pivot), farOff(p.ha), 4),
          lever(pivot, p.ha, 6),
          dot(pivot, 9, 'art-pulley'),
          dot(pivot, 3.2, 'art-pin'),
          ...backCushion(p),
        ],
        front: [grip(add(p.ha, [-7, 0]), add(p.ha, [8, 0]), 6)],
      };
    },
  },
  'seated-db-press': {
    poses: [
      { hip: [94, 130], lean: -6, hand: [106, 78], foot: [128, 162] },
      { hip: [94, 130], lean: -6, hand: [98, 38], foot: [128, 162] },
    ],
    arrow: [[132, 82], [132, 48]],
    works: ['shoulders', 'triceps'],
    draw: p => ({
      back: [
        floorBar(66, 134),
        frame([94, 146], [94, G - 2], 7),
        frame([74, 146], along(p, 0.3, 16), 6),
        ...cushion([76, 146], [114, 146], 12, [0, -1]),
        ...backCushion(p),
      ],
      front: [],
    }),
    extra: p => dumbbell(add(p.ha, [0, -3]), 0, 20),
  },
  'landmine-press': {
    poses: [
      { hip: [112, 99], lean: 8, hand: [134, 64], hand2: [118, 94], foot: [130, 162], foot2: [92, 161], toe2: 8 },
      { hip: [112, 99], lean: 12, hand: [166, 42], hand2: [118, 94], foot: [130, 162], foot2: [92, 161], toe2: 8 },
    ],
    arrow: [[140, 36], [164, 20]],
    works: ['shoulders', 'triceps'],
    scale: 0.9,
    track: t => ({ hand: orbit([224, 162], 133, -132.5 + 16.6 * t) }),
    draw: p => {
      const base: Vec2 = [224, 162];
      const tip = add(p.ha, [p.ha[0] - base[0], p.ha[1] - base[1]], 0.07);
      return { back: [dot(base, 6, 'art-pulley'), lever(base, tip, 5), dot(mid(p.ha, base, 0.12), 12, 'art-plate')], front: [] };
    },
  },
  'cable-shoulder-press': {
    poses: [
      { hip: [112, 99], lean: 5, hand: [132, 50], hand2: [118, 94], foot: [130, 162], foot2: [92, 161], toe2: 8 },
      { hip: [112, 99], lean: 5, hand: [125, 7], hand2: [118, 94], foot: [130, 162], foot2: [92, 161], toe2: 8 },
    ],
    arrow: [[152, 58], [152, 22]],
    works: ['shoulders', 'triceps'],
    scale: 0.84,
    draw: (p, t) => {
      const s = stack(8, t, 36);
      return {
        back: [floorBar(6, 40), ...s.parts, pulley([34, 152]), cable(s.lid, [21, 40], [34, 40], [34, 152], p.ha)],
        front: [grip(add(p.ha, [-6, 0]), add(p.ha, [6, 0]), 6)],
      };
    },
  },
  'back-extension': {
    poses: [{ hip: [106, 104], lean: 112, hand: [140, 130], foot: [60, 150], toe: 45 }],
    arrow: [[182, 122], [170, 78]],
    works: ['lower-back', 'glutes'],
    track: t => {
      const lean = 112 - 66 * t;
      const up: Vec2 = [Math.sin(rad(lean)), -Math.cos(rad(lean))];
      return { lean, hand: add(add([106, 104], up, 36), [up[1], -up[0]], -15) };
    },
    draw: p => ({
      back: [
        floorBar(44, 150),
        frame([62, 160], [122, 120], 7),
        frame([118, 122], [118, G - 2], 7),
        pad([48, 147], [66, 165], 6),
        lever(add(mid(p.kn, p.an, 0.82), shinBack(p), 10), [70, 156], 4),
        dot(add(mid(p.kn, p.an, 0.82), shinBack(p), 10), 6, 'art-pad-fill'),
        ...cushion([106, 124], [122, 110], 12, [-0.7, -0.7]),
      ],
      front: [],
    }),
  },
  'cable-pull-through': {
    poses: [
      { hip: [84, 103], lean: 70, hand: [98, 123], foot: [108, 162] },
      { hip: [108, 96], lean: 0, hand: [115, 96], foot: [108, 162] },
    ],
    arrow: [[128, 118], [156, 110]],
    works: ['glutes', 'hamstrings'],
    scale: 0.9,
    draw: (p, t) => {
      const s = stack(8, t, 36);
      return {
        back: [floorBar(6, 40), ...s.parts, pulley([34, 150]), cable(s.lid, [21, 40], [34, 40], [34, 150], p.ha)],
        front: [grip(add(p.ha, [-5, 0]), add(p.ha, [5, 0]), 6)],
      };
    },
  },
  'hip-thrust-machine': {
    poses: [
      { hip: [104, 143], sh: [70, 112], head: [55, 102], hand: [104, 124], foot: [150, 162] },
      { hip: [116, 114], sh: [70, 112], head: [53, 107], hand: [110, 98], foot: [150, 162] },
    ],
    arrow: [[186, 146], [186, 114]],
    works: ['glutes', 'hamstrings'],
    draw: p => {
      const lap = add(p.hip, p.rear, -15);
      return {
        back: [floorBar(48, 178), frame([64, 126], [64, G - 2], 7), ...cushion([50, 126], [78, 126], 12, [0, -1]), lever([170, 158], lap, 6), dot([170, 158], 6, 'art-pulley')],
        front: [pad(add(lap, p.up, -8), add(lap, p.up, 8), 9)],
      };
    },
  },
  'kb-deadlift': {
    poses: [
      { hip: [108, 96], lean: 2, hand: [115, 97], foot: [110, 162] },
      { hip: [84, 113], lean: 58, hand: [121, 136], foot: [110, 162] },
    ],
    arrow: [[54, 84], [54, 114]],
    works: ['glutes', 'lower-back'],
    scale: 0.9,
    draw: nothing,
    extra: p => dumbbell(add(p.ha, [0, 4]), 0, 18),
  },
  'calf-raise': {
    poses: [
      { hip: [84, 130], lean: -4, hand: [114, 112], foot: [120, 153], toe: -10 },
      { hip: [84, 130], lean: -4, hand: [114, 106], foot: [120, 143], toe: 38 },
    ],
    arrow: [[182, 148], [182, 124]],
    works: ['calves'],
    draw: p => {
      const thigh = add(mid(p.hip, p.kn, 0.86), [1, -12]);
      return {
        back: [
          floorBar(56, 170),
          frame([84, 146], [84, G - 2], 7),
          ...cushion([64, 146], [102, 146], 12, [0, -1]),
          box(124, 156, 20, 10, 'art-pad-fill', 2),
          frame([160, 104], [160, G - 2], 7),
        ],
        front: [
          lever([160, 104], thigh, 6),
          dot([146, 104 + (thigh[1] - 104) * 0.35], 11, 'art-plate'),
          dot([160, 104], 5, 'art-pulley'),
          pad(add(thigh, [-8, 0]), add(thigh, [8, 0]), 9),
          grip(p.ha, add(p.ha, [0, 8]), 5),
        ],
      };
    },
  },
  'leg-press-calf': {
    poses: [
      { hip: [104, 117], lean: -24, hand: [108, 117], foot: [164, 104], toe: -98 },
      { hip: [97, 118.5], lean: -24, hand: [101, 118.5], foot: [158, 103], toe: -60 },
    ],
    arrow: [[118, 34], [96, 37]],
    works: ['calves'],
    draw: (p, t) => legPressMachine(p, t * 0.4),
  },
  'standing-calf-raise': {
    poses: [
      { hip: [110, 88], lean: 2, hand: [116, 88], hand2: [142, 66], foot: [110, 154], toe: -10 },
      { hip: [110, 77], lean: 2, hand: [116, 77], hand2: [142, 66], foot: [110, 145], toe: 38 },
    ],
    arrow: [[82, 146], [82, 120]],
    works: ['calves'],
    scale: 0.82,
    draw: () => ({ back: [post(146), box(110, 158, 32, 10, 'art-pad-fill', 2)], front: [] }),
    extra: p => dumbbell(add(p.ha, [0, 3]), 0, 18),
  },
  'push-up': {
    poses: [
      { hip: mid([34, 149], [142, 140], 0.59), sh: [142, 140], hand: [147, 157], foot: [34, 149], toe: 74 },
      { hip: mid([34, 149], [138, 111], 0.59), sh: [138, 111], hand: [147, 157], foot: [34, 149], toe: 70 },
    ],
    arrow: [[96, 102], [96, 74]],
    works: ['chest', 'shoulders', 'triceps'],
    draw: () => ({ back: [pad([18, 165], [204, 165], 6)], front: [] }),
  },
  'bodyweight-squat': SQUAT,
  'reverse-lunge': {
    poses: [
      { hip: [130, 96], lean: 2, hand: [134, 90], foot: [132, 162], foot2: [128, 162], toe2: 0 },
      { hip: [104, 125], lean: 5, hand: [108, 119], foot: [132, 162], foot2: [72, 151], toe2: 58 },
    ],
    arrow: [[166, 92], [166, 126]],
    works: ['quads', 'glutes'],
    scale: 0.9,
    draw: nothing,
  },
  'floor-lat-pulldown': {
    poses: [
      { hip: [102, 151], sh: [147, 143], head: [164, 135], elbow: [170, 142], hand: [194, 147], foot: [36, 154], toe: 164 },
      { hip: [102, 151], sh: [146, 140], head: [163, 131], elbow: [126, 144], hand: [148, 151], foot: [36, 154], toe: 164 },
    ],
    arrow: [[192, 116], [156, 116]],
    works: ['back'],
    draw: () => ({ back: [pad([18, 165], [214, 165], 6)], front: [] }),
  },
  'slider-leg-curl': {
    poses: [
      { hip: [102, 133], sh: [60, 152], head: [42, 151], hand: [106, 157], foot: [163, 159], toe: -76 },
      { hip: [98, 126], sh: [60, 152], head: [42, 151], hand: [106, 157], foot: [130, 161], toe: -10 },
    ],
    arrow: [[186, 134], [156, 134]],
    works: ['hamstrings', 'glutes'],
    draw: p => ({
      back: [pad([20, 165], [112, 165], 6), ln([p.an[0] - 8, 167], [p.an[0] + 14, 167], 'art-grip', 4)],
      front: [],
    }),
  },
  'hamstring-walkout': {
    poses: [
      { hip: [98, 126], sh: [60, 152], head: [42, 151], hand: [106, 157], foot: [138, 156], foot2: [130, 156], toe: -20, toe2: -14 },
      { hip: [102, 133], sh: [60, 152], head: [42, 151], hand: [106, 157], foot: [162, 154], foot2: [150, 155], toe: -72, toe2: -60 },
    ],
    arrow: [[158, 128], [186, 128]],
    works: ['hamstrings', 'glutes'],
    draw: () => ({ back: [pad([18, 165], [204, 165], 6)], front: [] }),
  },
  'prone-floor-row': {
    poses: [
      { hip: [102, 151], sh: [147, 143], head: [164, 135], elbow: [165, 152], hand: [187, 157], foot: [36, 154], toe: 164 },
      { hip: [102, 151], sh: [145, 137], head: [161, 126], elbow: [122, 130], hand: [134, 150], foot: [36, 154], toe: 164 },
    ],
    arrow: [[190, 106], [156, 106]],
    works: ['back'],
    draw: () => ({ back: [pad([18, 165], [208, 165], 6)], front: [] }),
  },
  'towel-door-row': {
    poses: [
      { hip: [102, 106], lean: -28, hand: [122, 84], foot: [134, 162], toe: -8 },
      { hip: [124, 98], lean: -6, hand: [140, 76], foot: [134, 162], toe: 0 },
    ],
    arrow: [[88, 36], [116, 28]],
    works: ['back'],
    scale: 0.9,
    draw: p => ({
      back: [
        frame([190, 10], [190, G - 2], 9),
        dot([184, 92], 5, 'art-pulley'),
        spec('line', { x1: 184, y1: 92, x2: p.ha[0], y2: p.ha[1], class: 'art-band', 'stroke-width': 4.5 }),
      ],
      front: [],
    }),
  },
  'pike-pushup': {
    poses: [
      { hip: [91, 91], sh: [122, 125], hand: [160, 157], foot: [64, 150], toe: 40 },
      { hip: [104, 98], sh: [137, 130], hand: [160, 157], foot: [64, 150], toe: 44 },
    ],
    arrow: [[150, 92], [168, 112]],
    works: ['shoulders', 'triceps'],
    draw: () => ({ back: [pad([20, 165], [204, 165], 6)], front: [] }),
  },
  'floor-back-extension': {
    poses: [
      { hip: [102, 151], sh: [148, 149], head: [166, 146], elbow: [152, 158], hand: [167, 152], foot: [36, 154], toe: 164 },
      { hip: [102, 151], sh: [143, 131], head: [158, 119], elbow: [150, 146], hand: [161, 127], foot: [36, 154], toe: 164 },
    ],
    arrow: [[192, 146], [192, 118]],
    works: ['lower-back', 'glutes'],
    draw: () => ({ back: [pad([18, 165], [208, 165], 6)], front: [] }),
  },
  'bodyweight-calf-raise': {
    poses: [
      { hip: [110, 88], lean: 2, hand: [142, 66], foot: [110, 154], toe: -10 },
      { hip: [110, 77], lean: 2, hand: [142, 66], foot: [110, 145], toe: 38 },
    ],
    arrow: [[82, 146], [82, 120]],
    works: ['calves'],
    scale: 0.82,
    draw: () => ({ back: [post(146), box(110, 158, 32, 10, 'art-pad-fill', 2)], front: [] }),
  },

  /* ---------- Warm-up and stretch steps ---------- */

  'gp-cardio': TREADMILL,
  'gp-legs': LEG_SWINGS,
  'gp-hips': HIP_CIRCLES,
  'gp-arms': ARM_CIRCLES,
  'gp-squat': SQUAT,
  'gs-walk': WALK,
  'gs-quad': QUAD_STRETCH,
  'gs-ham': SEATED_HAMSTRING,
  'gs-chest': DOORWAY_CHEST,
  'gs-lat': SIDE_REACH,
  'gs-glute': FIGURE_FOUR,
  'up-cardio': TREADMILL,
  'up-arms': ARM_CIRCLES,
  'up-rolls': SHOULDER_ROLLS,
  'up-pull': PULL_APART,
  'us-walk': WALK,
  'us-chest': DOORWAY_CHEST,
  'us-lat': SIDE_REACH,
  'us-shoulder': CROSS_BODY,
  'us-calf': CALF_STRETCH,
  'lp-cardio': TREADMILL,
  'lp-ankle': ANKLE_CIRCLES,
  'lp-legs': LEG_SWINGS,
  'lp-hips': HIP_CIRCLES,
  'lp-squat': SQUAT,
  'ls-walk': WALK,
  'ls-calf': CALF_STRETCH,
  'ls-quad': QUAD_STRETCH,
  'ls-ham': SEATED_HAMSTRING,
  'ls-hip': HIP_FLEXOR,
  'ls-glute': FIGURE_FOUR,
  'cp-ankle': ANKLE_CIRCLES,
  'cp-legs': LEG_SWINGS,
  'cp-easy': WALK,
  'cs-slow': WALK,
  'cs-calf': CALF_STRETCH,
  'cs-quad': QUAD_STRETCH,
  'cs-ham': STANDING_HAMSTRING,
  'cs-hip': HIP_FLEXOR,

  /* ---------- Custom exercise placeholders ---------- */

  'custom-weight': {
    poses: [{ hip: [112, 96], hand: [136, 72], hand2: [118, 96], foot: [112, 162] }],
    hold: true,
    works: [],
    scale: 0.9,
    draw: nothing,
    extra: p => dumbbell(add(p.ha, [2, 0]), 0, 20),
  },
  'custom-reps': {
    poses: [{ hip: [108, 98], lean: 4, hand: [140, 78], foot: [120, 162], foot2: [94, 162], toe2: 0 }],
    hold: true,
    works: [],
    scale: 0.9,
    draw: nothing,
  },
  'custom-time': {
    poses: [{ hip: [96, 138], lean: 81, hand: [166, 157], foot: [30, 148], toe: 72 }],
    hold: true,
    works: [],
    draw: () => ({ back: [pad([18, 165], [200, 165], 6)], front: [] }),
  },
};

const BEND_DEFAULTS = { arm: 1, leg: -1 };

function mixPose(a: PoseInput, b: PoseInput, t: number): PoseInput {
  const out: PoseInput = { ...b };
  for (const k of ['hip', 'sh', 'head', 'hand', 'elbow', 'foot', 'hand2', 'foot2'] as const) {
    const av = a[k];
    const bv = b[k];
    if (av && bv) out[k] = [av[0] + (bv[0] - av[0]) * t, av[1] + (bv[1] - av[1]) * t];
  }
  for (const k of ['lean', 'toe', 'toe2'] as const) {
    out[k] = (a[k] ?? 0) + ((b[k] ?? 0) - (a[k] ?? 0)) * t;
  }
  for (const k of ['arm', 'leg'] as const) {
    out[k] = (a[k] ?? BEND_DEFAULTS[k]) + ((b[k] ?? BEND_DEFAULTS[k]) - (a[k] ?? BEND_DEFAULTS[k])) * t;
  }
  for (const k of ['arm2', 'leg2'] as const) {
    const av = a[k];
    const bv = b[k];
    if (av != null && bv != null) out[k] = av + (bv - av) * t;
  }
  return out;
}

function frontSpecs(scene: FrontScene, t: number, effort: number): SvgSpec[] {
  const p = scene.front(t);
  return [...(scene.back?.() ?? []), ...frontFigure(p, scene.works, effort, scene.held?.(p, t) ?? [])];
}

function sideSpecs(scene: SceneDef, t: number, effort: number): SvgSpec[] {
  const [first, last = first] = scene.poses;
  const p = solve({ ...mixPose(first, last, t), ...scene.track?.(t) });
  const { back, front } = scene.draw(p, t);
  return [
    ...back,
    ...detailedFigure(p),
    ...muscleGlow(p, scene.works, effort, 'torso'),
    ...front,
    ...detailedArm(p.sh, p.el, p.ha),
    ...muscleGlow(p, scene.works, effort, 'arm'),
    ...(scene.extra ? scene.extra(p) : []),
  ];
}

export function panelSpecs(
  id: string,
  t: number,
  { kind, label, showArrow }: { kind?: string; label?: string; showArrow?: boolean } = {},
): SvgSpec[] {
  const scene = sceneFor(id, kind);
  if (!scene) return [];
  const effort = scene.hold || scene.cycle ? 1 : t;
  const items = 'front' in scene ? frontSpecs(scene, t, effort) : sideSpecs(scene, t, effort);
  if (showArrow && scene.arrow) {
    const [a, b] = scene.arrow;
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const wing = (d: number) => add(b, [Math.cos(angle + d), Math.sin(angle + d)], -9);
    items.push(
      spec('polyline', { points: `${wing(0.55).join(',')} ${b.join(',')} ${wing(-0.55).join(',')}`, class: 'art-arrow' }),
      spec('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'art-arrow' }),
    );
  }
  const k = scene.scale;
  const size: SvgAttrs = k ? { transform: `translate(${r2(120 * (1 - k))} ${r2(G * (1 - k))}) scale(${k})` } : {};
  return [
    box(0, 0, 240, 180, 'art-bg', 12),
    ln([8, G], [232, G], 'art-floor', 1.5),
    ...items.map(item => ({ ...item, attrs: { ...item.attrs, ...size } })),
    ...(label ? [spec('text', { x: 12, y: 20, class: 'art-label' }, label)] : []),
  ];
}

const sceneFor = (id: string, kind?: string): SceneDef | FrontScene | null =>
  SCENES[id] || (/^custom-/.test(id) ? SCENES[`custom-${kind || 'reps'}`] || SCENES['custom-reps'] : null);

export const hasArt = (id: string, kind?: string): boolean => Boolean(sceneFor(id, kind));

export const isHoldScene = (id: string, kind?: string): boolean => Boolean(sceneFor(id, kind)?.hold);

export function thumbSpecs(id: string, { kind, at = 1 }: { kind?: string; at?: number } = {}): SvgSpec[] {
  const scene = sceneFor(id, kind);
  if (!scene) return [];
  return panelSpecs(id, scene.hold ? 0 : at, { kind });
}

/* ---------- Muscle diagram ---------- */

const MUSCLE_PARTS: Record<string, SvgSpec[]> = {
  'Legs and glutes': [
    spec('rect', { x: 10.5, y: 20, width: 11, height: 4.5, rx: 2, class: 'muscle-hit' }),
    spec('line', { x1: 12.2, y1: 24.5, x2: 11.2, y2: 31.5, class: 'muscle-hit-limb', 'stroke-width': 4.2 }),
    spec('line', { x1: 19.8, y1: 24.5, x2: 20.8, y2: 31.5, class: 'muscle-hit-limb', 'stroke-width': 4.2 }),
  ],
  'Chest, shoulders, triceps': [
    spec('rect', { x: 10.5, y: 10.5, width: 11, height: 5.5, rx: 2, class: 'muscle-hit' }),
    spec('circle', { cx: 8.8, cy: 12, r: 2.4, class: 'muscle-hit' }),
    spec('circle', { cx: 23.2, cy: 12, r: 2.4, class: 'muscle-hit' }),
    spec('line', { x1: 7.8, y1: 13.5, x2: 6.5, y2: 18.5, class: 'muscle-hit-limb', 'stroke-width': 3.2 }),
    spec('line', { x1: 24.2, y1: 13.5, x2: 25.5, y2: 18.5, class: 'muscle-hit-limb', 'stroke-width': 3.2 }),
  ],
  Back: [spec('polygon', { points: '9.5,10.5 22.5,10.5 20,19.5 12,19.5', class: 'muscle-hit' })],
  Hamstrings: [
    spec('line', { x1: 12.2, y1: 25, x2: 11.3, y2: 31.8, class: 'muscle-hit-limb', 'stroke-width': 4 }),
    spec('line', { x1: 19.8, y1: 25, x2: 20.7, y2: 31.8, class: 'muscle-hit-limb', 'stroke-width': 4 }),
  ],
  Core: [spec('rect', { x: 12, y: 15, width: 8, height: 6.5, rx: 1.8, class: 'muscle-hit' })],
  'Shoulders and triceps': [
    spec('circle', { cx: 8.8, cy: 12, r: 2.8, class: 'muscle-hit' }),
    spec('circle', { cx: 23.2, cy: 12, r: 2.8, class: 'muscle-hit' }),
    spec('line', { x1: 7.8, y1: 13.5, x2: 6.5, y2: 18.5, class: 'muscle-hit-limb', 'stroke-width': 3.5 }),
    spec('line', { x1: 24.2, y1: 13.5, x2: 25.5, y2: 18.5, class: 'muscle-hit-limb', 'stroke-width': 3.5 }),
  ],
  'Glutes and lower back': [
    spec('rect', { x: 11.5, y: 16.5, width: 9, height: 4, rx: 1.5, class: 'muscle-hit' }),
    spec('rect', { x: 10.5, y: 20, width: 11, height: 4.5, rx: 2, class: 'muscle-hit' }),
  ],
  Calves: [
    spec('line', { x1: 11.5, y1: 30, x2: 10.9, y2: 35.5, class: 'muscle-hit-limb', 'stroke-width': 4 }),
    spec('line', { x1: 20.5, y1: 30, x2: 21.1, y2: 35.5, class: 'muscle-hit-limb', 'stroke-width': 4 }),
  ],
  'Your exercise': [spec('rect', { x: 11.5, y: 11.5, width: 9, height: 9, rx: 2, class: 'muscle-hit' })],
};

const MUSCLE_BASE: SvgSpec[] = [
  spec('circle', { cx: 16, cy: 5, r: 3.2, class: 'muscle-base-fill' }),
  spec('rect', { x: 10.5, y: 10, width: 11, height: 12.5, rx: 2.5, class: 'muscle-base-fill' }),
  spec('line', { x1: 8.5, y1: 11.8, x2: 5.8, y2: 21.5, class: 'muscle-base', 'stroke-width': 2.8 }),
  spec('line', { x1: 23.5, y1: 11.8, x2: 26.2, y2: 21.5, class: 'muscle-base', 'stroke-width': 2.8 }),
  spec('line', { x1: 12.5, y1: 22.5, x2: 10.8, y2: 37, class: 'muscle-base', 'stroke-width': 3.4 }),
  spec('line', { x1: 19.5, y1: 22.5, x2: 21.2, y2: 37, class: 'muscle-base', 'stroke-width': 3.4 }),
];

export function muscleMapSpecs(focus: string): SvgSpec[] {
  return [...MUSCLE_BASE, ...(MUSCLE_PARTS[focus] || MUSCLE_PARTS['Your exercise'])];
}

/* ---------- Animation ---------- */

const CUES: Record<string, [string, string]> = {
  'leg-press': ['Push out', 'Lower with control'],
  'chest-press': ['Press forward', 'Return with control'],
  'lat-pulldown': ['Pull down', 'Return with control'],
  'seated-row': ['Pull back', 'Return with control'],
  'leg-curl': ['Curl down', 'Return with control'],
  'leg-extension': ['Extend legs', 'Lower with control'],
  'hack-squat': ['Lower with control', 'Drive up'],
  'goblet-squat': ['Squat down with control', 'Stand up'],
  'step-up': ['Step up', 'Step down with control'],
  'db-bench': ['Press up', 'Lower with control'],
  'cable-press': ['Press forward', 'Return with control'],
  'incline-pushup': ['Push up', 'Lower with control'],
  'single-arm-pulldown': ['Pull down', 'Return with control'],
  'straight-arm-pulldown': ['Pull to your thighs', 'Return with control'],
  'band-pulldown': ['Pull down', 'Return with control'],
  'chest-supported-row': ['Pull back', 'Return with control'],
  'cable-row': ['Pull back', 'Return with control'],
  'db-row': ['Pull up', 'Lower with control'],
  'lying-curl': ['Curl up', 'Lower with control'],
  'romanian-deadlift': ['Hinge at the hips with control', 'Stand tall'],
  'glute-bridge': ['Lift your hips', 'Lower with control'],
  'smith-squat': ['Squat down with control', 'Stand up'],
  'split-squat': ['Lower with control', 'Drive up'],
  'smith-bench': ['Press up', 'Lower with control'],
  'db-floor-press': ['Press up', 'Lower to floor'],
  'assisted-pullup': ['Pull up', 'Lower with control'],
  'kneeling-pulldown': ['Pull down', 'Return with control'],
  'incline-db-row': ['Pull back', 'Lower with control'],
  'inverted-row': ['Pull chest to bar', 'Lower with control'],
  'standing-curl': ['Curl heel up', 'Lower with control'],
  'ball-curl': ['Roll ball in', 'Extend with control'],
  'incline-plank': ['Brace your core', 'Hold steady'],
  'side-plank': ['Lift hips in line', 'Keep core braced'],
  'dead-bug': ['Extend opposite limbs', 'Return slowly'],
  'bird-dog': ['Reach arm and leg', 'Return with control'],
  'pallof-press': ['Press straight out', 'Return with control'],
  'shoulder-press': ['Press overhead', 'Lower with control'],
  'seated-db-press': ['Press overhead', 'Lower with control'],
  'landmine-press': ['Press up and forward', 'Lower with control'],
  'cable-shoulder-press': ['Press overhead', 'Lower with control'],
  'back-extension': ['Extend to straight line', 'Hinge down slowly'],
  'cable-pull-through': ['Drive hips forward', 'Hinge back with control'],
  'hip-thrust-machine': ['Drive hips up', 'Lower with control'],
  'kb-deadlift': ['Hinge down with control', 'Stand tall'],
  'calf-raise': ['Press onto toes', 'Lower slowly'],
  'leg-press-calf': ['Press through toes', 'Lower slowly'],
  'standing-calf-raise': ['Raise onto toes', 'Lower slowly'],
  'push-up': ['Push up', 'Lower with control'],
  'bodyweight-squat': ['Squat down with control', 'Stand tall'],
  'reverse-lunge': ['Step back and lower', 'Drive up to stand'],
  'floor-lat-pulldown': ['Pull elbows to ribs', 'Reach overhead with control'],
  'slider-leg-curl': ['Slide heels in', 'Extend with control'],
  'hamstring-walkout': ['Walk heels out', 'Walk back in'],
  'prone-floor-row': ['Pull elbows back', 'Reach forward with control'],
  'towel-door-row': ['Pull chest to hands', 'Lower back with control'],
  'pike-pushup': ['Lower head toward floor', 'Press back up'],
  'floor-back-extension': ['Lift chest gently', 'Lower with control'],
  'bodyweight-calf-raise': ['Rise onto toes', 'Lower slowly'],
  'gp-cardio': ['Walk at an easy pace', 'Keep shoulders relaxed'],
  'gp-legs': ['Swing forward', 'Swing back with control'],
  'cp-legs': ['Swing forward', 'Swing back with control'],
  'gp-hips': ['Circle hips forward', 'Circle hips back'],
  'gp-arms': ['Circle arms forward', 'Circle arms back'],
  'gp-squat': ['Squat down slowly', 'Stand tall'],
  'cp-ankle': ['Point toes down', 'Pull toes up'],
  'gs-walk': ['Walk at an easy pace', 'Steady breathing'],
  'cp-easy': ['Walk at an easy pace', 'Steady breathing'],
  'cs-slow': ['Slow your pace down', 'Steady breathing'],
  'up-cardio': ['Walk or pedal easy', 'Keep shoulders relaxed'],
  'up-arms': ['Circle arms forward', 'Circle arms back'],
  'up-rolls': ['Lift shoulders smoothly', 'Roll back and relax'],
  'up-pull': ['Pull arms wide back', 'Return smoothly'],
  'us-walk': ['Walk at an easy pace', 'Steady breathing'],
  'lp-cardio': ['Walk at an easy pace', 'Keep shoulders relaxed'],
  'lp-ankle': ['Point toes down', 'Pull toes up'],
  'lp-legs': ['Swing forward', 'Swing back with control'],
  'lp-hips': ['Circle hips forward', 'Circle hips back'],
  'lp-squat': ['Squat down slowly', 'Stand tall'],
  'ls-walk': ['Walk at an easy pace', 'Steady breathing'],
};

const LOWER_FIRST = new Set([
  'hack-squat',
  'goblet-squat',
  'romanian-deadlift',
  'smith-squat',
  'split-squat',
  'kb-deadlift',
  'gp-squat',
  'lp-squat',
  'bodyweight-squat',
  'reverse-lunge',
  'hamstring-walkout',
  'pike-pushup',
]);

const FAST = 1000;
const PAUSE = 350;
const SLOW = 1900;
const RESET = 450;
const ease = (x: number): number => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);

export const hasAnimation = (id: string): boolean => Boolean(SCENES[id] && !SCENES[id].hold && CUES[id]);

export function momentOf(id: string, ms: number): { t: number; label: string } {
  const out = LOWER_FIRST.has(id) ? SLOW : FAST;
  const back = LOWER_FIRST.has(id) ? FAST : SLOW;
  const [go, ret] = CUES[id] || ['Move', 'Return'];
  const cycle = SCENES[id]?.cycle;
  if (cycle) {
    const turn = ms / cycle.ms;
    const first = turn % 4 < 2;
    const t = (turn % 1) * 2;
    return { t: first || !cycle.reverse ? t : 2 - t, label: first ? go : ret };
  }
  const m = ms % (out + PAUSE + back + RESET);
  if (m < out) return { t: ease(m / out), label: go };
  if (m < out + PAUSE) return { t: 1, label: 'Pause' };
  if (m < out + PAUSE + back) return { t: 1 - ease((m - out - PAUSE) / back), label: ret };
  return { t: 0, label: 'Reset' };
}

/** Builds DOM SVG nodes safely using createElementNS + textContent (no innerHTML). */
export function renderSvgSpecs(container: Element, specs: SvgSpec[]): void {
  const doc = container.ownerDocument;
  const nodes = specs.map(s => {
    const el = doc.createElementNS('http://www.w3.org/2000/svg', s.tag);
    for (const [k, v] of Object.entries(s.attrs)) el.setAttribute(k, String(v));
    if (s.text != null) el.textContent = s.text;
    return el;
  });
  container.replaceChildren(...nodes);
}
