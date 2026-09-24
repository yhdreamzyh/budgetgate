#!/usr/bin/env node
// budgetgate entry point.
//
// The whole engine lives in ./plan.js; this shim exists so the conventional
// entry (`node src/index.js <args>`) behaves identically to
// `node src/plan.js <args>`. Before this change src/index.js was a scaffold
// stub that printed three hard-coded PASS rows while running nothing - a fake-green
// demo. It now delegates to the real main() and exits with the real contract
// code, so a caller cannot mistake a static string for a gate result.
import { main } from './plan.js';

const { code, text } = main(process.argv);
if (text) console.log(text);
process.exit(code);
