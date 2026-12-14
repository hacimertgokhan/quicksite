import { chromium, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "chrome",
});
const page = await browser.newPage({ viewport: { width: 1360, height: 850 } });
page.setDefaultTimeout(5000);
const root = "http://localhost:" + (process.env.PORT || 8787);
const slug = "ui-" + randomUUID().slice(0, 8);
const host = slug + ".localhost";
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const button = (name) =>
  page.getByRole("button", { name, exact: true }).click();
async function shot(name) {
  if (process.env.SCREENSHOTS)
    await page.screenshot({
      path: process.env.SCREENSHOTS + "/" + name + ".png",
      fullPage: true,
    });
}
try {
  await page.goto(root);
  await page.getByText("Continue").waitFor();
  await page.evaluate(() => document.fonts.ready);
  await shot("login");
  await page.getByLabel("Access token").fill(process.env.QUICKSITE_TOKEN);
  await button("Continue");
  await page.getByText("Quick publish").waitFor();
  await page.waitForTimeout(350);
  await shot("sites");
  await button("New site");
  await page.getByLabel("Subdomain").fill(slug);
  await page.getByLabel("index.html").fill("<h1>Launch</h1>");
  await shot("publish");
  await button("Publish");
  await page.getByText(host, { exact: true }).first().waitFor();
  const result = await page.request.get(root, { headers: { Host: host } });
  expect(await result.text()).toContain("Launch");
  const release = page
    .locator(".rows .row")
    .filter({ hasText: host })
    .getByRole("button");
  await release.click();
  await button("Replace site");
  await page.getByRole("combobox", { name: "Source" }).click();
  await page.getByRole("option", { name: "Privacy policy" }).click();
  await page.getByLabel("App name").fill("Example");
  await page.getByLabel("Your approved policy").fill("Our notice <test>");
  await button("Publish");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  const policy = await page.request.get(root, { headers: { Host: host } });
  expect(await policy.text()).toContain("Our notice &lt;test&gt;");
  await release.click();
  await button("Replace site");
  await page.getByRole("combobox", { name: "Source" }).click();
  await page.getByRole("option", { name: "Build folder" }).click();
  await page.getByLabel("Output folder").setInputFiles("dist");
  await button("Publish");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  const build = await page.request.get(root, { headers: { Host: host } });
  expect(await build.text()).toContain("/assets/");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("mobile");
  await button("MCP");
  await page.getByText("Try a prompt").waitFor();
  await button("Domains");
  await page.getByRole("heading", { name: "Domains" }).waitFor();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  expect(errors).toEqual([]);
  console.log(
    "Panel sign-in, site creation, domain routing and mobile navigation passed",
  );
} finally {
  const api = async (name, data) =>
    page.request.post(root + "/api/" + name, {
      data,
      headers: { Authorization: "Bearer " + process.env.QUICKSITE_TOKEN },
    });
  const list = await (await api("list_sites", {})).json();
  for (const site of list)
    if (site.host === host) await api("delete_site", site);
  await browser.close();
}
