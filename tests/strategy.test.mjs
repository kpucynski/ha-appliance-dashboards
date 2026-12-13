import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { generateDashboard } from "../dist/appliance-dashboards.js";

const fixture = () =>
  JSON.parse(readFileSync(new URL("./fixtures/hass.json", import.meta.url), "utf8"));

const entityIds = (node, found = new Set()) => {
  if (Array.isArray(node)) node.forEach((item) => entityIds(item, found));
  else if (node && typeof node === "object") {
    if (typeof node.entity === "string") found.add(node.entity);
    Object.values(node).forEach((value) => entityIds(value, found));
  }
  return found;
};

const cards = (view) => view.sections.flatMap((section) => section.cards);

test("both pages use only existing entities", async () => {
  const hass = fixture();
  const dashboard = await generateDashboard({}, hass);
  assert.equal(dashboard.title, "Appliances");
  assert.deepEqual(
    dashboard.views.map((view) => view.path),
    ["heat-pump", "ventilation"],
  );
  const used = entityIds(dashboard);
  assert.ok(used.size > 80, `only ${used.size} entities used`);
  for (const id of used) assert.ok(id in hass.entities, `${id} does not exist`);
});

test("no empty cards or sections", async () => {
  const dashboard = await generateDashboard({}, fixture());
  for (const view of dashboard.views) {
    for (const section of view.sections) {
      assert.ok(section.cards.length > 1, `empty section in ${view.path}`);
      for (const card of section.cards) assert.equal(typeof card, "object", JSON.stringify(card));
    }
  }
});

test("ventilation uses the AirPack4, not the Particle+", async () => {
  const hass = fixture();
  const [, ventilation] = (await generateDashboard({}, hass)).views;
  const devices = new Set(
    [...entityIds(ventilation)].map((id) => hass.entities[id].device_id),
  );
  assert.deepEqual([...devices].sort(), ["dev_airpack", "dev_homevap"]);
});

test("renamed entity IDs are still found", async () => {
  const hass = fixture();
  for (const id of Object.keys(hass.entities)) {
    const renamed = `${id.split(".")[0]}.renamed_${id.split(".")[1]}`;
    hass.entities[renamed] = { ...hass.entities[id], entity_id: renamed };
    hass.states[renamed] = { ...hass.states[id], entity_id: renamed };
    delete hass.entities[id];
    delete hass.states[id];
  }
  const used = entityIds(await generateDashboard({}, hass));
  assert.ok(used.size > 80);
  for (const id of used) assert.ok(id.includes(".renamed_"), id);
});

test("a missing integration shows how to install it", async () => {
  const hass = fixture();
  for (const [id, entry] of Object.entries(hass.entities)) {
    if (entry.platform === "homevap") delete hass.entities[id];
  }
  const [, ventilation] = (await generateDashboard({ title: "House" }, hass)).views;
  const note = cards(ventilation).find((card) => card.type === "markdown");
  assert.match(note.content, /ha-homevap/);
  assert.ok(cards(ventilation).some((card) => card.entity?.startsWith("sensor.airpack4_")));
});

test("missing entities drop their cards", async () => {
  const hass = fixture();
  delete hass.entities["sensor.aquami_cop"];
  const [heatPump] = (await generateDashboard({}, hass)).views;
  assert.ok(!entityIds(heatPump).has("sensor.aquami_cop"));
  assert.ok(!heatPump.badges.some((badge) => badge.entity === undefined));
});
