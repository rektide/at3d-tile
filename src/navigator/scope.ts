import type { NavigatorMoment } from "./types.ts";
import { ScopeHistory, TRACE_MS } from "./scope-history.ts";
import { paintPuck } from "./scope-puck.ts";
import css from "./scope.css?inline";

const AXES = ["X", "Y", "Z", "RX", "RY", "RZ"];

function paintTraces(
  c: CanvasRenderingContext2D,
  width: number,
  height: number,
  history: ScopeHistory,
  now: number,
) {
  const row = height / AXES.length;
  const end = width - 4;
  const step = (end - 1) / 15;
  for (let i = 0; i <= 15; i++) {
    c.fillStyle = i % 5 === 0 ? "#344452" : "#19242e";
    c.fillRect(Math.round(1 + i * step), 0, 1, height);
  }
  for (let i = 0; i < AXES.length; i++) {
    const mid = (i + 0.5) * row;
    const ink = i < 3 ? "#65f2d2" : "#ffb267";
    c.fillStyle = "#354350";
    c.fillRect(0, mid, end, 1);
    if (i === 3) c.fillRect(0, row * i, end, 1);
    let y = mid - history.trace[0].axes[i] * (row / 2 - 4);
    let flat = y === mid;
    c.beginPath();
    c.moveTo(1, y);
    for (let j = 1; j < history.trace.length; j++) {
      const sample = history.trace[j];
      if (sample.axes[i] === history.trace[j - 1].axes[i]) continue;
      flat = false;
      const x = end - ((now - sample.time) / TRACE_MS) * (end - 1);
      c.lineTo(x, y);
      y = mid - sample.axes[i] * (row / 2 - 4);
      c.lineTo(x, y);
    }
    c.lineTo(end, y);
    c.lineWidth = 1.5;
    c.lineJoin = "round";
    c.strokeStyle = ink + (flat ? "88" : "");
    c.stroke();
    c.lineTo(end, mid);
    c.lineTo(1, mid);
    c.fillStyle = ink + "22";
    c.fill();
    c.fillStyle = ink;
    c.beginPath();
    c.arc(end, y, 2.6, 0, 2 * Math.PI);
    c.fill();
  }
}

function signed(value: number) {
  const magnitude = Math.abs(value).toFixed(3);
  return magnitude === "0.000" ? magnitude : (value < 0 ? "−" : "+") + magnitude;
}

export function mountScope(host: HTMLElement): {
  sample(moment: NavigatorMoment): void;
  dispose(): void;
} {
  const root = document.createElement("div");
  root.className = "nav-scope";
  root.innerHTML = `
    <style>${css}</style>
    <div class="ns-field">
      <canvas aria-hidden="true"></canvas>
      <span role="img" aria-label="Button 1 released" class="ns-switch">B1</span>
      <span role="img" aria-label="Button 2 released" class="ns-switch">B2</span>
    </div>
    <div class="ns-readings">
      <div class="ns-legend">
        <span class="ns-translation">
          <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M1 8h14M8 1v14M5 4l3-3 3 3M5 12l3 3 3-3M4 5 1 8l3 3M12 5l3 3-3 3"/></svg>
          Translation
        </span>
        <span class="ns-rotation">
          <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M14 8a6 6 0 1 1-2-4.5L14 6M14 1v5H9"/></svg>
          Rotation
        </span>
        <span>±1</span>
      </div>
      <div class="ns-chart">
        <dl aria-label="Normalized axes">
          ${AXES.map((name) => `<dt>${name}</dt><dd data-zero>0.000</dd>`).join("")}
        </dl>
        <canvas class="ns-traces" aria-hidden="true"></canvas>
      </div>
      <div class="ns-seconds" aria-hidden="true">
        <span>−15 s</span><span>−10</span><span>−5</span><span>NOW</span>
      </div>
    </div>`;
  host.append(root);
  const history = new ScopeHistory();
  const values = root.querySelectorAll("dd");
  const switches = root.querySelectorAll(".ns-switch");
  const [field, traces] = root.querySelectorAll("canvas");
  const surfaces = [
    { canvas: field, paint: paintPuck },
    { canvas: traces, paint: paintTraces },
  ].map(({ canvas, paint }) => ({ canvas, paint, pen: canvas.getContext("2d")! }));

  let buttons = 0;
  let disposed = false;
  let visible = false;
  let frame = 0;
  let timer = 0;

  function draw() {
    frame = 0;
    const now = performance.now();
    history.expire(now);
    const ratio = Math.min(3, window.devicePixelRatio);
    for (const { canvas, paint, pen } of surfaces) {
      const { clientWidth: w, clientHeight: h } = canvas;
      if (!w || !h) continue;
      const width = Math.round(w * ratio);
      const height = Math.round(h * ratio);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      pen.setTransform(width / w, 0, 0, height / h, 0, 0);
      pen.clearRect(0, 0, w, h);
      paint(pen, w, h, history, now);
    }
    values.forEach((element, i) => {
      const text = signed(history.current.axes[i]);
      if (element.textContent === text) return;
      element.textContent = text;
      element.toggleAttribute("data-zero", text === "0.000");
    });
    switches.forEach((element, i) => {
      const down = Boolean(buttons & (1 << i));
      if (down === element.hasAttribute("data-down")) return;
      element.toggleAttribute("data-down", down);
      element.setAttribute("aria-label", `Button ${i + 1} ${down ? "pressed" : "released"}`);
    });
    const delay = history.delay(now);
    if (Number.isFinite(delay)) timer = window.setTimeout(wake, delay);
  }

  function wake() {
    window.clearTimeout(timer);
    if (disposed || !visible || document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else if (!frame) {
      frame = requestAnimationFrame(draw);
    }
  }

  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    wake();
  });
  intersection.observe(root);
  const resize = new ResizeObserver(wake);
  resize.observe(field);
  resize.observe(traces);
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("resize", wake);

  return {
    sample(moment) {
      if (disposed) return;
      if (!history.record(moment) && buttons === moment.buttons) return;
      buttons = moment.buttons;
      wake();
    },
    dispose() {
      disposed = true;
      wake();
      resize.disconnect();
      intersection.disconnect();
      window.removeEventListener("resize", wake);
      document.removeEventListener("visibilitychange", wake);
      root.remove();
    },
  };
}
