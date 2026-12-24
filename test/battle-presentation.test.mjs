import test from 'node:test';
import assert from 'node:assert/strict';
import {evTotal,evLimit,setEV,natureLabel} from '../src/teams/stats.mjs';
import {formatCommentary} from '../src/battle/commentary.mjs';
test('EV sliders enforce shared 510 budget and individual 252 maximum',()=>{const s={evs:{hp:252,atk:252,spe:4}};assert.equal(evLimit(s,'def'),2);assert.equal(setEV(s,'def',100),2);assert.equal(evTotal(s),510);assert.equal(setEV(s,'spa',252),0);assert.equal(setEV(s,'hp',200),200);assert.equal(evLimit(s,'spa'),52);assert.equal(setEV(s,'spa',252),52);assert.equal(evTotal(s),510);assert.equal(setEV(s,'atk',999),252);});
test('over-budget imported spreads can be reduced but not increased; natures describe modifiers',()=>{const s={evs:{hp:252,atk:252,def:252}};assert.equal(setEV(s,'spe',12),0);assert.equal(setEV(s,'hp',250),250);assert.equal(setEV(s,'hp',252),250);assert.equal(natureLabel('Adamant'),'Adamant (+Atk −SpAtk)');assert.equal(natureLabel('Hardy'),'Hardy (neutral)');});
test('commentary groups turns and preserves damage, switching, status and result',()=>{const lines=['|start','|switch|p1a: Tusk|Great Tusk|400/400','|switch|p2a: Bird|Pelipper|100/100','|turn|1','|move|p1a: Tusk|Knock Off|p2a: Bird','|-damage|p2a: Bird|62/100','|-enditem|p2a: Bird|Leftovers|[from] move: Knock Off','|-weather|RainDance','|-status|p1a: Tusk|brn','|turn|2','|faint|p2a: Bird','|win|p1'];const g=formatCommentary(lines,{perspective:'p1',names:{p1:'A',p2:'B'}});assert.deepEqual(g.map(x=>x.turn),[0,1,2]);const t=g.flatMap(x=>x.events).map(x=>x.text).join('\n');assert.match(t,/You sent out Tusk/);assert.match(t,/Bird lost 38%/);assert.match(t,/Leftovers/);assert.match(t,/burned/);assert.match(t,/You won/);});
test('commentary never includes private requests, debug lines or unknown payloads',()=>{const g=formatCommentary(['|request|{"secret":"hidden"}','|debug|hidden','|unrecognized|hidden','|turn|1','|move|p1a: Tusk|Earthquake|p2a: Bird']);assert.equal(g.length,1);assert.ok(!JSON.stringify(g).includes('hidden'));});

test('commentary reads HP with the simulator\'s colour letter at 20% and 50%', () => {
  const texts = formatCommentary(['|switch|p2b: Chomp|Garchomp, L50|100/100', '|move|p1a: Bird|Close Combat|p2b: Chomp', '|-damage|p2b: Chomp|20/100r',
    '|-damage|p2b: Chomp|10/100|[from] item: Life Orb']).flatMap(t => t.events.map(e => e.text));
  assert.ok(texts.includes('Chomp lost 80% of its HP (20% remaining).'));
  assert.ok(texts.includes('Chomp lost 10% of its HP from Life Orb (10% remaining).'), texts.join(' / '));
});
