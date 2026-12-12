'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {proposeSuffix, verifyGreedy, rankRoute, kvCapacity, render} = require('../web/knowledge/topic-exercises.js');

test('suffix proposal copies the continuation of the longest earlier match and breaks ties by recency', () => {
  const current = ['find', 'the', 'item'];
  const history = ['find', 'the', 'item', 'old', 'cup', 'here', 'the', 'item', 'new', 'box'];
  assert.deepEqual(proposeSuffix(history, current), {matchLength: 3, matchStart: 0, tokens: ['old', 'cup', 'here']});
  assert.deepEqual(proposeSuffix(history, ['the', 'item']).tokens, ['new', 'box']);
  assert.deepEqual(proposeSuffix(history, ['item']).tokens, []);
  assert.deepEqual(proposeSuffix(['no', 'continuation'], ['no', 'continuation']).tokens, []);
});

test('greedy verification commits the first correction and ignores all later speculative slots', () => {
  const draft = ['blue', 'cup', 'here'];
  assert.deepEqual(verifyGreedy(draft, ['blue', 'cup', 'today', '<eos>']), {
    accepted: 2, emitted: ['blue', 'cup', 'today'], action: 'correct'
  });
  assert.deepEqual(verifyGreedy(draft, ['red', 'cup', 'here']), {accepted: 0, emitted: ['red'], action: 'correct'});
  assert.deepEqual(verifyGreedy([], ['paper', '<eos>']), {accepted: 0, emitted: ['paper'], action: 'baseline'});
});

test('a fully accepted draft adds one greedy token when the output budget and EOS allow it', () => {
  assert.deepEqual(verifyGreedy(['blue', 'cup'], ['blue', 'cup', '<eos>']), {
    accepted: 2, emitted: ['blue', 'cup', '<eos>'], action: 'bonus'
  });
  assert.deepEqual(verifyGreedy(['blue', '<eos>', 'ignored'], ['blue', '<eos>', 'ignored']), {
    accepted: 2, emitted: ['blue', '<eos>'], action: 'stop'
  });
  assert.deepEqual(verifyGreedy(['blue', 'cup', 'here'], ['blue', 'cup', 'here', 'today'], 2), {
    accepted: 2, emitted: ['blue', 'cup'], action: 'stop'
  });
  assert.deepEqual(verifyGreedy(['blue'], ['blue', 'cup'], 0), {accepted: 0, emitted: [], action: 'stop'});
});

const rank = (name, cachedTokens, queueMs, ready = true) => ({name, cachedTokens, queueMs, ready});

test('a short queue can offset a colder rank and a tied finish preserves both choices', () => {
  const b = rank('B', 40, 10);
  const initial = rankRoute(200, 2, [rank('A', 160, 60), b]);
  assert.deepEqual(initial.estimates.map(item => item.finishMs), [80, 90]);
  assert.deepEqual(initial.winners, ['A']);
  assert.deepEqual(rankRoute(200, 2, [rank('A', 160, 80), b]).winners, ['B']);
  assert.deepEqual(rankRoute(200, 2, [rank('A', 160, 70), b]).winners, ['A', 'B']);
});

test('routing only considers ready endpoints, even if an unavailable rank has full prefix coverage', () => {
  const offline = rank('A', 200, 0, false);
  assert.deepEqual(rankRoute(200, 2, [offline, rank('B', 0, 100)]).winners, ['B']);
  assert.deepEqual(rankRoute(200, 2, [offline, rank('B', 40, 10, false)]).winners, []);
});

const load = {engines: 4, requestsPerEngine: 25, callsPerRequest: 6, mibPerRequest: 4, rpcPerSecond: 480, mibPerSecond: 800};

test('MP capacity converts RPCs and bytes to separate per-second budgets before comparing requests', () => {
  assert.deepEqual(kvCapacity(load), {offered: 100, controlDemand: 600, dataDemand: 400,
    controlCeiling: 80, dataCeiling: 200, feasible: 80, backlog: 20, over: ['control']});
  const dataLimited = kvCapacity({...load, engines: 2, mibPerRequest: 32});
  assert.deepEqual(dataLimited.over, ['data']);
  assert.equal(dataLimited.feasible, 25);
  assert.equal(dataLimited.backlog, 25);
  assert.deepEqual(kvCapacity({...load, mibPerRequest: 32}).over, ['control', 'data']);
});

test('underloaded or exactly full paths have no steady backlog growth in the classroom model', () => {
  const light = kvCapacity({...load, engines: 2});
  assert.equal(light.feasible, 50);
  assert.deepEqual(light.over, []);
  const exact = kvCapacity({...load, requestsPerEngine: 20, mibPerRequest: 10});
  assert.deepEqual(exact.over, []);
  assert.equal(exact.controlDemand, load.rpcPerSecond);
  assert.equal(exact.dataDemand, load.mibPerSecond);
  assert.equal(exact.backlog, 0);
});

test('unrelated knowledge topics render no exercise without needing a DOM', () => {
  assert.equal(render('prefix-caching', 'en'), null);
  assert.equal(render('constructor', 'zh'), null);
});

const {catalogBeam, trainingCycle, flashRead} = require('../web/knowledge/topic-exercises.js');

test('catalog decoding prunes whole prefixes, masks invalid items and retains original probabilities', () => {
  const catalog = ['A1', 'A2', 'B1'];
  assert.deepEqual(catalogBeam(1, catalog).kept.map(item => item.id), ['A1']);
  const wide = catalogBeam(2, catalog);
  assert.deepEqual(wide.kept.map(item => item.id), ['B1', 'A1']);
  assert.deepEqual(wide.candidates.map(item => Math.round(item.score * 100)), [36, 27, 21]);
  assert.deepEqual(catalogBeam(2, ['A1','A2']).prefixes, ['A']);
  assert.deepEqual(catalogBeam(2, ['A2']).kept.map(item => item.id), ['A2']);
});

test('training cycle crosses discrete capacity thresholds and accounts for fixed switching time', () => {
  assert.equal(trainingCycle(7, 8, 4).totalSeconds, 56);
  assert.equal(trainingCycle(3, 8, 9).totalSeconds, 53);
  assert.equal(trainingCycle(7, 2, 4).totalSeconds, 32);
  assert.equal(trainingCycle(3, 2, 9).totalSeconds, 35);
  assert.equal(trainingCycle(6, 8, 9).microbatch, 2);
  assert.equal(trainingCycle(7, 8, 9).microbatch, 1);
  assert.equal(trainingCycle(13, 8, 9).totalSeconds, null);
});

test('SSD read batch charges one setup cost only on misses and waits only past the deadline', () => {
  assert.deepEqual(flashRead(8, 52), {kib: 32, readUs: 40, stallUs: 0});
  assert.deepEqual(flashRead(24, 52), {kib: 96, readUs: 72, stallUs: 20});
  assert.equal(flashRead(14, 52).stallUs, 0);
  assert.equal(flashRead(15, 52).stallUs, 2);
  assert.deepEqual(flashRead(0, 0), {kib: 0, readUs: 0, stallUs: 0});
});
