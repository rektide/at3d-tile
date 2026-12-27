#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildShrine } from "../src/shrine/assembly.ts";
import { defaults, SHRINE, type ShrineView, views } from "../src/shrine/kit.ts";

const directory = join("dist", SHRINE);
await mkdir(directory, { recursive: true });
for (const view of Object.keys(views) as ShrineView[]) {
  const { glb, document } = await buildShrine({ ...defaults, view });
  const file = join(directory, `${view}.glb`);
  await writeFile(file, glb);
  console.log(
    `${file} · ${document.getRoot().listNodes().length} nodes · ${Math.ceil(glb.byteLength / 1024)} KiB`,
  );
}
