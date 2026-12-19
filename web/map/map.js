"use strict";

// Suggested transitions, not entry requirements. Actual requirements come from each course.
const SkillsMap = (() => {
  const lanes = [
    ["起步", "Start", ["inference-101", "foundations"]],
    ["推理引擎与缓存", "Serving & cache", ["vllm", "sglang", "lmcache", "mooncake", "dynamo"]],
    ["算子与分布式计算", "Compute & communication", ["triton", "pytorch-distributed", "nccl", "moe-systems"]],
    ["调度与部署", "Orchestration", ["ray", "kubernetes", "llm-d"]],
    ["训练与持续改进", "Training & improvement", ["post-training","rsi-infra"]]
  ];
  const nodes = {
    "inference-101": ["推理启蒙 / Intro", "serving-baseline", []],
    foundations: ["系统基础 / Systems", "serving-baseline", ["inference-101"]],
    vllm: ["vLLM","vllm-cache",["foundations"]],
    sglang: ["SGLang","sglang-workload",["foundations"]],
    lmcache: ["LMCache","vllm-cache",["vllm"]],
    mooncake: ["Mooncake","mooncake-transfer",["vllm"]],
    dynamo: ["Dynamo","llmd-control-plane",["vllm","kubernetes"]],
    triton: ["Triton","triton-kernel",["foundations"]],
    "pytorch-distributed": ["PyTorch DDP","distributed-training",["foundations"]],
    nccl: ["NCCL","distributed-training",["pytorch-distributed"]],
    "moe-systems": ["MoE","moe-routing-analysis",["triton","nccl"]],
    ray: ["Ray","ray-backpressure",["foundations"]],
    kubernetes: ["Kubernetes","kubernetes-serving",["foundations"]],
    "llm-d": ["llm-d","llmd-control-plane",["vllm","kubernetes"]],
    "post-training": ["verl + AReaL","post-training-loop",["pytorch-distributed","ray","vllm"]],
    "rsi-infra": ["RSI Infra","rsi-improvement-loop",["foundations"]]
  };
  function progress(course, saved) {
    const left = course.steps.filter(step => !saved.has(course.id + ":" + step.day));
    return {total: course.steps.length, done: course.steps.length - left.length, next: left[0] || null};
  }
  function relatedJobs(jobs, tags, today = new Date().toISOString().slice(0,10)) {
    return jobs.filter(j => j.status === "approved" && j.consent === true && j.updatedAt <= today && j.expiresAt >= today &&
      j.tags.some(tag => tags.includes(tag)));
  }
  return {lanes, nodes, progress, relatedJobs};
})();

if (typeof module !== "undefined") module.exports = SkillsMap;
else (async () => {
  const {read, query, t, pick, h, $, root, href, data} = Workshop;
  const {lanes, nodes, progress, relatedJobs} = SkillsMap;
  const [catalog, library] = await Promise.all([data("../data.json"), data("../projects/projects.json")]);
  const courses = new Map(catalog.tracks.map(c => [c.id, c]));
  const projects = new Map(library.projects.map(p => [p.id, p]));
  const paths = catalog.paths;
  const has = id => courses.has(id) && Object.hasOwn(nodes, id);
  const getRole = id => paths.find(path => path.id === id);
  let role = getRole(query.get("role"));
  let selected = has(query.get("course")) ? query.get("course") : "inference-101";
  const name = id => id === "inference-101" ? t("推理启蒙","Inference 101") : id === "foundations" ? t("系统基础","Systems") : nodes[id][0];
  function saved() {
    const items = read("course-progress-v2", []);
    return new Set(Array.isArray(items) ? items : []);
  }
  root.innerHTML = `<div class="work-bar">
      <label for="map-role">${t("我的目标","Target role")}</label>
      <select id="map-role"><option value="">${t("探索全部方向","All paths")}</option>${paths.map(p => `<option value="${h(p.id)}">${h(pick(p.title))}</option>`).join("")}</select>
      <div class="bar-meter"><strong id="map-count"></strong><progress id="map-progress" aria-label="Progress"></progress></div>
      <button class="button outline" id="continue">${t("下一节","Next lesson")} ↓</button>
    </div>
    <div class="work-split"><div><div id="lanes"></div><p class="work-note">${t("按方向标出必修和选修。节点上的进度来自本浏览器中手动勾选的课程。","Role labels show required and elective courses. Progress reflects lessons checked off in this browser.")}</p></div>
    <section id="focus" class="work-card" aria-live="polite" tabindex="-1"></section></div>`;
  function route(id, focus = false) {
    selected = id;
    const url = new URL(location.href);
    url.searchParams.set("course",id);
    history.replaceState(null, "", url);
    render();
    if (focus || matchMedia("(max-width: 880px)").matches) {
      $("focus").focus({preventScroll:true});
      $("focus").scrollIntoView({block:"start"});
    } else document.querySelector(`[data-node="${selected}"]`)?.focus({preventScroll:true});
  }
  const required = id => role?.requiredCourses.includes(id);
  const status = id => required(id) ? t("必修","Core") : role?.electiveCourses.includes(id) ? t("选修","Elective") : "";
  function nextCourse() {
    const record = saved();
    const sequence = role ? role.requiredCourses : lanes.flatMap(l => l[2]);
    return sequence.find(id => progress(courses.get(id), record).next) || sequence[0];
  }
  $("map-role").onchange = e => {
    role = getRole(e.target.value);
    selected = role ? nextCourse() : selected;
    const url = new URL(location.href);
    if (role) url.searchParams.set("role", role.id); else url.searchParams.delete("role");
    url.searchParams.set("course", selected);
    history.replaceState(null, "", url);
    render();
  };
  $("continue").onclick = () => route(nextCourse(), true);
  root.addEventListener("click", event => {
    const btn = event.target.closest("[data-node]");
    if (btn && has(btn.dataset.node)) route(btn.dataset.node, btn.closest("#focus") !== null);
  });
  function render() {
    const record = saved();
    const stats = id => progress(courses.get(id), record);
    const scope = role ? role.requiredCourses : Object.keys(nodes);
    const sum = key => scope.reduce((n,id) => n + stats(id)[key], 0);
    const done = sum("done"), total = sum("total");
    $("map-role").value = role?.id || "";
    $("map-count").textContent = (role ? t("必修","Core") : t("全部","All")) + `  ${done} / ${total}`;
    $("map-progress").max = total;
    $("map-progress").value = done;
    $("continue").textContent = done === total ? t("回顾路线 ↓","Review path ↓") : t("找下一课 ↓","Find next course ↓");
    const [_, projectId, previous] = nodes[selected];
    const after = Object.keys(nodes).filter(id => nodes[id][2].includes(selected));
    const c = courses.get(selected), p = projects.get(projectId);
    const {next, done: completed, total: count} = stats(selected);
    $("lanes").innerHTML = lanes.map(([zh,en,ids],i) => `<section class="lane"><h2><span>0${i+1}</span> ${t(zh,en)}</h2>
      <div class="nodes">${ids.map(id => {
        const {done,total} = stats(id);
        return `<button type="button" data-node="${id}" class="node ${required(id) ? "core" : ""}" aria-pressed="${id === selected}" aria-controls="focus">
          <strong>${name(id)}</strong><small>${done === total ? "✓ " : ""}${done}/${total} <b>${status(id)}</b></small>
          <span style="--progress:${100 * done/total}%" aria-hidden="true"></span></button>`;
      }).join("")}</div></section>`).join("");
    const group = (label, ids) => ids.length ? `<div class="neighbors"><span>${label}</span>${ids.map(id => `<button data-node="${id}">${name(id)} ${stats(id).next ? "↗" : "✓"}</button>`).join("")}</div>` : "";
    const tags = c.tags.filter(tag => catalog.technologies.includes(tag));
    const jobs = relatedJobs(catalog.jobs, tags);
    $("focus").innerHTML = `<div class="eyebrow">${status(selected) || t("课程","Course")} · ${completed} / ${count} ${t("已完成","completed")}</div>
      <h2>${h(pick(c.title))}</h2>
      <p>${h(pick(c.description))}</p>
      ${group(t("建议先学","Before"),previous)}
      ${group(t("后续可选","Next"),after)}
      <details><summary>${t("所需基础与设备","Prerequisites & hardware")}</summary><p>${h(pick(c.prerequisites))}</p><p>${h(pick(c.hardware))}</p></details>
      <a class="button primary wide" href="${href("../learn/"+selected+"/",{},"day-"+(next?.day || 1))}">${next ? t("第 ","Lesson ") + next.day + " · " + h(pick(next.title)) : t("回顾课程","Review course")} →</a>
      <div class="work-actions"><a href="${href("../interview/",{course:selected})}">${t("本课面试","Interview")} ↗</a>
      ${["vllm","sglang","mooncake"].includes(selected) ? `<a href="${href("../source/",{project:selected})}">${t("源码精读","Read code")} ↗</a>` : ""}
      <a href="${href("../career/",{role:role?.id})}">${t("求职路线","Career prep")} ↗</a></div>
      <hr><div class="eyebrow">${t("延伸作品","Project to build")}</div><h3><a href="${href("../projects/",{project:p.id})}">${h(pick(p.title))} ↗</a></h3>
      <p>${h(pick(p.deliverables)[0])}</p>
      ${jobs.length ? jobs.map(j => `<a class="job-match" href="${href("../", {skill:j.tags.find(tag=>tags.includes(tag))}, "opportunities")}">${h(j.title)} ↗<small>${h(j.tags.filter(tag => tags.includes(tag)).join(" · "))}</small></a>`).join("") :
        `<p class="work-note">${t("目前没有相同技术标签的岗位。","No current listings share these skills.")} <a href="${href("../",{},"opportunities")}">${t("浏览全部","All jobs")} ↗</a></p>`}
      <button class="text-button back-map">↑ ${t("返回地图","Back to map")}</button>`;
    $("focus").querySelector(".back-map").onclick = () => document.querySelector(`[data-node="${selected}"]`).focus();
  }
  render();
  window.addEventListener("pageshow", render);
  window.addEventListener("storage", e => { if (!e.key || e.key === "infra-commons:course-progress-v2") render(); });
})().catch(Workshop.failed);
