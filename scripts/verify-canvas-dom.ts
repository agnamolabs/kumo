// Verify the fresh dist build carries the new canvas UI, using Kumo's own core.
import { connectCdpUrl, DEFAULT_CDP_ENDPOINT, probeBrowser } from "../src/core/browser.ts";
import { PageSession } from "../src/core/page.ts";

const probe = await probeBrowser(DEFAULT_CDP_ENDPOINT);
if (!probe.available) throw new Error("no browser");
const target = await (await fetch(`${DEFAULT_CDP_ENDPOINT}/json/new?http://localhost:4173/?cb=new`, { method: "PUT" })).json() as { id: string; webSocketDebuggerUrl: string };
const client = await connectCdpUrl(target.webSocketDebuggerUrl);
try {
  const page = new PageSession(client);
  await client.send("Page.enable");
  const loaded = page.waitForLoad(6000);
  await page.navigate("http://localhost:4173/?cb=new");
  await loaded;
  await new Promise((r) => setTimeout(r, 1200));
  await page.evaluate(`(() => {
    [...document.querySelectorAll('.ws-tab')].find(t => t.textContent.includes('Canvas'))?.click();
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 900));
  const out = await page.evaluate(`(() => {
    const q = (s) => document.querySelectorAll(s).length;
    return JSON.stringify({
      leftTab: q('.canvas-left-tab'),
      paletteCollapsed: !!document.querySelector('.canvas-palette:not(.open)'),
      controlsRight: !!document.querySelector('.canvas-controls'),
      floatingToolbarGone: q('.canvas-toolbar') === 0,
      pageToolsBarGone: q('.page-tools .bar') === 0,
      addNodeBtn: [...document.querySelectorAll('.rf-toolbar-btn')].some(b => b.textContent?.includes('Add node')),
    });
  })()`);
  console.log("DOM:", out);
} finally {
  await client.detach().catch(() => {});
  await fetch(`${DEFAULT_CDP_ENDPOINT}/json/close/${target.id}`).catch(() => {});
}
