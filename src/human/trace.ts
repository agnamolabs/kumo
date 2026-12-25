import { sha256Hex } from "../core/hash.ts";
import type { JsonValue } from "../core/types.ts";

/** Fixed upper bound for every recorded input trace. */
export const TRACE_CAPACITY = 512;

export interface TraceEvent {
  type: "move" | "click" | "scroll" | "type" | "key" | "delay";
  at: number;
  [key: string]: JsonValue;
}

/**
 * Append-only event buffer with a hard cap. Once full, later events are
 * discarded and counted so serialization and hashing stay bounded and stable.
 */
export class BoundedTrace {
  private readonly buffer: TraceEvent[] = [];
  private droppedEvents = 0;

  push(event: TraceEvent): void {
    if (this.buffer.length >= TRACE_CAPACITY) {
      this.droppedEvents += 1;
      return;
    }
    this.buffer.push(event);
  }

  get dropped(): number {
    return this.droppedEvents;
  }

  events(): readonly TraceEvent[] {
    return [...this.buffer];
  }

  toJson(): JsonValue {
    return {
      events: this.buffer.map((event) => ({ ...event })),
      dropped: this.droppedEvents,
    };
  }

  hash(): string {
    return sha256Hex(JSON.stringify(this.toJson()) ?? "");
  }
}
