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
  await page.getByText("Welcome back").waitFor();
  await page.evaluate(() => document.fonts.ready);
  await shot("login");
  await button("First time? Use setup token");
  await page.getByLabel("Access token").fill(process.env.QUICKSITE_TOKEN);
  await button("Continue");
  await page.getByText("Quick publish").waitFor();
  await page.waitForTimeout(350);
  await shot("sites");
  await button("Collapse sidebar");
  await page.reload();
  await page.getByRole("button", { name: "Expand sidebar" }).waitFor();
  await button("Expand sidebar");
  await button("New site");
  await page.getByRole("combobox", { name: "Domain", exact: true }).click();
  await page.getByRole("option", { name: "localhost", exact: true }).click();
  await page.getByLabel("Subdomain").fill(slug);
  await page.getByLabel("index.html").fill("<h1>Launch</h1>");
  await shot("publish");
  await button("Publish");
  await page.getByRole("link", { name: host, exact: true }).waitFor();
  const result = await page.request.get(root, { headers: { Host: host } });
  expect(await result.text()).toContain("Launch");
  const release = page
    .locator(".rows .row")
    .filter({ hasText: host })
    .getByRole("button", { name: /^v[0-9]+/ });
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
  await button("Open menu");
  await page.keyboard.press("Escape");
  await button("Open menu");
  await button("MCP");
  await page.getByText("Try a prompt").waitFor();
  await button("Open menu");
  await button("Domains");
  await page.getByRole("heading", { name: "Domains" }).waitFor();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await shot("domains");
  await button("Open menu");
  await button("Traffic");
  await page.getByText(host, { exact: true }).first().waitFor();
  await page.waitForTimeout(350);
  await shot("traffic-mobile");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1360, height: 900 });
  await shot("traffic");
  await button("Domains");
  await page
    .locator(".row")
    .filter({ hasText: host })
    .getByRole("button", { name: "Edit address", exact: true })
    .click();
  await page.getByLabel("Subdomain").fill(slug + "-moved");
  await button("Save address");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  expect(
    (await page.request.get(root, { headers: { Host: host } })).status(),
  ).toBe(404);
  expect(
    (
      await page.request.get(root, {
        headers: { Host: slug + "-moved.localhost" },
      })
    ).status(),
  ).toBe(200);
  await button("Sites");
  await button("Edit address for " + slug + "-moved.localhost");
  const save = page.getByRole("button", { name: "Save address" });
  await expect(save).toBeDisabled();
  await page.getByLabel("Subdomain").fill("-bad");
  await expect(save).toBeDisabled();
  await page.getByLabel("Subdomain").fill(slug);
  await button("Save address");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.getByRole("link", { name: host, exact: true }).waitFor();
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
    if (site.host === host || site.host === slug + "-moved.localhost")
      await api("delete_site", site);
  await browser.close();
}
