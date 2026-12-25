/** Minimal ambient declarations for the Bun APIs used by Kumo. Zero installed type packages. */
interface ImportMeta {
  dir: string;
  main: boolean;
}

declare const process: {
  argv: string[];
  exitCode?: number;
  env: Record<string, string | undefined>;
  stdout: { write(text: string): boolean };
  stderr: { write(text: string): boolean };
  exit(code?: number): never;
};

declare class BunGlob {
  constructor(pattern: string);
  scan(options: { cwd: string }): AsyncIterable<string>;
}

declare const Bun: {
  Glob: typeof BunGlob;
  write(path: string, data: string | Uint8Array): Promise<number>;
  file(path: string | URL): { exists(): Promise<boolean>; text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer> };
  stdin: { stream(): ReadableStream<Uint8Array> };
  spawn(command: string[], options?: { cwd?: string; stdout?: "inherit" | "pipe"; stderr?: "inherit" | "pipe" }): { exited: Promise<number> };
  serve(options: {
    port: number;
    hostname?: string;
    fetch(request: Request): Response | Promise<Response>;
  }): { hostname: string; port: number; stop(closeActiveConnections?: boolean): void };
};

declare module "node:os" {
  export const tmpdir: () => string;
}

declare module "bun:test" {
  export function describe(name: string, fn: () => void): void;
  export function it(name: string, fn: () => void | Promise<void>, timeout?: number): void;
  export function test(name: string, fn: () => void | Promise<void>, timeout?: number): void;
  export function expect<T>(actual: T): {
    toBe(expected: unknown): void;
    toEqual(expected: unknown): void;
    toMatchObject(expected: unknown): void;
    toContain(expected: unknown): void;
    toHaveLength(expected: number): void;
    toThrow(expected?: unknown): void;
    toBeGreaterThan(expected: number): void;
    toBeLessThan(expected: number): void;
    toBeLessThanOrEqual(expected: number): void;
    toBeGreaterThanOrEqual(expected: number): void;
    toBeTrue(): void;
    toBeFalse(): void;
    toBeNull(): void;
    toBeDefined(): void;
    resolves: { toEqual(expected: unknown): Promise<void> };
    not: {
      toBe(expected: unknown): void;
      toEqual(expected: unknown): void;
      toContain(expected: unknown): void;
      toThrow(expected?: unknown): void;
    };
  };
  export const mock: {
    module(name: string, factory: () => unknown): void;
  };
}
