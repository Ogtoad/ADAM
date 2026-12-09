import test from 'node:test';
import assert from 'node:assert/strict';
import { paginate, sections, freeRegions } from './chapter-flow.mjs';

const block = { id:'b',kind:'paragraph',align:'left',runs:[{text:'One. Two. Three.',marks:['bold']}] };
const splitRuns = ([r],n) => [[{...r,text:r.text.slice(0,n)}],[{...r,text:r.text.slice(n)}]];
const measure = (b,room) => ({ height:b.runs[0].text.length,fit:Math.max(0,Math.min(room,b.runs[0].text.length)) });

test('sentence boundaries and a pinned interval paginate without changing paragraph identity or formatting', () => {
  const group = {id:'start',blocks:[block]};
  const pages = paginate(group,{count:1,height:14,holes:()=>[[10,14]],measure,splitRuns});
  assert.deepEqual(pages.map(p => p.blocks.map(b=>b.runs[0].text)),[['One. Two. '],['Three.']]);
  assert.equal(pages[1].blocks[0].logicalId,'b');
  assert.deepEqual(sections(pages)[0].blocks,[block]);
  assert.equal(paginate(group,{count:2,height:20,holes:()=>[],measure,splitRuns}).length,1);
  assert.deepEqual(freeRegions([{top:-2,height:5}],10),[{top:3,height:7}]);
  assert.deepEqual(freeRegions([{top:4,height:3},{top:6,height:2}],10),[{top:0,height:4},{top:8,height:2}]);
});
test('unfinished sentences use each available line and a wide block clears both columns', () => {
  const group = {id:'start',blocks:[{...block,span:2,runs:[{text:'abcdefghijk',marks:[]}]}]};
  const pages = paginate(group,{count:2,height:10,holes:(_,c)=>c===2?[[0,4]]:[],measure,splitRuns});
  assert.deepEqual(pages.flatMap(p=>p.blocks.map(b=>b.flowTop)),[4,4]);
  assert.equal(pages.map(p=>p.blocks[0].runs[0].text).join(''),'abcdefghijk');
});
