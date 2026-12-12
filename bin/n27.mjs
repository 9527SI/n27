#!/usr/bin/env node
import { main } from '../src/cli/main.mjs';
main().catch(error => {
  console.error('n27: ' + error.message);
  process.exitCode = 1;
});
