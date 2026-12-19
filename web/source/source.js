"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const {trails, select, sourceURL, issuesURL, reviewed} = SourceTrails;
  const params = new URLSearchParams(location.search);
  const trail = select(params.get("project"));
  const key = "infra-commons:language";
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch {}
  const lang = ["zh", "en"].includes(params.get("lang")) ? params.get("lang") : saved === "en" ? "en" : "zh";
  const t = (zh, en) => lang === "en" ? en : zh;
  const route = (id, locale = lang) => `./?project=${id}&lang=${locale}`;
  const upstream = "https://github.com/" + trail.repo;
  const el = (tag, label, cls) => {
    const node = document.createElement(tag);
    if (label) node.textContent = label;
    if (cls) node.className = cls;
    return node;
  };
  function link(label, href, cls) {
    const a = el("a", label, cls);
    a.href = href;
    if (href.startsWith("https://")) {
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
    return a;
  }

  document.documentElement.lang = t("zh-CN", "en");
  document.title = trail.name + t(" 源码精读 · 聘枢", " source walkthrough") + " · AI Infra JobHub";
  $("skip").textContent = t("跳到源码精读", "Skip to walkthrough");
  $("brand").textContent = t("聘枢", "AI Infra JobHub");
  $("learn").textContent = t("学习库", "Learn");
  $("knowledge").textContent = t("原理知识库", "Concepts");
  $("current").textContent = t("源码精读", "Source");
  $("current").href = route(trail.id);
  $("projects").textContent = t("实战项目", "Projects");
  $("footer").textContent = t("聘枢 · AI Infra JobHub", "AI Infra JobHub");
  $("start").textContent = t("入门自查 ↗", "Check your starting point ↗");
  document.querySelectorAll("[data-local]").forEach(a => {
    const url = new URL(a.href);
    url.searchParams.set("lang", lang);
    a.href = url.href;
  });
  $("language").textContent = t("EN ↗", "中文 ↗");
  $("language").setAttribute("aria-label", t("Switch to English", "切换到中文"));
  $("language").addEventListener("click", () => {
    const next = t("en", "zh");
    try { localStorage.setItem(key, JSON.stringify(next)); } catch {}
    location.href = route(trail.id, next) + location.hash;
  });

  $("routes").setAttribute("aria-label", t("选择项目", "Choose a project"));
  for (const item of trails) {
    const a = link(item.name, route(item.id));
    if (item.id === trail.id) a.setAttribute("aria-current", "page");
    $("routes").append(a);
  }
  $("label").textContent = t("源码精读", "SOURCE WALKTHROUGH") + " / " + trail.name;
  $("title").textContent = trail.title[lang];
  $("scope").textContent = trail.scope[lang];
  $("version").append(
    link(trail.tag + " ↗", upstream + "/releases/tag/" + trail.tag, "mono"),
    link(trail.commit.slice(0, 10) + " ↗", upstream + "/tree/" + trail.commit, "mono"),
    el("span", t("源码核对 ", "Reviewed ") + reviewed)
  );
  $("sections").setAttribute("aria-label", t("本页目录", "On this page"));
  for (const [id, label] of [
    ["walkthrough", t("跟读调用链", "Trace the calls")],
    ["lab", t("无 GPU 小实验", "Try a CPU exercise")],
    ["contribute", t("参与开源贡献", "Find a contribution")]
  ]) {
    const a = link(label, "#" + id);
    a.prepend(el("span", "0" + ($("sections").childElementCount + 1), "mono"));
    $("sections").append(a);
    $(id).querySelector("h2").textContent = label;
  }

  $("guide").textContent = t("点击函数名，在 GitHub 打开固定版本的对应行。先读状态变化，再对照观察点做笔记。", "Open a function to see the exact lines at the pinned revision on GitHub. Track the changing state and note each observation.");
  trail.steps.forEach((step, i) => {
    const item = el("li");
    const marker = el("span", "0" + (i + 1), "source-marker mono");
    marker.setAttribute("aria-hidden", "true");
    const refs = el("div", "", "source-row");
    step.refs.forEach(ref => {
      const file = ref.path.split("/").pop();
      const a = link("", sourceURL(trail, ref), "source-ref");
      a.append(el("code", ref.name + " ↗"), el("small", file + " · L" + ref.start + "–" + ref.end));
      refs.append(a);
    });
    const note = el("p", "", "observation");
    note.append(el("strong", t("观察点", "Observe")), step.observe[lang]);
    item.append(marker, el("h3", step.title[lang]), el("p", step.body[lang]), refs, note);
    $("steps").append(item);
  });

  const lab = trail.lab;
  $("prompt").textContent = lab.prompt[lang];
  lab.options.forEach((option, i) => {
    const choice = el("button", option[lang], "button outline");
    choice.type = "button";
    choice.setAttribute("aria-pressed", "false");
    choice.addEventListener("click", () => {
      for (const other of $("choices").children) other.setAttribute("aria-pressed", String(other === choice));
      const correct = i === lab.answer;
      $("result").textContent = (correct ? t("答对了。", "Correct. ") : t("再想一想。", "Try again. ")) + lab.explanation[lang];
    });
    $("choices").append(choice);
  });
  const filename = "trace_" + trail.id + ".py";
  $("filename").textContent = "python3 " + filename;
  $("instructions").textContent = t("先预测，再下载脚本，在下载目录运行下方命令。仅需 Python 3，无需安装框架。这个例子只复算关键判断，不能用来测性能。", "Predict first, then download the file and run the command from your download folder. Only Python 3 is needed. This models a decision in isolation and cannot measure performance.");
  $("download").textContent = t("下载 Python 脚本 ↓", "Download Python file ↓");
  $("download").download = filename;
  $("download").href = "data:text/plain;charset=utf-8," + encodeURIComponent(lab.code + "\n");
  $("code").textContent = lab.code;
  for (const [label, value] of [
    [t("期望输出", "Expected output"), el("code", lab.expected)],
    [t("动手修改", "Change the example"), lab.change[lang]],
    [t("验收标准", "Check your work"), lab.check[lang]],
    [t("源码调试", "Debug upstream"), lab.debug[lang]]
  ]) {
    const dd = el("dd");
    dd.append(value);
    $("checks").append(el("dt", label), dd);
  }
  const probe = el("details", "", "source-probe");
  const pre = el("pre");
  pre.append(el("code", lab.probe.code));
  probe.append(
    el("summary", t("选做 · 在上游源码加一条观测记录", "Optional · Instrument the upstream source")),
    el("p", t("需要已能运行本版本的本地开发环境。只用合成输入，限制请求和轮询次数，完成后移除临时日志。", "Use a working local build of this revision with synthetic inputs. Limit requests and polling, then remove the temporary logging.")),
    link(lab.probe.ref.path + " · L" + lab.probe.ref.start + " ↗", sourceURL(trail, lab.probe.ref), "text-link"),
    el("p", lab.probe.task[lang]),
    pre
  );
  $("checks").after(probe);
  $("next").append(
    link(trail.name + t(" 第 " + trail.day + " 天", " Day " + trail.day), `../learn/${trail.id}/?lang=${lang}#day-${trail.day}`, "button primary"),
    link(t("进入实战项目 →", "Continue to project →"), `../projects/?project=${trail.project}&lang=${lang}`, "button outline")
  );

  const issue = trail.issue;
  $("issues-note").textContent = t("在 GitHub 实时查询官方仓库。入门筛选只显示仍开放、带 good first issue 标签且未指派的任务。结果为空时，可查看全部开放任务。", "Query the upstream GitHub repository live. The starter filter shows open, unassigned issues labeled good first issue. If it is empty, browse all open issues.");
  $("issues").append(
    link(t("查找入门任务 ↗", "Find starter issues ↗"), issuesURL(trail), "button primary"),
    link(t("全部开放任务 ↗", "All open issues ↗"), issuesURL(trail, false), "button outline"),
    link(t("上游贡献指南 ↗", "Contribution guide ↗"), upstream + "/blob/" + trail.commit + "/" + trail.guide, "button outline")
  );
  $("snapshot").textContent = t("核对样例", "ISSUE SNAPSHOT") + " · " + reviewed + t(" 当时开放、未指派 · ", " open, unassigned then · ") + issue.level[lang];
  $("issue-title").append(link("#" + issue.number + "  " + issue.title[lang] + " ↗", upstream + "/issues/" + issue.number));
  $("advice").textContent = issue.advice[lang];
  const states = {closed: t("已关闭", "closed"), merged: t("已合并", "merged"), open: t("开放中", "open")};
  for (const [num, state] of issue.prs) {
    $("prs").append(link("PR #" + num + " · " + states[state] + " ↗", upstream + "/pull/" + num, "text-link"));
  }
  $("before").textContent = t("未指派的任务也可能有人在做。参与前先读贡献指南，核对最新状态、评论和关联 PR，再在当前分支复现。讨论时附上版本、最小输入、预期和实际结果，隐去私有数据。", "An unassigned issue may already have volunteers. Read the contribution guide, check status, comments and linked PRs, then reproduce on the current branch. Share revision, minimal inputs, expected and actual results without private data.");
})();
