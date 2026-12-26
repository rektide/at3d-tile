import { distance, GHOST_MS, neutral, type ScopeHistory } from "./scope-history.ts";
import type { Axes } from "./types.ts";

type Pen = CanvasRenderingContext2D;
const PI = Math.PI;
const TAU = 2 * PI;
const MINT = "#65f2d2";
const AMBER = "#ffb267";
const NULL = "#82b4df";
const R = 66;
const S = 0.55; // sine and cosine of the elevation of the eye above the base
const C = Math.sqrt(1 - S * S);
const YAW_RADIUS = 195;
const YAW_CENTER = YAW_RADIUS + 3;
const YAW_SWEEP = 0.46;

// Native ABS coordinates: right, toward the operator, down. Project an oriented cylinder
// onto the screen. Its projected local Z gives both the direction and length of the wall.
function pose([x, y, z, rx, ry, rz]: Axes) {
  const a = rx * 0.37;
  const b = ry * 0.41;
  const nx = Math.sin(b) * Math.cos(a);
  const ny = C * Math.cos(b) * Math.cos(a) - S * Math.sin(a);
  return {
    x: 51 * x,
    y: 110 + S * 43 * y + C * 23 * z + 20 * (C - ny),
    angle: Math.atan2(-nx, ny),
    squash: S * Math.cos(a) * Math.cos(b) + C * Math.sin(a),
    height: 40 * Math.hypot(nx, ny),
    heading:
      0.85 * rz + Math.atan2(S * Math.sin(b), C * Math.cos(a) - S * Math.cos(b) * Math.sin(a)),
    nx,
    ny,
  };
}

type Pose = ReturnType<typeof pose>;

function line(c: Pen, x: number, y: number, u: number, v: number, ink: string, width = 1) {
  c.strokeStyle = ink;
  c.lineWidth = width;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(u, v);
  c.stroke();
}

function ring(c: Pen, radius: number, ink: string, width = 1, squash = 1, y = 0) {
  c.strokeStyle = ink;
  c.lineWidth = width;
  c.beginPath();
  c.ellipse(0, y, radius, radius * squash, 0, 0, TAU);
  c.stroke();
}

function glow(c: Pen, radius: number, color: string, strength: number, squash = 1) {
  c.save();
  c.scale(1, squash);
  c.globalAlpha *= strength;
  const field = c.createRadialGradient(0, 0, 0, 0, 0, radius);
  field.addColorStop(0, color);
  field.addColorStop(0.5, color + "99");
  field.addColorStop(1, color + "00");
  c.fillStyle = field;
  c.fillRect(-radius, -radius, radius * 2, radius * 2);
  c.restore();
}

function metal(c: Pen, x: number, y: number, ...colors: string[]) {
  const gradient = c.createLinearGradient(-x, -y, x, y);
  colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color));
  return gradient;
}

function cylinder(
  c: Pen,
  radius: number,
  squash: number,
  height: number,
  material: CanvasGradient,
  top: CanvasGradient | string,
) {
  c.beginPath();
  c.ellipse(0, height, radius, radius * squash, 0, 0, PI);
  c.lineTo(-radius, 0);
  c.ellipse(0, 0, radius, radius * squash, 0, PI, TAU);
  c.fillStyle = material;
  c.fill();
  c.beginPath();
  c.ellipse(0, 0, radius, radius * squash, 0, 0, TAU);
  c.fillStyle = top;
  c.fill();
}

function base(c: Pen, p: Pose, color: string, charge: number) {
  c.save();
  c.translate(0, 181);
  // The stationary datum is always blue, including under a deflected head.
  glow(c, 153, NULL, 0.16, 0.58);
  ring(c, 138, "#364b5c", 1, S);
  ring(c, 114, "#2b3b4b", 1, S);
  for (let i = 0; i < 80; i++) {
    const u = Math.cos((i * TAU) / 80);
    const v = S * Math.sin((i * TAU) / 80);
    const inner = i % 5 === 0 ? 123 : 132;
    line(c, inner * u, inner * v, 138 * u, 138 * v, i % 5 === 0 ? "#61778b" : "#485a6b");
  }
  line(c, -156, 0, 156, 0, "#62778b");
  line(c, 0, 0, 0, 82, "#62778b");
  c.fillStyle = "#a4b8c8";
  c.fillText("−X", -170, 0);
  c.fillText("+X", 170, 0);
  c.fillText("+Y", 0, 91);

  cylinder(
    c,
    94,
    S,
    12,
    metal(c, 94, 0, "#131b25", "#52677a", "#1f2d3a", "#0e171e", "#263442", "#11161b"),
    metal(c, 30, 61, "#506271", "#172430", "#0a131c", "#344353"),
  );
  ring(c, 93, "#9ab1c484", 1, S);
  ring(c, 88, "#050c13", 2, S);
  ring(c, 82, "#667f965c", 1, S);
  glow(c, 110, NULL, 0.48, S);
  ring(c, 71, NULL + "bd", 1, S);
  ring(c, 55, NULL + "5e", 1, S);
  glow(c, 72, color, 0.22 + 0.24 * charge, S);
  cylinder(c, 35, S, 3, metal(c, 35, 0, "#142031", "#668298", "#0c1b2a"), "#0a1b2a");
  ring(c, 34, NULL, 1, S);
  ring(c, 30, "#4e6d84", 1, S);
  // The link ends inside the head; its exposed length is the physical depth cue.
  const dx = p.x + 37 * p.nx;
  const dy = p.y - 181 + 37 * p.ny;
  c.lineCap = "round";
  line(c, 0, 0, dx, dy, "#08121b", 32);
  line(c, 0, 0, dx, dy, "#577992", 28);
  line(c, 3, 0, dx + 3, dy, "#152b3c", 21);
  line(c, -7, 0, dx - 7, dy, "#b1ccdc", 2);
  glow(c, 36, NULL, 0.7, S);
  ring(c, 10, "#a1cbe9", 1, S);
  c.restore();
}

function puck(c: Pen, p: Pose, color: string, charge: number) {
  c.save();
  c.translate(p.x, p.y);
  c.rotate(p.angle);
  const { squash, height, heading } = p;
  c.translate(0, height);
  glow(c, 105 + charge * 41, color, 0.29 + charge * 0.47, 0.28 + squash * 0.63);
  ring(c, R - 3, color, 4 + charge * 5, squash, 2);
  ring(c, R - 1, "#e7fffcac", 1.25, squash, 2);
  if (charge > 0.1) {
    c.globalAlpha = charge * 0.4;
    ring(c, R + 7 * charge, color, 1, squash, 3);
    c.globalAlpha = 1;
  }
  c.translate(0, -height);
  const grip = metal(
    c,
    R,
    0,
    "#101b24",
    "#445465",
    "#283541",
    "#172432",
    "#0b121a",
    "#192331",
    "#070c13",
  );
  const crown = metal(c, 29, R * squash, "#506375", "#30404f", "#17232e", "#0a111a");
  cylinder(c, R, squash, height, grip, crown);

  // Narrow milled grip grooves, indexed to the rotating cap, not the screen.
  for (let i = 0; i < 96; i++) {
    const t = (TAU * i) / 96 + heading;
    if (Math.sin(t) < 0.1) continue;
    const x = (R - 0.5) * Math.cos(t);
    const y = R * squash * Math.sin(t);
    line(c, x, y + height * 0.2, x, y + height * 0.79, "#03091280", 1.25);
    line(c, x + 0.9, y + height * 0.2, x + 0.9, y + height * 0.79, "#a3b9c52b", 0.7);
  }
  const x = -R * Math.sin(heading);
  const y = R * Math.cos(heading) * squash;
  line(c, x, y + 2, x, y + height * 0.82, "#0a1119", 6);
  line(c, x, y + 2, x, y + height * 0.82, AMBER, 2);
  ring(c, R, "#a4b6c9a6", 1, squash);
  ring(c, R - 3, "#0b1119", 2, squash);
  ring(c, R - 5, "#c8e6ff61", 0.8, squash);
  c.scale(1, squash);
  c.rotate(heading);
  for (let i = 0; i < 48; i++) {
    const major = i % 4 === 0;
    line(c, 0, -56, 0, major ? -49 : -53, major ? "#afc6d9" : "#718496", major ? 1.4 : 0.8);
    c.rotate(TAU / 48);
  }
  c.fillStyle = AMBER;
  c.beginPath();
  c.moveTo(0, -60);
  c.lineTo(6, -42);
  c.lineTo(0, -46);
  c.lineTo(-6, -42);
  c.fill();
  ring(c, 39, "#798e9e5c");
  ring(c, 37, "#09141da8");
  glow(c, 39, color, 0.22 + charge * 0.56);
  for (let i = 0; i < 4; i++) {
    line(c, 0, 11, 0, 25, "#c9e5f8", 1.5);
    c.rotate(PI / 2);
  }
  ring(c, 9, color, 1.75);
  ring(c, 3, "#e0faff", 5);
  c.restore();
}

function tint(axes: Axes) {
  if (neutral(axes)) return NULL;
  return Math.hypot(axes[0], axes[1], axes[2]) > 0.015 ? MINT : AMBER;
}

function afterimages(c: Pen, history: ScopeHistory, now: number) {
  let last = history.current.axes;
  let drawn = now;
  for (let i = history.ghosts.length - 1; i >= 0; i--) {
    const ghost = history.ghosts[i];
    const age = now - ghost.time;
    const life = Math.sqrt(1 - age / GHOST_MS);
    // Thin older outlines in space and time so even a busy minute leaves a readable trail.
    if (
      ghost.charge < 0.2 &&
      drawn !== now &&
      (drawn - ghost.time < age / 12 || distance(last, ghost.axes) < 0.09)
    )
      continue;
    last = ghost.axes;
    drawn = ghost.time;
    const p = pose(last);
    const ink = tint(last);
    c.save();
    c.globalAlpha = life * 0.42;
    c.save();
    c.translate(0, YAW_CENTER);
    c.rotate(YAW_SWEEP * last[5]);
    line(c, 0, 2 - YAW_RADIUS, 0, 7 - YAW_RADIUS, AMBER, 2);
    c.restore();
    c.fillStyle = MINT;
    c.fillRect(-161 + 23 * last[0], 88 + 23 * last[1], 2, 2);
    c.fillRect(148, 88 + 30 * last[2], 3, 2);
    c.globalAlpha = 1;
    c.translate(p.x, p.y);
    c.rotate(p.angle);
    const heat = ghost.charge * Math.exp(-age / 4200);
    if (heat > 0.01) glow(c, 139, ink, heat * 0.6, 0.32 + p.squash * 0.63);
    c.globalAlpha = life * (0.15 + 0.2 * ghost.charge + 0.38 * Math.exp(-age / 1800) + 0.2 * heat);
    ring(c, R + 5, ink, 1.25 + 0.5 * ghost.charge + heat * 3, p.squash);
    c.scale(1, p.squash);
    c.rotate(p.heading);
    line(c, 0, -72, 0, -82, AMBER, 3);
    c.restore();
  }
}

function scales(c: Pen, [x, y, z, , , rz]: Axes) {
  const ink = Math.hypot(x, y) > 0.015 ? MINT : NULL;
  // Fixed yaw protractor and a top-down XY inset disambiguate pitch, depth and twist.
  c.save();
  c.translate(0, YAW_CENTER);
  c.strokeStyle = "#465767";
  c.beginPath();
  c.arc(0, 0, YAW_RADIUS, -PI / 2 - YAW_SWEEP, -PI / 2 + YAW_SWEEP);
  c.stroke();
  for (let i = -16; i <= 16; i++) {
    c.save();
    c.rotate((i * YAW_SWEEP) / 16);
    line(
      c,
      0,
      -YAW_RADIUS,
      0,
      -YAW_RADIUS - (i % 4 === 0 ? 10 : 4),
      i % 4 === 0 ? "#8296a8" : "#495968",
    );
    c.restore();
  }
  c.rotate(rz * YAW_SWEEP);
  c.translate(0, -YAW_RADIUS);
  c.fillStyle = AMBER;
  c.beginPath();
  c.moveTo(-5, -10);
  c.lineTo(0, -1);
  c.lineTo(5, -10);
  c.fill();
  c.restore();

  c.save();
  c.translate(-160, 89);
  c.fillStyle = "#a4b8c8";
  c.fillText("XY", 0, -42);
  ring(c, 25, "#425464");
  ring(c, 13, "#283846");
  line(c, -30, 0, 30, 0, "#4a5d6b");
  line(c, 0, -30, 0, 30, "#4a5d6b");
  line(c, 0, 0, 23 * x, 23 * y, ink, 1.5);
  c.translate(23 * x, 23 * y);
  glow(c, 12, ink, 0.48);
  ring(c, 3, ink, 3);
  c.restore();

  c.save();
  c.translate(160, 89);
  c.fillStyle = "#a4b8c8";
  c.fillText("Z", 0, -42);
  c.fillText("−", 14, -30);
  c.fillText("+", 14, 30);
  line(c, 0, -30, 0, 30, "#425464");
  for (let i = -5; i <= 5; i++) {
    const r = i % 5 === 0 ? 7 : 3;
    line(c, -r, i * 6, r, i * 6, "#627586");
  }
  line(c, 0, 0, 0, z * 30, MINT, 2);
  line(c, -10, z * 30, 10, z * 30, Math.abs(z) > 0.015 ? MINT : NULL, 2);
  c.restore();
}

export function paintPuck(
  c: Pen,
  width: number,
  height: number,
  history: ScopeHistory,
  now: number,
) {
  const scale = Math.min(width / 400, height / 302);
  c.save();
  c.translate(width * 0.5, height * 0.5 - 135 * scale);
  c.scale(scale, scale);
  c.font = `${Math.max(12, 10 / scale)}px ui-monospace, monospace`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  const p = pose(history.current.axes);
  const color = tint(history.current.axes);
  const charge = history.charge(now);
  base(c, p, color, charge);
  afterimages(c, history, now);
  scales(c, history.current.axes);
  puck(c, p, color, charge);
  c.restore();
}
