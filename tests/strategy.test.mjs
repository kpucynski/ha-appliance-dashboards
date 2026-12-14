import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  AppliancesVentilationCard,
  HYDRAULIC_CARD,
  VENTILATION_CARD,
  estimateExhaust,
  generateDashboard,
  temperatureColor,
} from "../dist/appliance-dashboards.js";

const withHydraulicCard = async (run) => {
  globalThis.customElements = {
    get: (name) => name === HYDRAULIC_CARD,
    whenDefined: () => new Promise(() => {}),
  };
  try {
    return await run();
  } finally {
    delete globalThis.customElements;
  }
};

const drawingCard = (view) => view.sections[0].cards[0];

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
      assert.ok(section.cards.length >= 1, `empty section in ${view.path}`);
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

test("without the Hydraulic Card the heat pump page says how to install it", async () => {
  const [heatPump] = (await generateDashboard({}, fixture())).views;
  assert.equal(drawingCard(heatPump).type, "markdown");
  assert.match(drawingCard(heatPump).content, /Heat Pump Hydraulic Card/);
});

test("the Hydraulic Card gets the Aquami entities", async () => {
  const hass = fixture();
  const [heatPump] = await withHydraulicCard(async () => (await generateDashboard({}, hass)).views);
  const card = drawingCard(heatPump);
  assert.equal(card.type, `custom:${HYDRAULIC_CARD}`);
  assert.equal(card.entities.valve, "binary_sensor.aquami_3_way_valve_sv1");
  assert.equal(card.entities.flow, "sensor.aquami_total_water_outlet_temperature");
  assert.equal(card.entities.hc_pump, "binary_sensor.aquami_external_pump");
  assert.equal(card.entities.dhw_top, "sensor.aquami_hot_water_tank_temperature");
  assert.deepEqual(card.errors, ["binary_sensor.aquami_problem"]);
  for (const id of Object.values(card.entities)) assert.ok(id in hass.entities, id);
  for (const id of [...card.details, ...Object.values(card.tile_sources)]) assert.ok(id in hass.entities, id);
});

test("heat_pump_card overrides options and single entities", async () => {
  const config = {
    heat_pump_card: { buffer: true, hc_type: "radiator", entities: { heater: null, room: "sensor.x" } },
  };
  const [heatPump] = await withHydraulicCard(async () => (await generateDashboard(config, fixture())).views);
  const card = drawingCard(heatPump);
  assert.equal(card.buffer, true);
  assert.equal(card.hc_type, "radiator");
  assert.equal(card.entities.heater, null);
  assert.equal(card.entities.room, "sensor.x");
  assert.equal(card.entities.valve, "binary_sensor.aquami_3_way_valve_sv1");
});

test("the ventilation drawing gets AirPack4 and HomEvap entities", async () => {
  const hass = fixture();
  const [, ventilation] = (await generateDashboard({}, hass)).views;
  const card = drawingCard(ventilation);
  assert.equal(card.type, `custom:${VENTILATION_CARD}`);
  assert.equal(card.entities.extract, "sensor.airpack4_extract_temperature");
  assert.equal(card.entities.duct_humidity, "sensor.homevap_32_duct_humidity");
  assert.ok(Object.keys(card.entities).length >= 28);
  for (const id of Object.values(card.entities)) {
    assert.ok(id in hass.entities, id);
    assert.ok(["dev_airpack", "dev_homevap"].includes(hass.entities[id].device_id), id);
  }
});

test("exhaust air estimate and colour scale", () => {
  assert.equal(estimateExhaust({ hxIn: 0, supply: 18, extract: 22 }), 4);
  assert.equal(estimateExhaust({ hxIn: 0, supply: 18, extract: 22, supplyFlow: 200, exhaustFlow: 400 }), 13);
  assert.equal(estimateExhaust({ hxIn: 0, supply: 18, extract: 22, bypass: true }), 22);
  assert.ok(Number.isNaN(estimateExhaust({ hxIn: 0, extract: 22 })));
  assert.equal(temperatureColor(-20), "hsl(220, 75%, 50%)");
  assert.equal(temperatureColor(40), "hsl(0, 75%, 50%)");
});

test("the ventilation card renders values and alarms", async () => {
  const hass = fixture();
  const [, ventilation] = (await generateDashboard({}, hass)).views;
  const { entities } = drawingCard(ventilation);
  const values = {
    outside: ["-2.5", "°C"], supply: ["19.5", "°C"], extract: ["22.0", "°C"], after_preheater: ["0.5", "°C"],
    efficiency: ["87", "%"], supply_flow: ["210", "m³/h"], exhaust_flow: ["210", "m³/h"],
    supply_intensity: ["45", "%"], fans: ["on"], bypass_damper: ["off"], error: ["on"], special_mode: ["none"],
    duct_humidity: ["41.2", "%"], room_humidity: ["44", "%"], humidifier_power: ["on"],
  };
  const states = {};
  for (const [key, id] of Object.entries(entities)) {
    const [state, unit] = values[key] ?? ["1"];
    states[key] = { entity_id: id, state, attributes: unit ? { unit_of_measurement: unit } : {} };
  }
  const card = new AppliancesVentilationCard();
  card._config = {};
  card._hass = hass;
  const html = card._html(entities, states);
  for (const expected of ["-2.5 °C", "22.0 °C", "87 %", "RH 41.2 %", "≈ 3.0 °C", "Error", 'class="blades spin"']) {
    assert.ok(html.includes(expected), expected);
  }
  assert.ok(!/undefined|NaN/.test(html));
  assert.ok(!html.includes("Bypass open"));
});
