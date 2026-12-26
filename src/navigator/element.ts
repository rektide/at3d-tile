import { playDemo } from "./demo.ts";
import { openNavigatorInput } from "./input.ts";
import type { mountScope } from "./scope.ts";
import {
  ZERO,
  type Axes,
  type NavigatorMoment,
  type NavigatorSource,
  type NavigatorStatus,
} from "./types.ts";

/**
 * Six-axis input source. The optional instrument observes the same state as DOM consumers.
 * @element space-navigator
 * @attr {NavigatorSource} source - auto, linux, gamepad, demo, or manual. Defaults to auto.
 * @attr {boolean} headless - Emit moments without loading or drawing the instrument.
 * @fires {CustomEvent<NavigatorMoment>} moment - Complete normalized state, held until the next sample.
 * @fires {CustomEvent<NavigatorStatus>} navigator-status - Source connection state and a human-readable explanation.
 */
export class SpaceNavigator extends HTMLElement {
  static observedAttributes = ["source", "headless"];
  /** @internal */
  scope?: ReturnType<typeof mountScope>;
  /** @internal */
  closeInput?: () => void;
  /** @internal */
  current: NavigatorMoment = { axes: ZERO, buttons: 0, source: "auto", time: 0 };
  /** Most recent connection report; available even if you subscribed after connection. */
  status: NavigatorStatus = { state: "connecting", message: "Connecting…" };

  /** The last sample, including the final neutral state on release. */
  get moment(): NavigatorMoment {
    return this.current;
  }

  get source(): NavigatorSource {
    const value = this.getAttribute("source");
    return value === "gamepad" || value === "linux" || value === "demo" || value === "manual"
      ? value
      : "auto";
  }
  set source(value: NavigatorSource) {
    this.setAttribute("source", value);
  }

  get headless(): boolean {
    return this.hasAttribute("headless");
  }
  set headless(value: boolean) {
    this.toggleAttribute("headless", value);
  }

  connectedCallback() {
    document.addEventListener("visibilitychange", this.restart);
    this.restart();
    this.renderScope();
  }

  disconnectedCallback() {
    document.removeEventListener("visibilitychange", this.restart);
    this.stop();
    this.renderScope();
  }

  attributeChangedCallback(name: string, before: string | null, after: string | null) {
    if (!this.isConnected || before === after) return;
    if (name === "source") this.restart();
    // Histories from different devices or a simulated run must not be mistaken for one another.
    this.renderScope();
  }

  /** Provide a complete state while source="manual". Button bits 0 and 1 are left and right. */
  setMoment(axes: Axes, buttons = 0) {
    if (this.source !== "manual") throw new Error('setMoment requires source="manual"');
    if (axes.length !== 6 || !axes.every((x) => Number.isFinite(x) && Math.abs(x) <= 1)) {
      throw new RangeError("Expected six normalized axes in [-1, 1]");
    }
    if (!Number.isInteger(buttons) || buttons < 0 || buttons > 3) {
      throw new RangeError("Expected a two-button mask in [0, 3]");
    }
    if (this.isConnected && !document.hidden) this.sample([...axes], buttons, "manual");
  }

  /** @internal */
  sample = (axes: Axes, buttons: number, source: string) => {
    this.current = { axes, buttons, source, time: performance.now() };
    this.scope?.sample(this.current);
    this.dispatchEvent(
      new CustomEvent("moment", { detail: this.current, bubbles: true, composed: true }),
    );
  };

  /** @internal */
  report = (detail: NavigatorStatus) => {
    this.status = detail;
    this.dispatchEvent(
      new CustomEvent("navigator-status", { detail, bubbles: true, composed: true }),
    );
  };

  /** @internal */
  stop() {
    this.closeInput?.();
    this.closeInput = undefined;
    this.sample(ZERO, 0, this.source);
  }

  /** @internal */
  restart = () => {
    this.stop();
    if (document.hidden) {
      this.report({ state: "waiting", message: "Input suspended while hidden" });
      return;
    }
    const source = this.source;
    if (source === "manual") {
      this.report({ state: "connected", message: "Manual input" });
    } else if (source === "demo") {
      this.report({ state: "connected", message: "Demo · repeating 26 s sweep & hold" });
      this.closeInput = playDemo((axes) => this.sample(axes, 0, "demo"));
    } else {
      this.closeInput = openNavigatorInput(source, this.sample, this.report);
    }
  };

  /** @internal */
  renderScope() {
    this.scope?.dispose();
    this.scope = undefined;
    this.shadowRoot?.replaceChildren();
    if (!this.isConnected || this.headless) return;
    const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
    const host = document.createElement("div");
    const style = document.createElement("style");
    style.textContent = ":host { display: block; }";
    root.append(style, host);
    void import("./scope.ts").then(({ mountScope }) => {
      if (!host.isConnected) return;
      this.scope = mountScope(host);
      this.scope.sample(this.current);
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "space-navigator": SpaceNavigator;
  }
}

export function defineSpaceNavigator() {
  if (!customElements.get("space-navigator"))
    customElements.define("space-navigator", SpaceNavigator);
}
