"use strict";
const Workshop = (() => {
  function read(key, fallback) {
    try { return JSON.parse(localStorage.getItem("infra-commons:" + key)) ?? fallback; }
    catch { return fallback; }
  }
  const query = new URLSearchParams(location.search);
  const lang = (["zh","en"].includes(query.get("lang")) ? query.get("lang") : read("language", "zh")) === "en" ? "en" : "zh";
  const t = (zh, en) => lang === "en" ? en : zh;
  const pick = pair => pair[lang];
  const h = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const $ = id => document.getElementById(id);
  const root = $("work-content");
  function href(path, args = {}, hash = "") {
    const url = new URL(path, location.href);
    url.searchParams.set("lang", lang);
    for (const [key, val] of Object.entries(args)) if (val) url.searchParams.set(key, val);
    if (hash) url.hash = hash;
    return h(url.href);
  }
  async function data(path) {
    const res = await fetch(path, {cache:"no-cache", credentials:"omit"});
    if (!res.ok) throw new Error("Unavailable: " + path);
    return res.json();
  }
  function failed(error) {
    console.error(error);
    root.innerHTML = `<p role="alert">${t("内容暂时无法加载。","Content unavailable.")} <a class="text-link" href="${h(location.href)}">${t("重试","Retry")} ↗</a></p>`;
  }
  document.documentElement.lang = t("zh-CN","en");
  if (lang === "en") {
    document.querySelectorAll("[data-en]").forEach(el => {el.textContent = el.dataset.en;});
    document.title = document.querySelector("h1").textContent + " · AI Infra JobHub";
  }
  document.querySelectorAll('a[href^="../"]').forEach(a => {
    const url = new URL(a.href);
    url.searchParams.set("lang", lang);
    a.href = url.href;
  });
  const toggle = $("language-toggle");
  toggle.textContent = t("EN ↗","中文 ↗");
  toggle.setAttribute("aria-label", t("Switch to English", "切换为中文"));
  toggle.onclick = () => {
    const url = new URL(location.href);
    url.searchParams.set("lang", t("en","zh"));
    try { localStorage.setItem("infra-commons:language", JSON.stringify(t("en","zh"))); } catch {}
    location.assign(url);
  };
  return {read, query, lang, t, pick, h, $, root, href, data, failed};
})();
