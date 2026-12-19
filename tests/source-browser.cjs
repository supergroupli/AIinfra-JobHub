// Optional visual and behavior smoke test. Requires Playwright and Chromium.
const {chromium} = require("playwright");
const path = require("node:path");
const assert = require("node:assert/strict");
const model = require("../web/source/source-model.js");
const site = "https://jobhub.test/AIinfra-JobHub/";
const output = path.resolve(process.argv[2] || "dist");

(async () => {
  const browser = await chromium.launch({executablePath: process.env.BROWSER_PATH, headless: true});
  try {
    const errors = [];
    const context = await browser.newContext();
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      if (!url.href.startsWith(site)) return route.abort();
      const resource = url.pathname.slice(new URL(site).pathname.length);
      const file = path.resolve(output, resource.endsWith("/") ? resource + "index.html" : resource);
      if (!file.startsWith(output + path.sep)) return route.abort();
      return route.fulfill({path:file});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.on("pageerror", error => errors.push(error.message));
    for (const width of [375, 1280]) {
      await page.setViewportSize({width, height: 820});
      for (const trail of model.trails) {
        await page.goto(site + "source/?project=" + trail.id + "&lang=zh#walkthrough");
        for (const lang of ["zh", "en"]) {
          await page.waitForSelector("#steps li");
          assert.equal(await page.textContent("#title"), trail.title[lang]);
          assert.equal(await page.locator("#steps li").count(), trail.steps.length);
          assert.equal(await page.getAttribute("#issues a:first-child", "href"), model.issuesURL(trail));
          assert.equal(await page.getAttribute("#next a:first-child", "href"), "../learn/" + trail.id + "/?lang=" + lang + "#day-" + trail.day);
          assert.equal(await page.getAttribute("#next a:last-child", "href"), "../projects/?project=" + trail.project + "&lang=" + lang);
          assert.equal(await page.getAttribute("#routes [aria-current]", "href"), "./?project=" + trail.id + "&lang=" + lang);
          assert.equal(await page.getAttribute("#steps a", "href"), model.sourceURL(trail, trail.steps[0].refs[0]));
          await page.locator("#choices button").nth(trail.lab.answer).press("Enter");
          assert.ok((await page.textContent("#result")).includes(trail.lab.explanation[lang]));
          const script = await page.getAttribute("#download", "href");
          assert.equal(decodeURIComponent(script.split(",")[1]).trim(), trail.lab.code);
          await page.locator(".source-probe summary").press("Enter");
          assert.equal(await page.textContent(".source-probe pre"), trail.lab.probe.code);
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          if (lang === "zh") {
            await page.locator("#language").click();
            await page.waitForURL("**/?project=" + trail.id + "&lang=en#walkthrough");
          }
        }
      }
    }
    assert.deepEqual(errors, []);
    console.log("Source walkthrough smoke check passed for 3 projects, 2 languages, 2 widths.");
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
