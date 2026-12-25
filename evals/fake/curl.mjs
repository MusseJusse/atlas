// Fake `curl` for the two data sources. Everything else falls through to the real one, which the sandbox blocks.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fixture } from './net.mjs';

const args = process.argv.slice(2);
const urls = args.filter((arg) => /^https?:/.test(arg));
const files = urls.map((url) => fixture(new URL(url)));
if (!urls.length || files.some((file) => !file)) process.exit(spawnSync('/usr/bin/curl', args, { stdio: 'inherit' }).status ?? 1);
const outputs = args.flatMap((arg, i) => (/^(--output|-[a-zA-Z]*o)$/.test(arg) ? [args[i + 1]] : []));
files.forEach((file, i) => (outputs[i] ? writeFileSync(outputs[i], readFileSync(file)) : process.stdout.write(readFileSync(file))));
if (args.some((arg) => /^(-w|--write-out)$/.test(arg))) process.stdout.write('200\n');
