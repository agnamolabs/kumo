#!/usr/bin/env bun
import { runCli } from "../src/cli/index.ts";

process.exitCode = await runCli();
