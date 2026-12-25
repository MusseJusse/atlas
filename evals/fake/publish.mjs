// Fake Artifact Publisher. Records the page so the grader can read it.
import { copyFileSync } from 'node:fs';
import { load, log, save } from './state.mjs';

const file = process.argv[2];
const state = load();
const id = `eval-${state.published.length + 1}`;
const copy = `${process.env.EVAL_STATE}.${id}.html`;
copyFileSync(file, copy);
state.published.push(copy);
save(state);
log({ op: 'publish', file });
console.log(JSON.stringify({ id, url: `https://artifact.mussejusse.com/p/${id}` }));
