// Draws the app icons (PNG) from public/icon.svg, with the browser the end-to-end tests use.
//   node packages/web/scripts/icons.mjs
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const dir = new URL("../public/", import.meta.url);
const svg = readFileSync(new URL("icon.svg", dir), "utf8");
const browser = await chromium.launch();
for (const [file, size] of [["icon-512.png", 512], ["icon-192.png", 192], ["apple-touch-icon.png", 180]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  await page.screenshot({ path: new URL(file, dir).pathname });
  await page.close();
}
await browser.close();
console.log("Icons drawn in packages/web/public.");
