import test from 'node:test';
import assert from 'node:assert/strict';
import { decode, createHold } from './controller.ts';

test('handles incomplete and malformed telemetry', () => {
  assert.deepEqual(decode('nyxie/telemetry','null'), {});
  assert.deepEqual(decode('nyxie/telemetry','{'), {});
  assert.deepEqual(decode('nyxie/telemetry','{"distance":-1,"trapped":true}'), {distance:'Unavailable',trapped:'Yes'});
  assert.deepEqual(decode('nyxie/obstacle','unavailable'), {obstacle:'Unknown'});
  assert.deepEqual(decode('nyxie/obstacle','false'), {obstacle:'No'});
});

test('press, repeat, release and loss of transport', t => {
  t.mock.timers.enable({apis:['setInterval']});
  const sent = [];
  let online = true;
  const h = createHold(c => { if (online) sent.push(c); return online; });
  h.press('F');
  assert.deepEqual(sent,['F']);
  t.mock.timers.tick(100);
  h.stop('F');
  t.mock.timers.tick(500);
  assert.deepEqual(sent,['F','F','S']);
  h.press('B');
  online = false;
  t.mock.timers.tick(100);
  online = true;
  t.mock.timers.tick(1000);
  assert.deepEqual(sent,['F','F','S','B']);
});
