// Optional end-to-end checks. Run with Playwright after python3 scripts/build.py.
const {chromium} = require("playwright");
const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const base = "https://jobhub.test/AIinfra-JobHub/";
const root = path.resolve(process.argv[2] || "dist");
const references = JSON.parse(fs.readFileSync(path.join(root,"weekly/references.json")));
(async () => {
  const browser = await chromium.launch({executablePath:process.env.BROWSER_PATH,headless:true});
  try {
    const context = await browser.newContext();
    const errors = [];
    await context.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (!url.href.startsWith(base)) return route.abort();
      const resource = url.pathname.slice(new URL(base).pathname.length);
      const file = path.resolve(root, resource + (resource === "" || resource.endsWith("/") ? "index.html" : ""));
      if (!file.startsWith(root+path.sep) || !fs.existsSync(file)) {
        errors.push(url.href);
        return route.abort();
      }
      return route.fulfill({path:file});
    });
    const p = await context.newPage();
    p.on("pageerror",e=>errors.push(e.message));
    p.on("console",m=>{ if (m.type()==="error" && !m.text().includes("Failed to load resource")) console.error(m.text()); });
    p.setDefaultTimeout(6000);
    const visit = path => p.goto(base+path);
    async function layout(label) {
      const [actual,width] = await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
      if(process.env.SCREEN_DIR) await p.screenshot({path:path.join(process.env.SCREEN_DIR,`jobhub-${label}-${width}.png`)});
      assert(actual <= width, label + " " + actual + " > " + width);
    }
    for (const width of [375,1280]) {
      await p.setViewportSize({width,height:850});
      await visit("?lang=en");
      await p.waitForSelector(".course-card");
      assert.equal(await p.locator('a[href^="./career/"]:not([data-language-link])').count(),0);
      await layout("home");
      await p.locator('header [data-i18n="navCareer"]').click();
      await p.waitForSelector("#career-role");
      assert.equal(await p.getAttribute("html","lang"),"en");
      await visit("learn/vllm/?lang=en#day-3");
      assert.match(await p.getAttribute('[data-i18n="oralPractice"]',"href"), /course=vllm&lang=en/);
      await p.click("#course-language");
      assert.match(await p.getAttribute('[data-i18n="sourceTrail"]',"href"), /project=vllm&lang=zh/);
      await p.evaluate(()=>localStorage.setItem("infra-commons:course-progress-v2",'["vllm:1","vllm:3"]'));
      await visit("map/?course=vllm&role=inference-engineer&lang=zh");
      await p.waitForSelector("#focus h2");
      assert.equal(await p.locator("#lanes .node").count(),16);
      assert.match(await p.getAttribute("#focus .primary","href"),/lang=zh#day-2/);
      await layout("map");
      await p.locator('.node[data-node="mooncake"]').click();
      assert.match(await p.innerText("#focus h2"),/Mooncake/);
      await p.click("#language-toggle");
      await p.waitForSelector("#focus h2");
      assert.equal(await p.getAttribute("html","lang"),"en");
      await p.selectOption("#map-role","platform-engineer");
      assert.equal(await p.locator(".node.core").count(),6);
      await p.locator('.node[data-node="vllm"]').click();
      await p.locator('#focus a[href*="interview"]').click();
      await p.waitForSelector("#question");
      assert.equal(await p.inputValue("#course"),"vllm");
      await visit("weekly/?lang=en&case=kv-capacity");
      await p.waitForSelector("#report");
      await layout("weekly");
      const report = {case:"kv-capacity",evidence:"synthetic-cpu-analysis",...references["kv-capacity"]};
      const check = value=>p.setInputFiles("#report-file",{name:"diagnosis.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))});
      await check({...report,result:{...report.result,fits:true}});
      await p.waitForFunction(()=>document.getElementById("check-result").innerText.includes("result.fits"));
      await check(report);
      await p.waitForFunction(()=>document.getElementById("check-result").innerText.includes("✓"));
      await p.setInputFiles("#variant-file",{name:"diagnosis.json",mimeType:"application/json",
        buffer:Buffer.from(JSON.stringify({...report,...report.variant}))});
      await p.waitForFunction(()=>document.getElementById("variant-result").innerText.includes("✓"));
      for (let i=0;i<4;i++) await p.locator("#report textarea").nth(i).fill("lab draft "+i);
      const [download] = await Promise.all([p.waitForEvent("download"),p.click("#report button")]);
      const body = fs.readFileSync(await download.path(),"utf8");
      assert(body.includes("lab draft 3") && body.includes("python3 lab.py kv-capacity"));
      await p.selectOption("#weekly-case","prefix-miss");
      await p.waitForURL("**/weekly/?case=prefix-miss*");
      await p.waitForSelector("#report");
      assert.equal(await p.locator("#report textarea").first().inputValue(),"");
      await visit("?lang=en#opportunities");
      await p.waitForSelector(".course-card");
      const card = p.locator("#jobs-list .listing-card").first();
      if (await card.count()) {
        await card.scrollIntoViewIfNeeded();
        await layout("job");
        const track = await card.locator('a[href*="applications/"]').getAttribute("href");
        await card.locator('a[href*="talent/"]').click();
        await p.waitForSelector("#matched-job");
        assert.match(await p.innerText("#matched-job"),/Shared technologies/);
        await p.click("#reset-talent");
        assert.equal(await p.isVisible("#matched-job"),false);
        await p.goto(new URL(track,base).href);
        await p.click("#fill-job");
        assert((await p.inputValue("#company")).length>0);
      }
      console.log(width,"passed");
    }
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e); process.exitCode=1;});
