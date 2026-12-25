/** Page/session model with Playwright-style strict locators and an actionability gate. */

import type { CdpClient } from "./browser.ts";
import type { JsonValue } from "./types.ts";

export type ActionOp = "click" | "fill" | "hover";

export interface ActionabilityState {
  visible: boolean;
  stable: boolean;
  receivesEvents: boolean;
  enabled: boolean;
  editable?: boolean;
  inert: boolean;
}

const REQUIRED: Record<ActionOp, readonly (keyof ActionabilityState)[]> = {
  click: ["visible", "stable", "receivesEvents", "enabled", "inert"],
  hover: ["visible", "stable", "receivesEvents", "inert"],
  fill: ["visible", "receivesEvents", "enabled", "editable", "inert"],
};

/** Deterministic, injectable actionability gate (no real DOM required in tests). */
export function actionabilityFailures(state: ActionabilityState, op: ActionOp): string[] {
  const failures: string[] = [];
  for (const key of REQUIRED[op]) {
    if (key === "inert") {
      if (state.inert) failures.push("not-inert");
    } else if (!state[key]) {
      failures.push(String(key));
    }
  }
  return failures.sort();
}

export class PageSession {
  constructor(private readonly client: CdpClient) {}

  async navigate(url: string): Promise<void> {
    await this.client.send("Page.navigate", { url });
  }

  /**
   * Resolves on the next `Page.loadEventFired`, or after `timeoutMs` so a cached
   * or already-loaded document never hangs capture. Call before `navigate` to
   * avoid missing the event; the listener is registered synchronously.
   */
  waitForLoad(timeoutMs = 6000): Promise<void> {
    return new Promise<void>((resolve) => {
      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        off();
        resolve();
      };
      const off = this.client.on("Page.loadEventFired", settle);
      setTimeout(settle, timeoutMs);
    });
  }

  /** Real viewport pixels as a base64 data payload (PNG by default). */
  async captureScreenshot(format: "png" | "jpeg" = "png"): Promise<string> {
    const result = (await this.client.send("Page.captureScreenshot", { format })) as { data?: string };
    return result.data ?? "";
  }

  async evaluate(expression: string): Promise<JsonValue> {
    const result = (await this.client.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
    })) as { result?: { value?: JsonValue } };
    return result.result?.value ?? null;
  }

  async count(selector: string): Promise<number> {
    return (await this.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`)) as number;
  }

  /** Strict re-resolve on every call: exactly one match or an explicit error. */
  async text(selector: string): Promise<string> {
    const count = await this.count(selector);
    if (count !== 1) throw new Error(`strict locator ${selector} resolved to ${count} elements`);
    return (await this.evaluate(
      `document.querySelector(${JSON.stringify(selector)})?.textContent ?? ""`,
    )) as string;
  }

  async dispatchMouse(type: "mouseMoved" | "mousePressed" | "mouseReleased" | "mouseWheel", x: number, y: number, extra: Record<string, JsonValue> = {}): Promise<void> {
    await this.client.send("Input.dispatchMouseEvent", { type, x, y, ...extra });
  }

  async close(): Promise<void> {
    await this.client.detach();
  }
}
