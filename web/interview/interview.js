(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const languageKey = "infra-commons:language";
  const recordKey = "infra-commons:interview:v1:";
  const pageSize = 5, duration = 90;
  const params = new URLSearchParams(location.search);
  let lang = params.get("lang"), temporary = false;
  let bank, courses, pool = [], page = 0, active, revealed, followOpen, mock, deadline, expired, timer;
  const progress = new Map();
  const filters = {course: params.get("course") || "", category: "", level: "", scope: ""};
  try {
    if (!["en", "zh"].includes(lang)) lang = JSON.parse(localStorage.getItem(languageKey));
  } catch { temporary = true; }
  if (lang !== "en") lang = "zh";

  const copy = {
    skip: "Skip to questions", brand: "聘枢", library: "Courses", knowledge: "Concepts", practice: "Practice",
    searchLearning: "Search", title: "Interview practice", intro: "Explain your reasoning aloud, then try the follow-up and compare your answer. Adapted from course material. Self-rated, no recording.",
    loading: "Loading questions…", track: "Technical area", level: "Course level", course: "Source course",
    mode: "Practice set", reset: "Reset filters", directory: "Pick a question", back: "Previous", more: "Next",
    note: "Ratings stay in this browser. Mock interviews randomly sample the filtered set. Timeouts are marked for review."
  };
  const zh = {};
  document.querySelectorAll("[data-i18n]").forEach(n => { zh[n.dataset.i18n] = n.textContent; });
  const t = (cn, en) => lang === "zh" ? cn : en;
  const local = obj => obj[lang];
  const node = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  function button(text, fn, cls = "outline") {
    const b = node("button", text, "button " + cls);
    b.type = "button";
    b.onclick = fn;
    return b;
  }
  function translate() {
    document.documentElement.lang = t("zh-CN", "en");
    document.title = t(zh.title, copy.title) + " · 聘枢 · AI Infra JobHub";
    document.querySelectorAll("[data-i18n]").forEach(n => { n.textContent = t(zh[n.dataset.i18n], copy[n.dataset.i18n]); });
    document.querySelectorAll("[data-link]").forEach(a => {
      const url = new URL(a.dataset.link, location.href);
      url.searchParams.set("lang", lang);
      a.href = url;
    });
    $("language").textContent = t("EN ↗", "中文 ↗");
    $("language").setAttribute("aria-label", t("Switch to English", "切换中文"));
    if (bank) {
      const all = t("全部", "All");
      const populate = (key, entries) => {
        const sel = $(key);
        sel.replaceChildren(new Option(all, ""), ...entries.map(([k, v]) => new Option(v, k)));
        sel.value = filters[key];
      };
      populate("category", Object.entries(bank.categories).map(([k,v]) => [k, local(v)]));
      populate("level", Object.entries(bank.levels).map(([k,v]) => [k, local(v)]));
      populate("course", bank.courses.map(c => [c.id, local(c.title)]));
      populate("scope", [["review", t("错题重练", "Needs review")], ["new", t("未练习", "Unrated")]]);
    }
  }

  function readRatings() {
    for (const q of bank.questions) {
      try {
        const r = JSON.parse(localStorage.getItem(recordKey + q.id));
        if (r?.fingerprint === q.fingerprint && ["ok", "review"].includes(r.rating)) progress.set(q.id, r.rating);
      } catch (err) {
        if (!(err instanceof SyntaxError)) { temporary = true; break; }
      }
    }
  }
  function record(rating) {
    progress.set(active.id, rating);
    try {
      localStorage.setItem(recordKey + active.id, JSON.stringify({fingerprint: active.fingerprint, rating}));
    } catch { temporary = true; }
  }
  function matches(q) {
    const c = courses.get(q.course);
    const scope = filters.scope;
    return ["category", "level"].every(k => !filters[k] || filters[k] === c[k])
      && (!filters.course || filters.course === q.course)
      && (!scope || (scope === "new" ? !progress.has(q.id) : progress.get(q.id) === scope));
  }
  function refresh(preferred, focus = false) {
    pool = bank.questions.filter(matches);
    const index = Math.max(0, pool.indexOf(preferred));
    page = Math.floor(index / pageSize);
    choose(pool[index], focus);
  }
  function choose(q, focus = true) {
    active = q;
    revealed = followOpen = expired = false;
    deadline = mock && q ? Date.now() + duration * 1000 : null;
    render(focus);
  }
  function clearFilters() {
    Object.keys(filters).forEach(key => { filters[key] = $(key).value = ""; });
    refresh();
  }
  function startMock() {
    if (!pool.length) return;
    const items = pool.slice();
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    mock = {items: items.slice(0, pageSize), results: []};
    choose(mock.items[0]);
  }
  function finishMock() {
    mock = null;
    refresh(null, true);
  }
  function rate(rating) {
    if (!expired) record(rating);
    if (mock) {
      mock.results.push(expired ? "timeout" : rating);
      choose(mock.items[mock.results.length]);
    } else {
      const i = pool.indexOf(active);
      refresh(pool[(i + 1) % pool.length], true);
    }
  }
  function tick() {
    if (!deadline || revealed) return;
    const sec = Math.ceil((deadline - Date.now()) / 1000);
    if (sec <= 0) {
      expired = revealed = true;
      record("review");
      render();
    } else {
      $("clock").textContent = Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
      $("clock").classList.toggle("warning", sec <= 10);
    }
  }
  function answer(q, panel) {
    const section = node("section");
    section.append(node("h3", t("参考答案", "Answer guide")));
    q.answer.forEach(body => section.append(node("p", local(body))));
    const fig = node("figure");
    const flow = node("ol", undefined, "flow");
    q.diagram.nodes.forEach(step => flow.append(node("li", local(step))));
    fig.append(node("h3", local(q.diagram.title)), flow, node("figcaption", local(q.diagram.caption)));
    const pitfall = node("div", undefined, "pitfall");
    pitfall.append(node("h3", t("易错点与排查", "Common pitfall") + " · " + local(q.pitfall.symptom)), node("p", local(q.pitfall.fix)));
    const source = node("a", t("回到原课", "Open lesson") + " · Day " + q.day + " · " + local(q.title) + " ↗");
    source.href = "../learn/" + q.course + "/?lang=" + lang + "#day-" + q.day;
    source.target = "_blank";
    source.rel = "noopener";
    section.append(fig, pitfall, source);
    const actions = node("div", undefined, "actions");
    if (expired) actions.append(button(t("继续", "Continue"), () => rate("review"), "primary"));
    else actions.append(button(t("能讲清楚", "Got it"), () => rate("ok"), "primary"),
                        button(t("加入错题重练", "Needs review"), () => rate("review")));
    section.append(actions);
    panel.append(section);
  }
  const label = rating => ({
    ok: t("能讲清楚", "Got it"), review: t("需重练", "Review"), timeout: t("超时", "Timed out")
  })[rating] || t("未练习", "Unrated");
  function panel() {
    const box = $("question");
    box.replaceChildren();
    if (!active && mock) {
      const n = mock.results.filter(r => r === "ok").length;
      box.append(node("h2", t("本轮能讲清楚 ", "Self-rated as understood · ") + n + " / " + mock.items.length));
      mock.items.forEach((q,i) => box.append(node("p", label(mock.results[i]) + " · " + local(q.question))));
      box.append(button(t("结束本轮", "Finish"), finishMock, "primary"));
      return;
    }
    if (!active) {
      box.append(node("h2", t("当前筛选下没有题目", "No questions in this set")),
                 button(t(zh.reset, copy.reset), clearFilters));
      return;
    }
    const q = active, c = courses.get(q.course);
    const meta = node("div", undefined, "meta");
    meta.append(node("span", local(bank.levels[c.level])), node("span", local(c.title)), node("span", "Day " + q.day, "mono"));
    if (mock && !revealed) {
      const clock = node("strong", "", "timer");
      clock.id = "clock";
      clock.setAttribute("role", "timer");
      meta.append(clock);
    }
    box.append(meta, node("h2", local(q.question)));
    const follow = node("details");
    follow.open = revealed || followOpen;
    follow.ontoggle = () => { if (follow.isConnected) followOpen = follow.open; };
    follow.append(node("summary", t("面试官追问", "Follow-up")), node("p", local(q.followUp)));
    box.append(follow);
    if (expired) {
      const warning = node("p", t("时间到，已加入错题重练。", "Time is up. Added to review."), "warning");
      warning.setAttribute("role", "alert");
      box.append(warning);
    }
    if (revealed) return answer(q, box);
    const actions = node("div", undefined, "actions");
    actions.append(button(t("查看参考答案", "Show answer"), () => {
      tick();
      if (!expired) { revealed = true; render(true); }
    }, "primary"));
    if (!mock && pool.length > 1) actions.append(button(t("换一题", "Next question"), () => refresh(pool[(pool.indexOf(q)+1)%pool.length], true)));
    box.append(actions);
  }
  function sidebar() {
    const total = Math.ceil(pool.length / pageSize);
    $("page").textContent = (page+1) + " / " + total;
    $("back").disabled = !page;
    $("more").disabled = page + 1 >= total;
    $("list").replaceChildren();
    pool.slice(page*pageSize, (page+1)*pageSize).forEach(q => {
      const item = node("button");
      item.append(node("small", q.course + " · " + q.day + " / " + label(progress.get(q.id))), local(q.question));
      if (q === active) item.setAttribute("aria-current", "true");
      item.onclick = () => choose(q);
      $("list").append(item);
    });
  }
  function render(focus = false) {
    clearInterval(timer);
    $("notice").textContent = temporary ? t("浏览器存储不可用，记录可能只保留到本页关闭。", "Storage unavailable. Ratings may last only until this tab closes.") : "";
    $("score").replaceChildren();
    for (const [value, name] of [[bank.questions.length,t("道口述题", "Questions")], [progress.size,t("已自评", "Rated")],
      [[...progress.values()].filter(v => v === "review").length, t("待重练","To review")]]) {
      const metric = node("span", name);
      metric.prepend(node("strong", value));
      $("score").append(metric);
    }
    $("filters").hidden = !!mock;
    $("sidebar").hidden = !!mock || !pool.length;
    $("count").textContent = mock ? (active ? t("模拟面试 · ", "Mock · ") + (mock.results.length + 1) + " / " + mock.items.length : t("模拟面试完成", "Mock complete"))
      : pool.length + t(" 道可练", " matching questions");
    $("mockHint").textContent = mock ? t("查看答案即停止计时", "Revealing stops the clock")
      : t("随机 ", "Random · ") + Math.min(pageSize, pool.length) + t(" 题 · 每题 90 秒", " questions · 90s each");
    $("mock").textContent = mock ? t("退出模拟", "Exit mock") : t("开始模拟面试", "Start mock");
    $("mock").disabled = !pool.length;
    $("mock").hidden = !!mock && !active;
    $("mock").onclick = mock ? finishMock : startMock;
    panel();
    if (!$("sidebar").hidden) sidebar();
    if (deadline && !revealed) { timer = setInterval(tick, 250); tick(); }
    if (focus) {
      $("question").focus({preventScroll:true});
      $("question").scrollIntoView({block:"start"});
    }
  }
  $("language").onclick = () => {
    lang = t("en", "zh");
    try { localStorage.setItem(languageKey, JSON.stringify(lang)); } catch { temporary = true; }
    const url = new URL(location.href);
    url.searchParams.set("lang", lang);
    history.replaceState(null, "", url);
    translate();
    if (bank) render();
  };
  Object.keys(filters).forEach(key => {
    $(key).onchange = () => { filters[key] = $(key).value; refresh(); };
  });
  $("reset").onclick = clearFilters;
  $("back").onclick = () => { page--; sidebar(); };
  $("more").onclick = () => { page++; sidebar(); };
  document.addEventListener("visibilitychange", tick);
  translate();
  fetch("./questions.json").then(response => {
    if (!response.ok) throw Error("interview bank");
    return response.json();
  }).then(data => {
    bank = data;
    courses = new Map(bank.courses.map(c => [c.id, c]));
    if (!courses.has(filters.course)) filters.course = "";
    readRatings();
    translate();
    refresh();
    $("loading").hidden = true;
    $("workspace").hidden = false;
  }).catch(() => {
    $("loading").removeAttribute("data-i18n");
    $("loading").replaceChildren(node("span", "题库加载失败 · Unable to load questions "),
      button("重试 / Retry", () => location.reload()));
  });
})();
