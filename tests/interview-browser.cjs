// Optional integration check after building the site. Requires Playwright and Chromium.
const {chromium} = require("playwright");
const path = require("node:path");
const assert = require("node:assert/strict");

const site = "https://jobhub.test/AIinfra-JobHub/";
const output = path.resolve(process.argv[2] || "dist");
(async () => {
  const browser = await chromium.launch({executablePath: process.env.BROWSER_PATH, headless: true});
  try {
    const errors = [];
    const context = await browser.newContext({viewport: {width:375,height:812}});
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      if (!url.href.startsWith(site)) return route.abort();
      const resource = url.pathname.slice(new URL(site).pathname.length);
      const file = path.resolve(output, resource.endsWith("/") ? resource + "index.html" : resource);
      if (!file.startsWith(output + path.sep)) return route.abort();
      return route.fulfill({path:file});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(4000);
    page.on("pageerror", e => errors.push(e.message));
    const open = async () => {
      await page.goto(site + "interview/?course=vllm&lang=zh");
      await page.waitForSelector("#question h2");
      assert.equal(await page.inputValue("#course"), "vllm");
    };
    const checkWidth = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.clock.install();
    await open();
    await checkWidth();
    const first = await page.textContent("#question h2");
    await page.locator("#question .primary").press("Enter");
    await page.waitForSelector("figure ol li");
    assert.match(await page.getAttribute("#question a","href"), /learn\/vllm\/\?lang=zh#day-1/);
    await checkWidth();
    await page.click("#question .outline");
    assert.notEqual(await page.textContent("#question h2"),first);
    await open();
    await page.selectOption("#scope","review");
    assert.equal(await page.textContent("#question h2"),first);
    await page.click("#question .primary");
    await page.click("#question .primary");
    assert(await page.isDisabled("#mock"));
    await page.click("#reset");
    await page.selectOption("#category","cache");
    await page.selectOption("#level","advanced");
    assert.match(await page.textContent("#count"),/^10 /);
    await page.click("#mock");
    const seen = new Set();
    await page.clock.fastForward(20000);
    await page.click("#language");
    assert.match(await page.textContent("#mock"), /Exit/);
    await page.clock.fastForward(71000);
    await page.waitForSelector("#question [role=alert]");
    seen.add(await page.textContent("#question h2"));
    await checkWidth();
    await page.click("#question .primary");
    await page.setViewportSize({width:1280,height:850});
    for (let i = 1; i < 5; i++) {
      seen.add(await page.textContent("#question h2"));
      await page.click("#question .primary");
      await checkWidth();
      await page.click("#question .primary");
    }
    assert.equal(seen.size,5);
    assert.match(await page.textContent("#question h2"), /4 \/ 5/);
    await page.click("#question .primary");
    await page.selectOption("#scope","review");
    assert.match(await page.textContent("#count"),/^1 /);
    await page.addInitScript(() => Object.defineProperty(window, "localStorage", {
      get() { throw new Error("storage disabled"); }
    }));
    await open();
    await page.click("#question .primary");
    await page.click("#question .outline");
    await page.selectOption("#scope","review");
    assert.equal(await page.textContent("#question h2"),first);
    assert(await page.textContent("#notice"));
    assert.deepEqual(errors, []);
    console.log("Interview browser checks passed");
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode=1; });
