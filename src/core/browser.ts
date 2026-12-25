/**
 * Minimal CDP client. Kumo speaks DevTools Protocol directly over a local
 * WebSocket instead of depending on a browser automation runtime.
 * Mirrors the documented `send/on/detach` surface of Playwright's CDPSession.
 */

import type { JsonObject, JsonValue } from "./types.ts";

export const DEFAULT_CDP_ENDPOINT = "http://127.0.0.1:9222";

export interface CdpTransport {
  send(id: number, method: string, params: JsonObject): Promise<void>;
  close(): Promise<void>;
  on?(event: string, handler: (payload: JsonObject) => void): void;
}

export class CdpClient {
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (value: JsonValue) => void; reject: (error: Error) => void }>();
  private readonly listeners = new Map<string, Set<(payload: JsonObject) => void>>();

  constructor(private readonly transport: CdpTransport) {
    this.transport.on?.("message", (payload) => {
      const id = payload.id;
      if (typeof id === "number") {
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        if (payload.error) entry.reject(new Error(JSON.stringify(payload.error)));
        else entry.resolve(payload.result as JsonValue);
        return;
      }
      if (typeof payload.method === "string") this.emit(payload.method, (payload.params ?? {}) as JsonObject);
    });
  }

  send(method: string, params: JsonObject = {}): Promise<JsonValue> {
    const id = this.nextId++;
    return new Promise<JsonValue>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      void this.transport.send(id, method, params).catch((error: unknown) => {
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      });
    });
  }

  on(event: string, handler: (payload: JsonObject) => void): () => void {
    const set = this.listeners.get(event) ?? new Set();
    set.add(handler);
    this.listeners.set(event, set);
    return () => set.delete(handler);
  }

  emit(event: string, payload: JsonObject): void {
    for (const handler of this.listeners.get(event) ?? []) handler(payload);
  }

  async detach(): Promise<void> {
    this.pending.clear();
    this.listeners.clear();
    await this.transport.close();
  }
}

export interface BrowserProbe {
  available: boolean;
  endpoint: string;
  detail: string;
}

/** Read-only probe. Never launches a browser; `missing` is a valid doctor result. */
export async function probeBrowser(endpoint = DEFAULT_CDP_ENDPOINT): Promise<BrowserProbe> {
  try {
    const response = await fetch(`${endpoint.replace(/\/$/, "")}/json/version`);
    if (!response.ok) {
      return { available: false, endpoint, detail: `CDP endpoint returned HTTP ${response.status}` };
    }
    const payload = (await response.json()) as { webSocketDebuggerUrl?: string };
    return payload.webSocketDebuggerUrl
      ? { available: true, endpoint, detail: "CDP endpoint reachable" }
      : { available: false, endpoint, detail: "CDP endpoint did not advertise a WebSocket URL" };
  } catch (error) {
    return {
      available: false,
      endpoint,
      detail: `no browser at ${endpoint} (${error instanceof Error ? error.message : String(error)})`,
    };
  }
}

/** Connects to an already-running Chromium. Callers must handle `available: false`. */
export async function connectCdp(endpoint = DEFAULT_CDP_ENDPOINT): Promise<CdpClient> {
  const probe = await probeBrowser(endpoint);
  if (!probe.available) throw new Error(probe.detail);
  const payload = (await (await fetch(`${endpoint.replace(/\/$/, "")}/json/version`)).json()) as {
    webSocketDebuggerUrl: string;
  };
  return connectCdpUrl(payload.webSocketDebuggerUrl);
}

/**
 * Connects a CdpClient to an explicit target WebSocket URL (a page target from
 * `/json`), where the Page/Runtime/Input domains are available. The browser
 * endpoint from `/json/version` only exposes browser-level domains, so real
 * capture must attach to a page target instead.
 */
export async function connectCdpUrl(webSocketDebuggerUrl: string): Promise<CdpClient> {
  const socket = new WebSocket(webSocketDebuggerUrl);
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve();
    socket.onerror = () => reject(new Error("CDP WebSocket failed to open"));
  });

  const transport: CdpTransport = {
    send: async (id, method, params) => {
      socket.send(JSON.stringify({ id, method, params }));
    },
    close: async () => socket.close(),
    on: (event, handler) => {
      if (event === "message") {
        socket.addEventListener("message", (message) => {
          handler(JSON.parse(String(message.data)) as JsonObject);
        });
      }
    },
  };

  return new CdpClient(transport);
}
