"use strict";
const Weekly = (() => {
  const week = 7 * 86400000;
  const epoch = Date.UTC(2026,11,14);
  function schedule(cases, time = Date.now()) {
    const n = Math.floor((time - epoch) / week);
    const day = offset => new Date(epoch + (n + offset)*week).toISOString().slice(0,10);
    return {start: day(0), next:day(1), current:cases[((n % cases.length) + cases.length) % cases.length]};
  }
  // Compare only fields defined by the lab, including nested arrays of measurements.
  function compare(actual, expected, path = "result") {
    if (typeof expected === "number" && typeof actual === "number" && Number.isFinite(actual) &&
        Math.abs(actual - expected) <= 1e-10 * Math.max(1, Math.abs(expected))) return "";
    if (actual === expected) return "";
    if (!expected || typeof expected !== "object" || !actual || typeof actual !== "object" ||
        Array.isArray(actual) !== Array.isArray(expected)) return path;
    if (Array.isArray(expected) && actual.length !== expected.length) return path;
    for (const key of Object.keys(expected)) {
      const diff = compare(actual[key], expected[key], path + "." + key);
      if (diff) return diff;
    }
    return "";
  }
  function check(report, id, reference) {
    if (report?.case !== id) return "case";
    if (report.evidence !== "synthetic-cpu-analysis") return "evidence";
    if (report.input_sha256 !== reference.input_sha256) return "input";
    return compare(report.result, reference.result) || "match";
  }
  return {schedule, check};
})();

if (typeof module !== "undefined") module.exports = Weekly;
else (async () => {
  const {t, pick, h, $, root, href, query, data} = Workshop;
  const [{cases}, refs] = await Promise.all([data("../cases/cases.json"),data("./references.json")]);
  const {start, next, current} = Weekly.schedule(cases);
  const c = cases.find(item => item.id === query.get("case")) || current;
  const id = c.id;
  const {experiment, before, after} = refs[id];
  const variantCommand = "python3 lab.py " + id + " --input variant.json --out out/" + id + "-variant";
  const trackingKey = "infra-commons:weekly:v1:" + id;
  const fields = [
    [t("初步判断","Hypothesis"), t("指出可疑环节。什么结果会推翻它？","What might be failing? What would rule it out?")],
    [t("观测与证据","Observations"), t("记录环境、字段名、数值、单位和对照组。","Record the environment, fields, units, values and control.")],
    [t("独立改动","Independent test"), t("改了哪个变量？预期和实测相符吗？","Which variable did you change? Compare prediction and result.")],
    [t("局限与待评审问题","Limits and review question"), t("还不能证明什么？请读者复核一项具体结论。","What remains unknown? Ask a reviewer to check a specific claim.")]
  ];
  const pin = new URL("./",location.href);
  pin.searchParams.set("case",id);
  pin.searchParams.set("lang",Workshop.lang);
  history.replaceState(null, "", pin);
  const reviewURL = "https://github.com/supergroupli/AIinfra-JobHub/issues/new?template=04-review.yml";
  root.innerHTML = `<div class="work-bar">
      <label for="weekly-case">${t("挑战库","Challenges")} · ${cases.length}</label>
      <select id="weekly-case">${cases.map(item => `<option value="${item.id}" ${item===c?"selected":""}>${item===current?t("本周 · ","This week · "):""}${h(pick(item.title))}</option>`).join("")}</select>
      <a href="${href("./",{case:current.id})}">${t("本周题目","This week")} · ${start} ↗</a>
    </div>
    <div class="work-split weekly">
      <div class="work-card investigation">
        <div class="eyebrow">${c===current?t("本周挑战","This week"):t("自选挑战","Practice")} / ${id} · ${t("下次轮换","Next rotation")} ${next} UTC</div>
        <h2>${h(pick(c.title))}</h2><p>${h(pick(c.context))}</p>
        <h3>01 / ${t("先从日志里找线索","Look for clues")}</h3>
        <pre>${h(c.evidence.map(e => e.log).join("\n\n"))}</pre>
        <p>${t("先在报告里写下猜想，再运行脚本检查。","Write your initial explanation in the report before running the script.")}</p>
        <div class="work-actions"><a download href="../labs/diagnostics/fixtures/${id}.json">↓ ${t("原始输入 JSON","Fixture JSON")}</a>
        <a download href="../labs/diagnostics.zip">↓ ${t("完整实验包 ZIP","Complete lab ZIP")}</a></div>
        <h3>02 / ${t("在本机复现","Reproduce locally")}</h3>
        <p>${t("解压完整实验包，在含有 lab.py 的 diagnostics 目录打开终端。Windows 可把 python3 换成 py -3。","Unzip the full lab. Open a terminal in diagnostics alongside lab.py. On Windows, replace python3 with py -3.")}</p>
        <pre>${h(c.command)}</pre>
        <p>${t("选择下列文件，浏览器将在本机核对案例、输入摘要与基线结果。不会上传文件。","Select the following file to compare the case, input digest and baseline results in this browser. Files stay local.")}</p>
        <label class="verify">out/${id}/diagnosis.json<input type="file" id="report-file" accept=".json,application/json"></label>
        <p id="check-result" role="status"></p>
        <h3>03 / ${t("做一次独立验证","Change one factor")}</h3>
        <p>${h(pick(experiment))}</p>
        <p>${t("下载修改后的输入，放在 lab.py 旁并命名为 variant.json。先预测，再运行。","Download the modified input next to lab.py as variant.json. Predict the outcome, then run it.")}</p>
        <a download href="./${id}/variant.json">↓ variant.json · ${h(experiment.field)}</a>
        <pre>${h(variantCommand)}</pre>
        <label class="verify">out/${id}-variant/diagnosis.json<input type="file" id="variant-file" accept=".json,application/json"></label>
        <p id="variant-result" role="status"></p>
        <details><summary>${t("对照实验参考值","Expected change")}</summary><pre>${h(experiment.metric)}: ${h(before)} → ${h(after)}</pre></details>
        <h3>04 / ${t("开放思考","Open question")}</h3><p>${h(pick(c.challenge))}</p>
        <p class="work-note">${t("可用纸笔推导或另写代码。脚本只核对前面两组输入。","Use pen and paper or extend the code. The checker covers the two preceding inputs only.")}</p>
        <details><summary>${t("查看参考分析与回归检查","Reveal analysis and regression checks")}</summary>
          <ol>${c.investigation.map(x=>`<li>${h(pick(x))}</li>`).join("")}</ol>
          <pre>${h(c.expected)}</pre>
          <p>${h(pick(c.resolution))}</p>
          <ul>${c.regression.map(x=>`<li>${h(pick(x))}</li>`).join("")}</ul>
          <p>${h(pick(c.limits))}</p>
        </details>
        <div class="work-actions"><a href="${href("../cases/",{case:id})}">${t("分步排查","Walkthrough")} ↗</a>
          ${c.lessons.map(l => `<a href="${href("../learn/"+l.course+"/",{},"day-"+l.day)}">${l.course} · ${t("第 ","Day ")}${l.day}${t(" 天","")} ↗</a>`).join("")}</div>
      </div>
      <div><section class="work-card">
        <div class="eyebrow">FIELD NOTES / ${id}</div><h2>${t("我的诊断报告","My incident report")}</h2>
        <p class="work-note" id="save-state">${t("按题暂存在当前标签页，关闭前请下载。","Drafts stay in this tab by case. Download before closing.")}</p>
        <form id="report">${fields.map(([name,hint],i)=>`<label>${i+1} · ${name}<textarea rows="3" maxlength="5000" placeholder="${h(hint)}"></textarea></label>`).join("")}
          <button type="submit" class="button primary wide">↓ ${t("导出 Markdown 报告","Download Markdown report")}</button>
        </form>
        <p role="status" id="report-status"></p>
        <div class="work-actions"><a href="${h(pin.href)}" id="pin">${t("复制题目链接","Copy challenge link")} ↗</a>
         <a href="${reviewURL}" target="_blank" rel="noopener noreferrer">${t("申请公开评审","Request public review")} ↗</a></div>
        <p class="work-note">${t("先检查报告并自行发布脱敏版本，再把作品链接贴到 GitHub 评审表。Issue 立即公开，请勿填写简历、联系方式或内部日志。","Publish a redacted version yourself and paste its URL into the GitHub review form. Issues are immediately public. Omit CVs, personal details and private logs.")}</p>
      </section>
      <section class="work-card proof"><h3>${t("社区已复现作品","Reproduced by the community")}</h3>
        <div id="proof"></div><a href="${href("../talent/",{},"reviews")}">${t("查看评审队列","View review queue")} ↗</a>
      </section></div>
    </div>`;
  $("weekly-case").onchange = e => {
    pin.searchParams.set("case",e.target.value);
    location.assign(pin);
  };
  $("pin").onclick = async e => {
    e.preventDefault();
    try {
      await navigator.clipboard.writeText(pin.href);
      $("report-status").textContent = t("已复制题目链接，不含草稿。","Link copied without your draft.");
    } catch { $("report-status").textContent = pin.href; }
  };
  const inputs = [...$("report").querySelectorAll("textarea")];
  const unavailable = () => { $("save-state").textContent = t("浏览器暂存不可用，离开前请复制或下载。","Storage unavailable. Copy or export before leaving."); };
  try {
    const saved = JSON.parse(sessionStorage.getItem(trackingKey));
    if (Array.isArray(saved)) inputs.forEach((input,i)=>{ if (typeof saved[i]==="string") input.value = saved[i]; });
  } catch { unavailable(); }
  $("report").oninput = () => {
    try { sessionStorage.setItem(trackingKey,JSON.stringify(inputs.map(i=>i.value))); } catch { unavailable(); }
  };
  $("report").onsubmit = e => {
    e.preventDefault();
    const lines = ["# " + pick(c.title), pin.href, t("合成教学数据 · CPU 实验","Synthetic CPU exercise"), "","    " + c.command, "    " + variantCommand, "", pick(experiment)];
    fields.forEach(([title],i)=>lines.push("", "## " + title, "", ...inputs[i].value.trim().split("\n").map(s=>"    "+s)));
    const blob = new Blob([lines.join("\n")+"\n"], {type:"text/markdown;charset=utf-8"});
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "jobhub-" + id + ".md";
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    $("report-status").textContent = t("报告已生成。请检查下载内容，再决定是否公开。","Report generated. Review it before sharing.");
  };
  function verify(reference, statusId, ok) {
    return async e => {
      const file = e.target.files[0], output = $(statusId);
      output.textContent = "";
      if (!file) return;
      if (file.size > 1048576) { output.textContent = t("请选择 1 MiB 以内的结果文件。","Select an output file up to 1 MiB."); return; }
      try {
        const result = Weekly.check(JSON.parse(await file.text()),id,reference);
        if (file !== e.target.files[0]) return;
        const info = {
          input:t("输入摘要不同。请检查所选文件与目录，并使用对应的原始下载文件。","Input differs. Check the output directory and use the corresponding unmodified download."),
          case:t("案例不符，请检查输出目录。","Different case. Check the output folder."),
          evidence:t("报告来源字段不符，请选择脚本输出的 diagnosis.json。","Unexpected evidence field. Choose the generated diagnosis.json."),
          match:ok
        };
        output.textContent = info[result] || t("请重新核对字段 ","Check field ") + result;
      } catch { output.textContent = t("无法读取，请选择有效的 JSON 结果文件。","Cannot read the file. Select valid JSON output."); }
    };
  }
  $("report-file").onchange = verify(refs[id], "check-result",
    t("✓ 基线字段与参考值一致。接下来改变一个条件，验证你的解释。","✓ Baseline fields agree. Change one condition to test your explanation."));
  $("variant-file").onchange = verify(refs[id].variant, "variant-result",
    t("✓ 对照结果一致。","✓ Variant agrees. ") + experiment.metric + " · " + before + " → " + after);
  const proof = $("proof");
  try {
    const items = TalentModel.activeReviews(await data("../reviews.json")).filter(r => r.status==="reproduced");
    proof.innerHTML = items.length ? items.slice(0,3).map(r=>`<p><a href="${h(r.portfolio)}">${h(pick(r.title))} ↗</a> · ${h(r.author)} <a href="${h(r.evidence)}">${t("复现记录","Evidence")} ↗</a></p>`).join("") :
      `<p>${t("暂时没有已复现的公开作品。此处只展示经作者授权、附有复现记录且仍在展示期的项目。","No public reproductions yet. Only current, consented projects with reproduction evidence appear here.")}</p>`;
  } catch { proof.textContent = t("暂时无法加载评审结果。","Reviews unavailable."); }
})().catch(Workshop.failed);
