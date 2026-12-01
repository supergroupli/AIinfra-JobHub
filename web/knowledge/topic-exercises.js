'use strict';

const JobHubTopicExercises = (() => {
  const eos = '<eos>';

  // One completed response, with the newest occurrence winning equal-length matches.
  function proposeSuffix(history, current, width = 3) {
    let matchLength = 0;
    let endOfMatch = 0;
    for (let end = 2; end < history.length; end++) {
      let length = 0;
      while (length < end && length < current.length &&
             history[end - length - 1] === current[current.length - length - 1]) {
        length++;
      }
      if (length >= 2 && length >= matchLength) {
        matchLength = length;
        endOfMatch = end;
      }
    }
    return {
      matchLength,
      matchStart: matchLength ? endOfMatch - matchLength : -1,
      tokens: matchLength ? history.slice(endOfMatch, endOfMatch + width) : []
    };
  }

  // The reference is a known greedy continuation for this prefix, including any end token.
  function verifyGreedy(draft, reference, budget = reference.length) {
    const end = reference.indexOf(eos);
    const limit = Math.min(budget, end < 0 ? reference.length : end + 1);
    let accepted = 0;
    while (accepted < draft.length && accepted < limit && draft[accepted] === reference[accepted]) {
      accepted++;
    }
    let action = 'stop';
    if (accepted < limit) {
      if (!draft.length) action = 'baseline';
      else action = accepted < draft.length ? 'correct' : 'bonus';
    }
    return {accepted, action, emitted: reference.slice(0, Math.min(accepted + 1, limit))};
  }

  function rankRoute(promptTokens, tokensPerMs, ranks) {
    const estimates = ranks.map(rank => {
      const remaining = Math.max(0, promptTokens - rank.cachedTokens);
      return {...rank, remaining, finishMs: rank.queueMs + remaining / tokensPerMs};
    });
    const ready = estimates.filter(rank => rank.ready);
    const earliest = Math.min(...ready.map(rank => rank.finishMs));
    return {estimates, winners: ready.filter(rank => rank.finishMs === earliest).map(rank => rank.name)};
  }

  function kvCapacity({engines, requestsPerEngine, callsPerRequest, mibPerRequest, rpcPerSecond, mibPerSecond}) {
    const offered = engines * requestsPerEngine;
    const controlDemand = offered * callsPerRequest;
    const dataDemand = offered * mibPerRequest;
    const controlCeiling = rpcPerSecond / callsPerRequest;
    const dataCeiling = mibPerSecond / mibPerRequest;
    const feasible = Math.min(offered, controlCeiling, dataCeiling);
    const over = [];
    if (controlDemand > rpcPerSecond) over.push('control');
    if (dataDemand > mibPerSecond) over.push('data');
    return {offered, controlDemand, dataDemand, controlCeiling, dataCeiling, feasible, backlog: offered - feasible, over};
  }

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function shell(id, title, instructions) {
    const section = element('section', undefined, 'topic-exercise');
    section.dataset.exercise = id;
    const heading = element('h3', title);
    heading.id = 'exercise-' + id;
    section.setAttribute('aria-labelledby', heading.id);
    const form = element('form');
    section.append(heading, element('p', instructions), form);
    return {section, form, resultId: heading.id + '-result'};
  }

  function field(parent, title, input) {
    const label = element('label');
    label.append(element('span', title), input);
    parent.append(label);
    return input;
  }

  function selectField(parent, title, choices) {
    const input = element('select');
    for (const [value, name] of choices) {
      const option = element('option', name);
      option.value = value;
      input.append(option);
    }
    input.value = choices[0][0];
    return field(parent, title, input);
  }

  function numberField(parent, title, value, min, max) {
    const input = element('input');
    input.type = 'number';
    input.min = min;
    input.max = max;
    input.step = '1';
    input.required = true;
    input.value = value;
    return field(parent, title, input);
  }

  function rows(entries) {
    const list = element('dl', undefined, 'topic-exercise-rows');
    for (const [label, value] of entries) {
      const row = element('div');
      const description = element('dd');
      if (typeof value === 'string') description.textContent = value;
      else description.append(value);
      row.append(element('dt', label), description);
      list.append(row);
    }
    return list;
  }

  function addPrediction(ui, t, question, options, evaluate) {
    const controls = element('div', undefined, 'topic-exercise-prediction');
    const guess = selectField(controls, question, [['', t('我先心算', 'I’ll work it out mentally')], ...options]);
    const button = element('button', t('核对结果', 'Check result'), 'button primary');
    button.type = 'submit';
    button.setAttribute('aria-controls', ui.resultId);
    controls.append(button);
    const result = element('div', undefined, 'topic-exercise-result');
    result.id = ui.resultId;
    result.setAttribute('role', 'status');
    result.setAttribute('aria-live', 'polite');
    result.setAttribute('aria-atomic', 'true');
    ui.form.append(controls);
    ui.section.append(result);
    ui.form.addEventListener('input', () => result.replaceChildren());
    ui.form.addEventListener('change', () => result.replaceChildren());
    ui.form.addEventListener('submit', event => {
      event.preventDefault();
      const {answer, summary, entries} = evaluate();
      const feedback = guess.value ? (guess.value === answer
        ? t('预测正确。', 'Correct prediction. ')
        : t('再对照一下计算过程。', 'Compare your prediction with the steps below. ')) : '';
      result.replaceChildren(element('p', feedback + summary), rows(entries));
    });
    return guess;
  }

  function tokens(words, start = -1, length = 0) {
    const code = element('code');
    if (!length) {
      code.textContent = words.join(' ');
      return code;
    }
    code.append(element('span', words.slice(0, start).join(' ') + (start ? ' ' : '')),
      element('mark', words.slice(start, start + length).join(' ')),
      element('span', ' ' + words.slice(start + length).join(' ')));
    return code;
  }

  function suffixExercise(id, t) {
    const ui = shell(id, t('动手验证哪些词能留下', 'Verify which tokens survive'),
      t('把每个词看作一个 token，<eos> 是结束标记。用当前文本的末尾去历史输出中找至少两个词的最长匹配，取随后最多三个词作为候选。基准行给出目标模型逐词生成的结果。先猜能连续接收几个候选。',
        'Treat each word as one token and <eos> as the end marker. Find the longest suffix of at least two words with a continuation in the past response. Take up to three following words as the draft. The reference shows the target model’s greedy output. Predict how many draft tokens in a row it will accept.'));
    const history = ['label', 'the', 'item', 'blue', 'cup', 'here'];
    const current = ['find', 'the', 'item'];
    const cases = [
      {label: t('换了一个词', 'A word changes'), history, current, target: ['blue', 'cup', 'today', eos], budget: 3},
      {label: t('重复的短语', 'A repeated phrase'), history, current, target: ['blue', 'cup', 'here', 'today', eos]},
      {label: t('一句话结束', 'The sentence ends'), history: ['label', 'the', 'item', 'blue', eos], current, target: ['blue', eos]},
      {label: t('新出现的短语', 'An unfamiliar phrase'), history, current: ['scan', 'an', 'invoice'], target: ['paper', eos]},
      {label: t('只剩两个输出名额', 'Only two output slots'), history, current, target: ['blue', 'cup', 'here', 'today', eos], budget: 2}
    ];
    const scenario = selectField(ui.form, t('切换词序列', 'Choose a sequence'), cases.map((item, i) => [String(i), item.label]));
    const trace = element('div');
    ui.form.append(trace);
    function display() {
      const item = cases[Number(scenario.value)];
      const draft = proposeSuffix(item.history, item.current);
      trace.replaceChildren(rows([
        [t('历史输出', 'Past response'), tokens(item.history, draft.matchStart, draft.matchLength)],
        [t('当前文本', 'Current text'), tokens(item.current, item.current.length - draft.matchLength, draft.matchLength)],
        [t('历史给出的候选', 'Draft from history'), draft.tokens.length ? tokens(draft.tokens) : t('没有匹配片段', 'No matching phrase')],
        [t('逐 token 贪心基准', 'Greedy reference'), tokens(item.target)],
        [t('剩余输出额度', 'Output slots left'), String(item.budget ?? item.target.length)]
      ]));
    }
    display();
    const guess = addPrediction(ui, t, t('预测能接收几个候选 token', 'How many draft tokens will be accepted?'),
      ['0', '1', '2', '3'].map(value => [value, value]), () => {
        const item = cases[Number(scenario.value)];
        const draft = proposeSuffix(item.history, item.current).tokens;
        const {accepted, action, emitted} = verifyGreedy(draft, item.target, item.budget);
        const explanations = {
          correct: t('遇到首个分歧就取目标模型的词，后续候选作废。', 'At the first disagreement, use the target token and discard the remaining draft.'),
          bonus: t('候选全部通过，目标模型可以再给出一个词。', 'All draft tokens match, so the target can supply one more token.'),
          baseline: t('这个练习里没有可用候选，目标模型直接给出一个词。', 'This exercise has no draft for this prefix. The target supplies one token.'),
          stop: t('已遇到结束标记或用完输出额度，本轮到此结束。', 'The end token or the output budget ends this round.')
        };
        return {answer: String(accepted), summary: t(`连续接收 ${accepted} 个候选。`, `Accepted ${accepted} draft tokens in a row. `) + explanations[action],
          entries: [[t('本轮最终输出', 'Committed this round'), tokens(emitted)],
            [t('同样长度的基准', 'Reference at that length'), tokens(item.target.slice(0, emitted.length))]]};
      });
    scenario.addEventListener('change', () => { guess.value = ''; display(); });
    return ui.section;
  }

  function rankExercise(id, t) {
    const ui = shell(id, t('为一个请求选 rank', 'Route one prompt to a rank'),
      t('同一条 200-token 输入可交给两个 attention-DP rank 中的一个。假定命中的前缀就在该 rank 的 GPU 上，两者均以 2 token/ms 处理余下输入。把 A 的排队时间从 60 改成 80 ms，再试着取消一个 rank 的就绪状态。',
        'Route a 200-token prompt to one of two attention-DP ranks. Assume matched prefixes are in each rank’s GPU memory and each rank processes the rest at 2 tokens/ms. Change A’s wait from 60 to 80 ms, then take a rank out of service.'));
    const ranks = element('div', undefined, 'topic-exercise-fields');
    const settings = [{name: 'A', cachedTokens: 160, queueMs: 60}, {name: 'B', cachedTokens: 40, queueMs: 10}];
    const inputs = settings.map(rank => {
      const group = element('fieldset');
      group.append(element('legend', t(`Rank ${rank.name} · 命中 ${rank.cachedTokens} tokens`, `Rank ${rank.name} · ${rank.cachedTokens} cached tokens`)));
      const queue = numberField(group, t('预计排队时间 (ms)', 'Estimated wait (ms)'), rank.queueMs, 0, 10000);
      const ready = element('input');
      ready.type = 'checkbox';
      ready.checked = true;
      ready.addEventListener('change', () => { queue.disabled = !ready.checked; });
      const label = element('label', undefined, 'topic-exercise-checkbox');
      label.append(ready, element('span', t('就绪，可接请求', 'Ready to serve')));
      group.append(label);
      ranks.append(group);
      return {queue, ready};
    });
    ui.form.append(ranks);
    const choices = [['A', 'Rank A'], ['B', 'Rank B'], ['tie', t('两者同时', 'Tie')], ['none', t('都不可用', 'Neither is ready')]];
    addPrediction(ui, t, t('预测哪个 rank 会先完成 prefill', 'Which rank will finish prefill first?'), choices, () => {
      const result = rankRoute(200, 2, settings.map((rank, i) => ({
        ...rank, queueMs: Number(inputs[i].queue.value), ready: inputs[i].ready.checked
      })));
      let answer = 'none';
      let summary = t('当前没有就绪端点，等待可用端点后重新调度。', 'There is no ready endpoint. Retry routing once one is available.');
      if (result.winners.length === 2) {
        answer = 'tie';
        summary = t('两个就绪 rank 的预计完成时间相同。', 'Both ready ranks have the same estimated finish time.');
      } else if (result.winners.length) {
        answer = result.winners[0];
        summary = t(`把请求送到 Rank ${answer}，预计最早完成 prefill。`, `Rank ${answer} has the earliest estimated prefill completion.`);
      }
      return {answer, summary, entries: result.estimates.map(rank => [
        'Rank ' + rank.name, rank.ready
          ? `${rank.queueMs} ms + (200 − ${rank.cachedTokens}) tokens ÷ (2 tokens/ms) = ${rank.finishMs} ms`
          : t('端点未就绪，跳过。', 'Endpoint is unready and is skipped.')
      ])};
    });
    return ui.section;
  }

  function capacityExercise(id, t) {
    const ui = shell(id, t('算出控制请求何时开始排队', 'Find when control calls start to queue'),
      t('在这个同机 LMCache MP 教学场景里，引擎各自每秒收到 25 个推理请求，共享的服务每秒可处理 480 个控制 RPC。KV 数据走 CUDA IPC，假设可用带宽为 800 MiB/s。把引擎数从 4 改成 2，再把每请求搬运量从 4 调到 32 MiB，比较两次结果。',
        'In this same-node LMCache MP exercise, each engine receives 25 inference requests per second. One shared server can handle 480 control RPC/s. KV data moves over CUDA IPC with an assumed 800 MiB/s available. Go from four engines to two, then from 4 to 32 MiB per request. Compare the two results.'));
    const fields = element('div', undefined, 'topic-exercise-fields');
    const engines = numberField(fields, t('共享服务的引擎数', 'Engines sharing the server'), 4, 1, 64);
    const calls = numberField(fields, t('每请求的控制 RPC 数', 'Control RPCs per request'), 6, 1, 64);
    const payload = numberField(fields, t('每请求搬运量 (MiB)', 'MiB moved per request'), 4, 1, 128);
    ui.form.append(fields);
    const options = [['control', t('控制 RPC', 'Control RPCs')], ['data', t('KV 搬运', 'KV transfer')],
      ['both', t('两者都超过', 'Both exceed capacity')], ['none', t('两者都未超过', 'Neither exceeds capacity')]];
    const format = new Intl.NumberFormat(t('zh-CN', 'en'), {maximumFractionDigits: 2});
    addPrediction(ui, t, t('按到达量计算，哪项需求超过容量', 'Which demand exceeds capacity at the offered load?'), options, () => {
      const input = {engines: Number(engines.value), requestsPerEngine: 25, callsPerRequest: Number(calls.value),
        mibPerRequest: Number(payload.value), rpcPerSecond: 480, mibPerSecond: 800};
      const capacity = kvCapacity(input);
      const answer = capacity.over.length === 2 ? 'both' : capacity.over[0] || 'none';
      const backlog = format.format(capacity.backlog);
      const conclusion = {
        control: t('控制 RPC 需求超过容量。', 'Control RPC demand exceeds capacity. '),
        data: t('KV 搬运需求超过带宽。', 'KV transfer demand exceeds bandwidth. '),
        both: t('两项需求都超过容量。', 'Both demands exceed their capacities. '),
        none: t('两项需求都在容量范围内。', 'Both demands fit. ')
      };
      const summary = conclusion[answer] + (capacity.backlog
        ? t(`若没有限流或丢弃，持续到达这一负载时，每秒约有 ${backlog} 个推理请求积压。`, `With sustained arrivals and no shedding, about ${backlog} inference requests join the backlog per second.`)
        : t('需求恰等于容量时，突发流量仍可能排队。', 'At exact capacity, bursts can still queue.'));
      const rate = t('请求/s', 'requests/s');
      return {answer, summary, entries: [
        [t('到达量', 'Offered requests'), `${input.engines} × 25 = ${capacity.offered} ${rate}`],
        [t('控制需求 / 容量', 'Control demand / capacity'), `${capacity.offered} × ${input.callsPerRequest} = ${capacity.controlDemand} RPC/s / 480 RPC/s`],
        [t('数据需求 / 带宽', 'Data demand / bandwidth'), `${capacity.offered} × ${input.mibPerRequest} = ${capacity.dataDemand} MiB/s / 800 MiB/s`],
        [t('本负载下可完成', 'Feasible at this load'), `min(${capacity.offered}, 480/${input.callsPerRequest}, 800/${input.mibPerRequest}) ≈ ${format.format(capacity.feasible)} ${rate}`]
      ]};
    });
    return ui.section;
  }

  const builders = new Map([['suffix-decoding', suffixExercise], ['rank-cache-routing', rankExercise], ['kv-control-plane', capacityExercise]]);
  function render(topicId, lang) {
    const build = builders.get(topicId);
    if (!build) return null;
    const t = lang === 'en' ? (_zh, en) => en : zh => zh;
    return build(topicId, t);
  }

  return {render, proposeSuffix, verifyGreedy, rankRoute, kvCapacity};
})();

if (typeof window !== 'undefined') window.JobHubTopicExercises = JobHubTopicExercises;
if (typeof module !== 'undefined' && module.exports) module.exports = JobHubTopicExercises;
