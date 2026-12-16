import { fromUint8Array, type CarV1Header } from "@atcute/car";
import {
  CODEC_RAW,
  create,
  equals,
  fromCidLink,
  toString as cidString,
  type CidLink,
} from "@atcute/cid";
import { VIEWER_PATH } from "../src/domain/exhibit-bundle.ts";

type MaslHeader = CarV1Header & {
  resources: Record<string, { src: CidLink; "content-type": string }>;
};

export interface BakedResourceInfo {
  readonly path: string;
  readonly cid: string;
  readonly size: number;
}

export interface BakedSnapshot {
  readonly tile: Blob;
  readonly srcdoc: string;
  readonly viewerJS: string;
  readonly resources: ReadonlyArray<BakedResourceInfo>;
}

function dataUrl(bytes: Uint8Array, type: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Expected FileReader data URL string."));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed to encode data URL."));
    reader.readAsDataURL(new Blob([Uint8Array.from(bytes)], { type }));
  });
}

/**
 * Verify every block digest in a DASL `.tile` CAR archive and project it into
 * an isolated `about:srcdoc` iframe with an archive-only `window.fetch`.
 */
export async function readSnapshot(tile: Blob): Promise<BakedSnapshot> {
  const archive = fromUint8Array(new Uint8Array(await tile.arrayBuffer()));
  const blocks = new Map(Array.from(archive, (block) => [cidString(block.cid), block.bytes]));
  const { resources } = archive.header.data as MaslHeader;

  const entries = await Promise.all(
    Object.entries(resources).map(async ([path, resource]) => {
      const expected = fromCidLink(resource.src);
      const cid = cidString(expected);
      const bytes = blocks.get(cid);
      if (!bytes || !equals(expected, await create(CODEC_RAW, bytes))) {
        throw new Error(`Missing or invalid baked resource: ${path}`);
      }
      return { path, cid, bytes, type: resource["content-type"] };
    }),
  );

  const root = entries.find((entry) => entry.path === "/");
  const viewer = entries.find((entry) => entry.path === VIEWER_PATH);
  if (!root || !viewer) {
    throw new Error("Expected the exhibit HTML shell and /viewer.js in the baked archive.");
  }

  const doc = new DOMParser().parseFromString(new TextDecoder().decode(root.bytes), "text/html");
  const script = doc.querySelector(`script[src="${VIEWER_PATH}"]`);
  if (!script) {
    throw new Error(`Baked HTML is missing its ${VIEWER_PATH} script.`);
  }

  const paths = await Promise.all(
    entries
      .filter((entry) => entry !== root && entry !== viewer)
      .map(async ({ path, type, bytes }) => [path, await dataUrl(bytes, type)] as const),
  );

  script.setAttribute("src", await dataUrl(viewer.bytes, viewer.type));

  const resolver = doc.createElement("script");
  resolver.textContent = `{
    const paths = new Map(${JSON.stringify(paths).replaceAll("<", "\\u003c")});
    const read = window.fetch.bind(window);
    window.fetch = (input) => {
      const key = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.pathname
          : input instanceof Request
            ? new URL(input.url, "http://tile.invalid").pathname
            : String(input);
      return paths.has(key)
        ? read(paths.get(key))
        : Promise.resolve(new Response(null, { status: 404 }));
    };
  }`;
  script.before(resolver);

  const policy = doc.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content =
    "default-src 'none'; script-src data: 'unsafe-inline' 'wasm-unsafe-eval'; connect-src data: blob:; style-src 'unsafe-inline'; img-src data: blob:; form-action 'none'; base-uri 'none'";
  doc.head.prepend(policy);

  return {
    tile,
    srcdoc: "<!doctype html>" + doc.documentElement.outerHTML,
    viewerJS: new TextDecoder().decode(viewer.bytes),
    resources: entries.map(({ path, cid, bytes }) => ({
      path,
      cid,
      size: bytes.length,
    })),
  };
}

export type RebakeHandler = (draftCss: string, viewerJS: string) => Promise<Blob>;

/**
 * Native Custom Element hosting a digest-verified baked `.tile` preview inside
 * an isolated `about:srcdoc` iframe with Rebake, Manifest inspection, and Download.
 */
export class At3dBakedStoryElement extends HTMLElement {
  #snapshot: BakedSnapshot | null = null;
  #draft = "";
  #busy = false;
  #error = "";
  #downloadName = "at3d-sculpture-gallery.tile";
  #rebakeHandler: RebakeHandler | null = null;
  #mounted = false;

  #rebakeButton!: HTMLButtonElement;
  #downloadButton!: HTMLButtonElement;
  #statusEl!: HTMLSpanElement;
  #summaryEl!: HTMLElement;
  #manifestListEl!: HTMLUListElement;
  #iframeEl!: HTMLIFrameElement;

  get snapshot(): BakedSnapshot | null {
    return this.#snapshot;
  }

  set snapshot(value: BakedSnapshot | null) {
    this.#snapshot = value;
    if (this.#mounted) {
      this.#renderSnapshot();
    }
  }

  get draft(): string {
    return this.#draft;
  }

  set draft(value: string) {
    this.#draft = value;
  }

  get downloadName(): string {
    return this.#downloadName;
  }

  set downloadName(value: string) {
    this.#downloadName = value;
  }

  get rebakeHandler(): RebakeHandler | null {
    return this.#rebakeHandler;
  }

  set rebakeHandler(value: RebakeHandler | null) {
    this.#rebakeHandler = value;
  }

  connectedCallback(): void {
    if (!this.#mounted) {
      this.#buildDom();
      this.#mounted = true;
    }
    this.#renderControls();
    this.#renderSnapshot();
  }

  #buildDom(): void {
    this.textContent = "";

    const section = document.createElement("section");
    section.style.cssText =
      "max-width: 1160px; margin: 0 auto; padding: 20px clamp(16px, 3vw, 32px); font: 14px/1.5 var(--studio-font, system-ui);";

    const intro = document.createElement("p");
    intro.style.cssText = "margin: 0 0 12px; color: var(--studio-muted, #93a6be);";
    intro.append(
      "Edit the draft CSS in Controls. The isolated iframe keeps the last baked tile until you choose ",
    );
    const strong = document.createElement("strong");
    strong.style.color = "var(--studio-ink, #eaf1fa)";
    strong.textContent = "Rebake";
    intro.append(strong, ".");

    const toolbar = document.createElement("div");
    toolbar.style.cssText =
      "display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 14px;";

    this.#rebakeButton = document.createElement("button");
    this.#rebakeButton.type = "button";
    this.#rebakeButton.className = "btn primary";
    this.#rebakeButton.textContent = "Rebake";
    this.#rebakeButton.addEventListener("click", () => {
      void this.#rebake();
    });

    this.#downloadButton = document.createElement("button");
    this.#downloadButton.type = "button";
    this.#downloadButton.className = "btn";
    this.#downloadButton.textContent = "Download snapshot";
    this.#downloadButton.addEventListener("click", () => {
      this.#download();
    });

    this.#statusEl = document.createElement("span");
    this.#statusEl.setAttribute("role", "status");
    this.#statusEl.className = "status-bar";
    this.#statusEl.style.marginTop = "0";

    toolbar.append(this.#rebakeButton, this.#downloadButton, this.#statusEl);

    const details = document.createElement("details");
    details.className = "manifest-card";

    this.#summaryEl = document.createElement("summary");
    this.#manifestListEl = document.createElement("ul");
    this.#manifestListEl.className = "manifest-list";
    details.append(this.#summaryEl, this.#manifestListEl);

    this.#iframeEl = document.createElement("iframe");
    this.#iframeEl.title = "Baked AT3D exhibit";
    this.#iframeEl.setAttribute("sandbox", "allow-scripts allow-downloads");
    this.#iframeEl.style.cssText =
      "box-sizing: border-box; width: 100%; height: 72vh; min-height: 460px; border: 1px solid var(--studio-border, #273549); border-radius: 12px; background: #0b0f14;";

    section.append(intro, toolbar, details, this.#iframeEl);
    this.append(section);
  }

  #renderControls(): void {
    this.#rebakeButton.disabled = this.#busy || !this.#snapshot || !this.#rebakeHandler;
    this.#rebakeButton.textContent = this.#busy ? "Rebaking…" : "Rebake";
    this.#downloadButton.disabled = !this.#snapshot;
    this.#statusEl.textContent = this.#error;
    this.#statusEl.className = this.#error ? "status-bar error" : "status-bar";
  }

  #renderSnapshot(): void {
    const snap = this.#snapshot;
    if (!snap) {
      this.#summaryEl.textContent = "Manifest · no snapshot loaded";
      this.#manifestListEl.textContent = "";
      this.#iframeEl.srcdoc = "";
      this.#renderControls();
      return;
    }

    this.#summaryEl.textContent = `Manifest · ${snap.tile.size.toLocaleString()} bytes · ${snap.resources.length} verified CID resources`;
    this.#manifestListEl.textContent = "";
    for (const resource of snap.resources) {
      const li = document.createElement("li");

      const pathCode = document.createElement("code");
      pathCode.textContent = resource.path;

      const sizeSpan = document.createElement("span");
      sizeSpan.className = "manifest-size";
      sizeSpan.textContent = `${resource.size.toLocaleString()} bytes`;

      const cidCode = document.createElement("code");
      cidCode.className = "manifest-type";
      cidCode.textContent = resource.cid;

      li.append(pathCode, cidCode, sizeSpan);
      this.#manifestListEl.append(li);
    }

    this.#iframeEl.srcdoc = snap.srcdoc;
    this.#renderControls();
  }

  async #rebake(): Promise<void> {
    if (this.#busy || !this.#snapshot || !this.#rebakeHandler) return;
    this.#busy = true;
    this.#error = "";
    this.#renderControls();
    try {
      const nextTile = await this.#rebakeHandler(this.#draft, this.#snapshot.viewerJS);
      this.#snapshot = await readSnapshot(nextTile);
      this.#renderSnapshot();
    } catch (err) {
      this.#error = err instanceof Error ? err.message : String(err);
    } finally {
      this.#busy = false;
      this.#renderControls();
    }
  }

  #download(): void {
    if (!this.#snapshot) return;
    const link = document.createElement("a");
    link.download = this.#downloadName;
    link.href = URL.createObjectURL(this.#snapshot.tile);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }
}

if (typeof customElements !== "undefined" && !customElements.get("at3d-baked-story")) {
  customElements.define("at3d-baked-story", At3dBakedStoryElement);
}
