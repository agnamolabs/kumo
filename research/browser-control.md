# Browser control research

## Sources and licenses

| Project | URL | License | Can we adapt code? | Attribution and fetch note |
| --- | --- | --- | --- | --- |
| Playwright (microsoft/playwright) | https://github.com/microsoft/playwright and https://playwright.dev | Apache-2.0. Repository `LICENSE` and `NOTICE`; `NOTICE` states "Playwright, Copyright (c) Microsoft Corporation" and notes code derived from the Puppeteer project under Apache-2.0. | Yes. Apache-2.0 permits adaptation and redistribution, including proprietary downstream use. | Preserve the license and copyright notices, reproduce the `NOTICE` contents in any redistribution, mark changed files, and retain the warranty/liability disclaimers and patent-grant terms. Prefer mirroring API shapes and behaviors rather than copying source. Repository and API docs fetched successfully. |
| ghost-cursor (Xetera/ghost-cursor) | https://github.com/Xetera/ghost-cursor | MIT. Fetched `LICENSE` names Xetera as copyright holder. | Yes. MIT permits use, copy, modification, merge, sublicense, and sale. | Include the upstream copyright notice and permission notice in all copies or substantial portions of adapted code. The URL supplied for research, https://github.com/Xetnus/ghost-cursor, returned 404; the repository was fetched from https://github.com/Xetera/ghost-cursor instead, including `src/math.ts` and `src/spoof.ts`. |
| playwright-humanize (nicoandmee) | https://git.sr.ht/~nicoandmee/playwright-humanize and https://www.npmjs.com/package/playwright-humanize | MIT. The sourcehut repository README displays an MIT license badge and the npm registry metadata for `playwright-humanize@1.0.0` declares `MIT`. | Yes, subject to MIT terms. | Preserve the upstream copyright and permission notice if adapting code. The exact `LICENSE` text could not be read: the GitHub repository at https://github.com/nicoandmee/playwright-humanize returned 404, and sourcehut tree/blob pages returned HTTP 418 to this environment. Statements below rely on the fetched sourcehut repository summary/README and npm registry metadata, not on guessed source. Upstream README credits a fork of `puppeteer-humanize`; that lineage license was not verified here. |

## Extractable algorithms (per project)

### Playwright

- **CDP/protocol layer.** `BrowserContext.newCDPSession(page | frame)` and `Browser.newBrowserCDPSession()` return a `CDPSession`; Chromium only. Usage is `send(method, params, options)`, `on(eventName, handler)`, `on('event', handler)`, `on('close', handler)`, and `detach()`. `send` accepts `timeout` and `signal` options. This is the documented escape hatch for raw DevTools Protocol commands while keeping Playwright's page/context lifecycle.
- **Browser contexts.** `browser.newContext()` creates isolated non-persistent sessions that do not write browsing data to disk; popups belong to the parent context. Relevant controls: `storageState`, `addInitScript`, `setExtraHTTPHeaders`, `grantPermissions`, `setOffline`, `route`, `routeFromHAR`, `routeWebSocket`, `newCDPSession`, `tracing`, and `close()`. `context.close()` must be awaited to flush HAR and video artifacts before `browser.close()`.
- **Locators and selectors.** Built-ins: `getByRole`, `getByText`, `getByLabel`, `getByPlaceholder`, `getByAltText`, `getByTitle`, `getByTestId`, plus `page.locator()` for CSS/XPath. Locators re-resolve against the current DOM on every action; are strict by default (multiple matches throw unless `first()`, `last()`, or `nth()` is used); compose with `filter({ hasText, hasNotText, has, hasNot })`, `and()`, `or()`, `within()`, and chaining. `Selectors.setTestIdAttribute()` changes the test-id attribute. Shadow DOM works by default except XPath and closed-mode roots.
- **Auto-waiting / actionability.** Before acting, Playwright waits for all applicable checks to pass or fails with `TimeoutError`. `click()` requires exactly one resolved element, visible, stable, receiving events, enabled, and not inert; `fill()` requires visible, receives events, enabled, editable, not inert; `hover()` requires visible, stable, receives events. Definitions: visible means non-empty bounding box and not `visibility:hidden` (zero-size, `display:none` are not visible; `opacity:0` is visible); stable means the same bounding box for two consecutive animation frames; receives-events means the action point hit-tests to the target; enabled excludes native `[disabled]`, disabled fieldsets, and `[aria-disabled=true]`; not-inert excludes inert subtrees. `force` skips non-essential checks.

  ```text
  action(locator, op):
    deadline = now + timeout
    loop:
      elements = resolve(locator)
      if len(elements) != 1: retry-or-fail
      if not all(actionabilityChecks[op])(elements[0]): retry-or-fail
      return performInput(elements[0], op)
  ```

- **Tracing.** Library path: `context.tracing.start({ screenshots, snapshots, sources, title, live })`, optional `startChunk()` / `stopChunk({ path })` for multiple artifacts, `stop({ path })`, and `startHar(path, options)` / `stopHar()`. Test-runner path uses config `trace: 'off' | 'on' | 'on-first-retry' | 'on-all-retries' | 'retain-on-failure'`. Trace Viewer consumes `trace.zip` and exposes Actions, Before/Action/After DOM snapshots, source, call details, action log, console, network, metadata, and attachments. `context.tracing` records browser operations and network but not test assertions; test-runner tracing includes them.
- **HAR.** Record with `browser.newContext({ recordHar: { path, content: 'omit' | 'embed' | 'attach', mode: 'full' | 'minimal', urlFilter } })`; `.zip` paths default to `content: 'attach'`. Replay with `context.routeFromHAR(har, { url, notFound: 'abort' | 'fallback', update, updateContent: 'embed' | 'attach', updateMode: 'full' | 'minimal' })`. Library HAR recording is also available as `tracing.startHar` / `tracing.stopHar`. Service Workers can hide traffic from routing; use `serviceWorkers: 'block'` when interception is required.
- **Video recording.** `browser.newContext({ recordVideo: { dir, size, fps, showActions } })` or test config `video: 'off' | 'on' | 'retain-on-failure' | 'on-first-retry'`. Size defaults to viewport scaled into 800x800 (800x450 when viewport is unset); default fps is 25. `page.video().path()` is only valid after page or context close. `showActions` adds element outlines, action titles, and an animated pointer decoration.
- **Network interception.** `page.route()` / `context.route()` accept glob, RegExp, `URLPattern`, or URL predicate; glob rules include `*` (not `/`), `**`, `{}` alternatives, full-URL matching, and `?` as a literal question mark. Handlers call `route.continue()`, `route.fulfill()`, `route.abort()`, `route.fetch()`, or `route.fallback()`; page routes take precedence over context routes; `times` limits handler use. Enabling routing disables the HTTP cache. Redirects are one unit: the handler sees the original request only. Headers owned by the network stack (`Cookie`, `Host`, `Accept-Encoding`, `Content-Length`, `Sec-Fetch-*`) cannot be reliably read or overridden at the route stage. WebSockets are observable via `page.on('websocket')` and modifiable via `context.routeWebSocket()`.
- **Screenshots.** `page.screenshot({ path, fullPage, clip, quality, ... })` writes a file or returns a buffer; `locator.screenshot({ path })` captures one element; trace screenshots build the timeline film strip.

### ghost-cursor

- **Cubic Bezier with one-sided anchors.** `bezierCurve(start, finish, spreadOverride)` uses a cubic curve `Bezier(start, anchor1, anchor2, finish)`. `spread = clamp(distance(start, finish), 2, 200)` unless overridden. For each anchor: pick a random point on the segment, take the perpendicular of the local direction scaled to `spread`, choose a single random side for both anchors, pick a random point between the line point and its offset, then sort anchors by `x`. One-sided offsets avoid implausible S-curves.

  ```text
  side = randomSign()
  anchor():
    mid = lerp(start, finish, rand())
    normal = unit(perpendicular(finish - mid)) * spread
    return lerp(mid, mid + normal * side, rand())
  curve = cubicBezier(start, anchor(), anchor(), finish)
  ```

- **Fitts's-law sample count.** `fitts(distance, width) = 2 * log2(distance / width + 1)`. Path length is `curve.length() * 0.8`; default target width is `100`; `MIN_STEPS = 25`; `speed = 25 / moveSpeed` when `moveSpeed` is supplied, otherwise random; `steps = ceil((log2(fitts(length, width) + 1) + speed * MIN_STEPS) * 3)`. Points come from the curve LUT and are clamped to non-negative coordinates.
- **Timing by trapezoidal integration.** With `useTimestamps: true`, per-segment duration sums `bezierCurveSpeed` at adjacent samples using `(v1 + v2) * dt / 2`, divides by speed, rounds, and accumulates from the first point. Upstream uses wall-clock `Date.now()`; Kumo must substitute a virtual clock for deterministic output.
- **Overshoot and correction.** If `magnitude(destination - current) > overshootThreshold` (default `500`), move first to `overshoot(destination, radius = 120)` where angle is uniform in `[0, 2*pi)` and radius is `120 * sqrt(rand())` (uniform disk sampling), then move back to the target with `spreadOverride = 10`. Re-read the element box and verify the final point intersects it; retry up to `maxTries` (default `10`).
- **Non-central target selection.** `getRandomBoxPoint(box, paddingPercentage)` samples `x = box.x + padW/2 + rand() * (box.width - padW)` and similarly for `y`; `paddingPercentage = 0` allows anywhere in the box, `100` forces the center. This avoids always aiming at element centers.
- **Click choreography.** `click()` resolves/moves optionally, then `hesitate` (default `0`), `mousePressed`, `waitForClick` (default `0`), `mouseReleased`, then `moveDelay` (default `2000`) multiplied by `rand()` when `randomizeMoveDelay` is true. Button and clickCount are configurable; defaults are left and `1`.
- **Scroll choreography.** `scrollSpeed` is clamped to `1..100`. Below `90`, pixels per wheel step equals `scrollSpeed`; from `90` to `100`, step size scales up to the full distance so `100` emits one wheel event. Steps use the larger axis step, distribute the shorter axis proportionally, append remainders to the last step, dispatch `mouseWheel` events, then wait `scrollDelay` (default `200`). `scrollIntoView` prefers CDP `DOM.scrollIntoViewIfNeeded` when speed is `100` and margin is zero, otherwise scrolls manually, then falls back to JS `scrollIntoView`.
- **CDP event surface.** Movement and buttons use `Input.dispatchMouseEvent` with `mouseMoved`, `mousePressed`, `mouseReleased`, and `mouseWheel`, including `x`, `y`, `button`, `clickCount`, and optional `timestamp`. Geometry uses `Browser.getWindowForTarget` for random page points and `DOM.getContentQuads` for inline elements, falling back to `boundingBox()` and `getBoundingClientRect()`. `installMouseHelper()` injects a visible pointer for debugging only.
- **Idle motion.** `performRandomMoves` recursively moves to random page points with `moveDelay` default `2000`; any explicit move suspends the idle loop via `toggleRandomMove()`.

### playwright-humanize

- **API shape.** Public function is `typeInto(element, text, config)` with TypeScript type `TypeIntoConfig`, consumed from `typeInto, TypeIntoConfig` imports. The fetched sourcehut README documents install name `@nicoandmee/playwright-humanize`; the npm registry also serves a `playwright-humanize@1.0.0` package whose README shows the same call shape.
- **Documented config shape.**

  ```text
  TypeIntoConfig = {
    mistakes?: { chance?: number, delay?: { min: number, max: number } },
    delays?:   { space?: { chance: number, min: number, max: number } }
  }
  // README example: mistakes.chance = 8, mistakes.delay = 50..500,
  //                 delays.space.chance = 70, delays.space.min = 10, max = 50
  ```

- **Documented timing behavior.** Repository summary: "mistakes, jittered key delays, space pauses". Project page: "Per-keystroke timing jitter modeled on human typing cadence" and Bézier cursor paths with acceleration, overshoot, and settling are described as project goals. The README lists `typeInto` as the only implemented action; "GAN Mouse movement actions" and "Improve typing actions" are roadmap items. The exact sampling distribution, mistake-correction mechanics, and any mouse implementation could not be verified because source file pages returned HTTP 418; only the documented chance values and min/max delay ranges should be treated as factual.
- **Scope boundary.** Upstream philosophy is a small complement to Playwright's interface for masking bot behavior, not a full evasion suite; it explicitly points to stealth-plugin projects for broader evasion.

## What Kumo should implement itself (no dependency)

- A seeded RNG and virtual clock in Kumo's own input module. Default tests must be deterministic: no `Math.random`, `Date.now`, real timers, network, or ordering dependence. Profiles consume an injected seed; timestamps come from a monotonically advancing virtual clock.
- Local cubic-Bezier math: anchor generation, one-sided spread, LUT sampling, derivative/speed calculation, and Fitts-based step count. No `bezier-js`, `ghost-cursor`, or `playwright-humanize` runtime dependency.
- Local input shaping with two orthogonal components: a movement/geometry component (`path`, `overshoot`, box sampling, wheel stepping, click hold/hesitate/post-delay) and a typing/timing component (`typeInto` with mistake chance, mistake delay range, space-pause chance/range, per-key jitter). Keep typo generation and any correction step inside Kumo and label them as Kumo behavior where upstream details were unavailable.
- An actionability gate mirroring Playwright semantics: resolve to exactly one target, then check visible, stable, receives-events, enabled, editable where relevant, and not-inert, with timeout and `force` override. Injection of geometry and hit-test data makes this testable without a real browser.
- A thin CDP adapter over Kumo's existing browser transport for `Input.dispatchMouseEvent` (`mouseMoved`, `mousePressed`, `mouseReleased`, `mouseWheel`) and `DOM.getContentQuads`, with bounding-box and JS fallbacks. Keep profile logic independent of the transport so it can be unit tested.
- Artifact primitives mirroring Playwright's shapes but owned by Kumo: trace chunks, HAR write with `omit`/`embed`/`attach` and `full`/`minimal` policies, video with size/fps and post-close flush, and page/element/full-page screenshots. Use deterministic artifact naming and deterministic metadata output.
- Interception model with glob/RegExp/predicate matching and `continue`/`fulfill`/`abort`/`fetch`/`fallback` actions, documenting cache behavior, service-worker blocking, redirect grouping, and network-owned headers.
- Profile definitions must affect timing and path shape only. Do not add fingerprint spoofing, CAPTCHA solving, or other evasion claims; the research supports behavioral shaping, not anonymity guarantees.

## CLI surface notes

- Kumo will expose both `--ghost` and `--humanize` profiles as selectable CLI arguments.
- Both flags are mutually exclusive; passing both is a usage error. When neither is passed, Kumo uses plain deterministic input with no shaping.
- `--ghost` selects the movement-focused profile: cubic-Bezier paths, Fitts-based step counts, distance-triggered overshoot with settling retries, randomized in-box click points, wheel stepping, hesitate/hold/post-click delays, and optional idle motion.
- `--humanize` selects the typing-focused profile: `typeInto`-style per-key jitter, mistake injection with configurable chance and delay range, and space pauses with configurable chance and range. It may use the same movement primitives where a text action requires a click, but its defining behavior is keystroke timing.
- Profile selection does not change locator resolution, actionability checks, artifact formats, or interception semantics. It changes only input geometry and timing.
- A `--seed <value>` argument should be paired with either profile so runs and tests are reproducible; profiles default to fixed test seeds under test, never wall-clock entropy.
- Profile-specific overrides should use the documented upstream names where they exist: `moveSpeed`, `overshootThreshold`, `moveDelay`, `randomizeMoveDelay`, `hesitate`, `waitForClick`, `scrollSpeed`, `scrollDelay`, `mistakes.chance`, `mistakes.delay.min`, `mistakes.delay.max`, `delays.space.chance`, `delays.space.min`, and `delays.space.max`.

## Relevant file/API names to mirror

- **Playwright public API names:** `CDPSession.send`, `CDPSession.on`, `CDPSession.detach`, `BrowserContext.newCDPSession`, `Browser.newBrowserCDPSession`, `BrowserContext.route`, `BrowserContext.routeFromHAR`, `BrowserContext.routeWebSocket`, `BrowserContext.tracing`, `Tracing.start`, `Tracing.startChunk`, `Tracing.stopChunk`, `Tracing.startHar`, `Tracing.stopHar`, `Tracing.stop`, `browser.newContext({ recordHar, recordVideo })`, `page.video()`, `page.screenshot`, `locator.screenshot`, `page.route`, `route.continue`, `route.fulfill`, `route.abort`, `route.fetch`, `route.fallback`, `getByRole`, `getByText`, `getByLabel`, `getByPlaceholder`, `getByAltText`, `getByTitle`, `getByTestId`, `locator.filter`, `locator.and`, `locator.or`, `locator.within`, `Selectors.setTestIdAttribute`.
- **Playwright CDP/protocol methods:** `Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`, `DOM.getContentQuads`, `DOM.scrollIntoViewIfNeeded`, `Browser.getWindowForTarget`, `Animation.enable`, `Animation.animationCreated`, `Animation.getPlaybackRate`, `Animation.setPlaybackRate`.
- **ghost-cursor source and symbols:** `src/math.ts`, `src/spoof.ts`, `src/mouse-helper.ts`; `Vector`, `TimedVector`, `generateBezierAnchors`, `bezierCurve`, `bezierCurveSpeed`, `overshoot`, `clamp`, `scale`, `extrapolate`, `path`, `fitts`, `getRandomBoxPoint`, `getRandomPagePoint`, `getElementBox`, `GhostCursor`, `moveMouse`, `move`, `moveTo`, `moveBy`, `click`, `mouseDown`, `mouseUp`, `scroll`, `scrollTo`, `scrollIntoView`, `getElement`, `toggleRandomMove`, `installMouseHelper`, `createCursor`.
- **playwright-humanize names:** `typeInto`, `TypeIntoConfig`, `@nicoandmee/playwright-humanize`, `playwright-humanize@1.0.0`, `src/schemas/configs.ts` and `src/actions/typeInto.ts` as paths referenced by upstream documentation. `src/actions/typeInto.ts` was requested during research but returned HTTP 418, so no implementation claims are made from it.
