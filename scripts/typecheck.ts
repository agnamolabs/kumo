/** Typecheck gate with no installed devDependencies: use local or sibling compiler. */

const root = `${import.meta.dir}/..`;
const candidates = [
  `${root}/node_modules/typescript/bin/tsc`,
  `${root}/../topos/node_modules/typescript/bin/tsc`,
  // Nested topos/extensions/kumo layout: the repo root is two levels up
  // (change.kumo.layout.1). Dev-only lookup; adds no dependency.
  `${root}/../../node_modules/typescript/bin/tsc`,
];

let compiler: string | undefined;
for (const candidate of candidates) {
  if (await Bun.file(candidate).exists()) {
    compiler = candidate;
    break;
  }
}

if (!compiler) {
  process.stderr.write(
    "No TypeScript compiler found. Install TypeScript locally as a dev tool or keep the read-only ../topos checkout available.\n" +
      "Kumo's published package has zero dependencies; this dev-only lookup adds none.\n",
  );
  process.exit(1);
}

const processHandle = Bun.spawn(["bun", compiler, "--noEmit", "-p", `${root}/tsconfig.json`], {
  cwd: root,
  stdout: "inherit",
  stderr: "inherit",
});
process.exit(await processHandle.exited);
