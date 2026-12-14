import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { scoreLog } from '../dist/classifier.js';
const model=JSON.parse(fs.readFileSync(new URL('../dist/trained/classifier.json',import.meta.url)));
const fixtures=JSON.parse(fs.readFileSync(new URL('./classifier-fixtures.json',import.meta.url)));
test('browser model scores match independent sklearn reference on held-out and challenge logs',()=>{
 for(const f of fixtures){const r=scoreLog(f.text,model);if(!r.ranking.length)continue;for(const row of r.ranking)assert.ok(Math.abs(row.score-f.scores[model.labels.indexOf(row.label)])<1e-8,`${f.text}: ${row.label}`);}
});
test('empty and completely unseen input abstains rather than inventing a class',()=>{
 for(const text of ['', '   ', '漢字漢字漢字'])assert.equal(scoreLog(text,model).abstained,true);
});
test('prediction does not declare installation success or execute text',()=>{
 const r=scoreLog('Python 3.11.9 Successfully installed pandas IMPORT_OK',model);
 assert.ok(!Object.hasOwn(r,'ready'));assert.ok(!Object.hasOwn(r,'commands'));
});
