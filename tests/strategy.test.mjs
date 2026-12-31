import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  AppliancesHeatingCurveCard,
  AppliancesParticleCard,
  AppliancesVentilationCard,
  bufferTargetHass,
  HEAT_PUMP_CARD,
  HEATING_CURVE_CARD,
  HYDRAULIC_CARD,
  heatingCurveWater,
  PARTICLE_CARD,
  pmColor,
  targetLabelEntities,
  VENTILATION_CARD,
  airQualityColor,
  windowMean,
  efficiencyColor,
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

test("all pages use only existing entities", async () => {
  const hass = fixture();
  const dashboard = await generateDashboard({}, hass);
  assert.equal(dashboard.title, "Appliances");
  assert.deepEqual(
    dashboard.views.map((view) => view.path),
    ["heat-pump", "ventilation", "air-purification"],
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

test("the AirPack4 and the Particle+ get their own tabs and drawings", async () => {
  const hass = fixture();
  const [, ventilation, purification] = (await generateDashboard({}, hass)).views;
  const devicesOf = (view) => [...new Set([...entityIds(view)].map((id) => hass.entities[id].device_id))].sort();
  assert.deepEqual(devicesOf(ventilation), ["dev_airpack", "dev_homevap", "dev_vclu"]);
  assert.deepEqual(devicesOf(purification), ["dev_particle"]);
  const purifier = purification.sections[0].cards[0];
  assert.equal(purifier.type, `custom:${PARTICLE_CARD}`);
  assert.equal(purifier.pm, "PM2.5");
  assert.equal(purifier.entities.pm_in, "sensor.particle_outdoor_pm2_5");
  assert.equal(purifier.entities.pm_out, "sensor.particle_indoor_pm2_5");
  for (const id of Object.values(purifier.entities)) {
    assert.equal(hass.entities[id].device_id, "dev_particle", id);
  }
});

test("a PM10 Particle+ shows PM10", async () => {
  const hass = fixture();
  for (const id of Object.keys(hass.entities)) if (id.includes("pm2_5")) delete hass.entities[id];
  const [, , purification] = (await generateDashboard({}, hass)).views;
  const purifier = purification.sections[0].cards[0];
  assert.equal(purifier.pm, "PM10");
  assert.equal(purifier.entities.pm_setpoint, "sensor.particle_pm10_set_point");
});

test("without a Particle+ there is no purification tab", async () => {
  const hass = fixture();
  for (const [id, entry] of Object.entries(hass.entities)) {
    if (entry.device_id === "dev_particle") delete hass.entities[id];
  }
  const dashboard = await generateDashboard({}, hass);
  assert.deepEqual(dashboard.views.map((view) => view.path), ["heat-pump", "ventilation"]);
  assert.ok(!JSON.stringify(dashboard).includes(PARTICLE_CARD));
  assert.ok(!cards(dashboard.views[1]).some((card) => card.type === "markdown"));
});

test("the purifier card renders values and PM colours", async () => {
  const hass = fixture();
  const [, , purification] = (await generateDashboard({}, hass)).views;
  const { entities, pm } = purification.sections[0].cards[0];
  const values = {
    pm_in: ["18", "µg/m³"], pm_out: ["6", "µg/m³"], pm_setpoint: ["10", "µg/m³"], prefilter: ["69", "%"],
    hepa: ["92", "%"], fan: ["40", "%"], power: ["on"], paused: ["off"], mode: ["Automatic"], warning: ["off"],
    error: ["off"], message: ["unknown"],
  };
  const states = {};
  for (const [key, id] of Object.entries(entities)) {
    const [state, unit] = values[key] ?? ["1"];
    states[key] = { entity_id: id, state, attributes: unit ? { unit_of_measurement: unit } : {} };
  }
  const card = new AppliancesParticleCard();
  card._config = { pm };
  card._hass = hass;
  const html = card._html(entities, states);
  for (const expected of ["18 µg/m³", "6 µg/m³", "In (PM2.5)", "69 %", "fan 40 %", "Automatic", 'class="blades spin"', "#dc2626"]) {
    assert.ok(html.includes(expected), expected);
  }
  assert.ok(!/undefined|NaN/.test(html));
  assert.equal(pmColor(5), "#16a34a");
  assert.equal(pmColor(15), "#84cc16");
  assert.equal(pmColor(18), "#f0e641");
  assert.equal(pmColor(90), "#ff5050");
  assert.equal(pmColor(140), "#960032");
  assert.equal(pmColor(141), "#7d2181");
  assert.equal(pmColor(45, "PM10"), "#84cc16");
  assert.equal(pmColor(46, "PM10"), "#f0e641");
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

test("gauges hide while their entity has no number", async () => {
  const [heatPump] = (await generateDashboard({}, fixture())).views;
  const cop = cards(heatPump).find(
    (card) => card.type === "gauge" && card.entity === "sensor.aquami_cop",
  );
  assert.deepEqual(cop.visibility, [
    { condition: "state", entity: "sensor.aquami_cop", state_not: ["unknown", "unavailable"] },
  ]);
  for (const view of (await generateDashboard({}, fixture())).views) {
    for (const card of cards(view).filter((c) => c.type === "gauge")) {
      assert.equal(card.visibility?.[0]?.entity, card.entity, card.entity);
    }
  }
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
  assert.equal(card.type, `custom:${HEAT_PUMP_CARD}`);
  assert.equal(card.entities.valve, "binary_sensor.aquami_3_way_valve_sv1");
  assert.equal(card.entities.flow, "sensor.aquami_total_water_outlet_temperature");
  assert.equal(card.entities.hc_pump, "binary_sensor.aquami_external_pump");
  assert.equal(card.hc_pump_name, "External pump");
  assert.equal(card.entities.circulation, "switch.grenton_dhw_circulation_pump");
  assert.equal(card.entities.power, "sensor.aquami_outdoor_unit_apparent_power");
  assert.equal(card.entities.grid, "sensor.aquami_outdoor_unit_apparent_power");
  assert.equal(card.entities.dhw_top, "sensor.aquami_hot_water_tank_temperature");
  assert.deepEqual(card.errors, ["binary_sensor.aquami_problem"]);
  for (const id of Object.values(card.entities)) assert.ok(id in hass.entities, id);
  for (const id of [...card.details, ...Object.values(card.tile_sources)]) assert.ok(id in hass.entities, id);
  assert.ok(card.tiles.some((t) => t.entity === "sensor.aquami_electricity_price_signal"));
  assert.ok(heatPump.badges.some((b) => b.entity === "sensor.aquami_electricity_price_signal"));
  assert.deepEqual(card.tiles.slice(-2), [
    { entity: "sensor.grenton_water_pressure_in", name: "Water inlet", decimals: 1 },
    { entity: "switch.grenton_water_valve", name: "Water valve" },
  ]);
});

test("buffer tank sensors show on the drawing, as tiles and in the history", async () => {
  const upper = "sensor.aquami_buffer_tank_upper_temperature";
  const lower = "sensor.aquami_buffer_tank_lower_temperature";
  const page = async (absent) => {
    const hass = fixture();
    for (const id of absent) {
      delete hass.entities[id];
      delete hass.states[id];
    }
    const [view] = await withHydraulicCard(async () => (await generateDashboard({}, hass)).views);
    const tiles = view.sections.find(({ cards: [first] }) => first.heading === "Buffer tank");
    const graph = cards(view).find((card) => card.title === "Water temperatures (24 h)");
    return {
      drawn: [drawingCard(view).entities.buffer_top, drawingCard(view).entities.buffer_bottom],
      tiles: tiles?.cards.slice(1).map((card) => card.entity),
      graph: graph.entities.map(({ entity }) => entity).filter((id) => id === upper || id === lower),
    };
  };
  assert.deepEqual(await page([]), { drawn: [upper, lower], tiles: [upper, lower], graph: [upper, lower] });
  assert.deepEqual(await page([lower]), { drawn: [upper, undefined], tiles: [upper], graph: [upper] });
  assert.deepEqual(await page([upper, lower]), { drawn: [undefined, undefined], tiles: undefined, graph: [] });
});

test("the buffer target needs a buffer on the drawing", async () => {
  const draw = async (heat_pump_card, prepare = () => {}) => {
    const hass = fixture();
    prepare(hass);
    const [view] = await withHydraulicCard(async () => (await generateDashboard({ heat_pump_card }, hass)).views);
    return drawingCard(view);
  };
  const curve = "sensor.aquami_zone_1_curve_water_target";
  const fixed = "sensor.aquami_zone_1_water_set_point";
  const setCurve = (state) => (hass) => {
    hass.states["binary_sensor.aquami_zone_1_climate_curve_active"].state = state;
  };
  assert.equal((await draw({}, setCurve("on"))).entities.buffer_target, curve);
  assert.equal((await draw({}, setCurve("off"))).entities.buffer_target, fixed);

  // The target stands once on the drawing: below the buffer, or at the circuit when there is no buffer.
  assert.ok(!("hc_setpoint" in (await draw({}, setCurve("on"))).entities));
  assert.equal((await draw({ entities: { hc_setpoint: curve } }, setCurve("on"))).entities.hc_setpoint, curve);

  const noSensor = (hass) => delete hass.entities["sensor.aquami_buffer_tank_upper_temperature"];
  const plain = await draw({}, noSensor);
  assert.equal(plain.type, `custom:${HYDRAULIC_CARD}`);
  assert.ok(!("buffer_target" in plain.entities));
  assert.ok(plain.entities.hc_setpoint);
  assert.equal((await draw({ buffer: true }, noSensor)).type, `custom:${HEAT_PUMP_CARD}`);
  for (const entities of [{ buffer_target: null }, { buffer_mode: "sensor.x" }]) {
    const card = await draw({ entities });
    assert.equal(card.type, `custom:${HYDRAULIC_CARD}`);
    assert.ok(!("buffer_target" in card.entities));
  }
});

test("a floor heating buffer has its own colour scale", async () => {
  const scale = async (heat_pump_card, temperature = "°C") => {
    const hass = { ...fixture(), config: { unit_system: { temperature } } };
    const [view] = await withHydraulicCard(async () => (await generateDashboard({ heat_pump_card }, hass)).views);
    return drawingCard(view).buffer_scale;
  };
  assert.deepEqual(await scale({}), [15, 40]);
  assert.deepEqual(await scale({}, "°F"), [59, 104]);
  assert.deepEqual(await scale({ buffer_scale: [20, 45] }), [20, 45]);
  assert.equal(await scale({ hc_type: "radiator" }), undefined);
});

test("the buffer target reads like the hot water target", () => {
  const hass = {
    locale: { language: "pl" },
    states: { "sensor.t": { state: "33", attributes: { unit_of_measurement: "°C" } } },
  };
  const first = bufferTargetHass(hass, "sensor.t", "Cel");
  assert.equal(first.hass.states[first.label.entity_id].state, "Cel 33 °C");
  assert.equal(Object.keys(hass.states).length, 1);
  assert.equal(bufferTargetHass(hass, "sensor.t", "Cel", first.label).label, first.label);
  hass.states["sensor.t"].state = "unavailable";
  assert.equal(bufferTargetHass(hass, "sensor.t", "Cel", first.label).label.state, " ");
});

test("Grenton sensors come from the vCLU and can be overridden", async () => {
  const config = { grenton: { voc: null, water_pressure: "sensor.my_pressure" } };
  const [heatPump, ventilation] = await withHydraulicCard(async () => (await generateDashboard(config, fixture())).views);
  const { entities } = drawingCard(ventilation);
  assert.equal(entities.co2, "sensor.grenton_extract_co2");
  assert.ok(!("voc" in entities));
  assert.equal(drawingCard(heatPump).tiles.at(-2).entity, "sensor.my_pressure");
  assert.ok(entityIds(heatPump).has("switch.grenton_water_valve"));
  assert.ok(entityIds(heatPump).has("switch.grenton_dhw_circulation_pump"));
});

test("the water valve is Water_Valve first, then Zawor_Wody", async () => {
  const { grentonEntities } = await import("../dist/appliance-dashboards.js");
  const hass = fixture();
  const alias = "valve.grenton_clu_main_zawor_wody";
  hass.entities[alias] = { device_id: "dev_vclu", entity_id: alias, platform: "switch_as_x" };
  hass.states[alias] = { attributes: { friendly_name: "Grenton Zawor_Wody" }, entity_id: alias, state: "open" };
  assert.equal(grentonEntities(hass).water_valve, "switch.grenton_water_valve");
  const [heatPump] = (await generateDashboard({}, hass)).views;
  assert.ok(!entityIds(heatPump).has(alias));
  delete hass.entities["switch.grenton_water_valve"];
  delete hass.states["switch.grenton_water_valve"];
  assert.equal(grentonEntities(hass).water_valve, alias);
});

const floorSection = (view) =>
  view.sections.find((section) => section.cards[0]?.heading === "Floor heating circuits");

const withCircuits = () => {
  const hass = fixture();
  const add = (id, friendly, platform = "mqtt") => {
    hass.entities[id] = { device_id: "dev_vclu", entity_id: id, platform };
    hass.states[id] = { attributes: { friendly_name: friendly }, entity_id: id, state: "on" };
  };
  add("binary_sensor.grenton_hf_living_room", "Grenton HF_Living_Room");
  add("binary_sensor.grenton_hf_bathroom_ground_floor", "Grenton HF_Bathroom_Ground_Floor");
  add("binary_sensor.grenton_hf_kitchen", "Grenton HF_Kitchen");
  // CO_<room>, the Polish abbreviation.
  add("switch.virtual_clu_co_bedroom", "Virtual CLU CO_Bedroom");
  add("switch.other_hf_ignored", "Not Grenton", "demo");
  return hass;
};

test("floor heating circuits come from the Grenton HF_ (and older CO_) outputs", async () => {
  const hass = withCircuits();
  const [heatPump] = (await generateDashboard({}, hass)).views;
  const section = floorSection(heatPump);
  const tiles = section.cards.filter((card) => card.type === "tile");
  assert.deepEqual(
    tiles.map((card) => [card.entity, card.name]),
    [
      ["binary_sensor.grenton_hf_bathroom_ground_floor", "Bathroom Ground Floor"],
      ["switch.virtual_clu_co_bedroom", "Bedroom"],
      ["binary_sensor.grenton_hf_kitchen", "Kitchen"],
      ["binary_sensor.grenton_hf_living_room", "Living Room"],
    ],
  );
  const graph = section.cards.find((card) => card.type === "history-graph");
  assert.equal(graph.entities.length, 4);
  assert.ok(!entityIds(heatPump).has("switch.other_hf_ignored"));
  assert.equal(floorSection((await generateDashboard({}, fixture())).views[0]), undefined);
});

test("floor heating circuits can be listed or hidden", async () => {
  const hass = withCircuits();
  const listed = (await generateDashboard({ grenton: { floor_heating: { "binary_sensor.grenton_hf_living_room": "Living room" } } }, hass)).views[0];
  const tiles = floorSection(listed).cards.filter((card) => card.type === "tile");
  assert.deepEqual(tiles.map((card) => card.name), ["Living room"]);
  const hidden = (await generateDashboard({ grenton: { floor_heating: null } }, hass)).views[0];
  assert.equal(floorSection(hidden), undefined);
});

const sectionNamed = (view, title) => view.sections.find((section) => section.cards[0]?.heading === title);

const withThermostats = () => {
  const hass = fixture();
  const add = (id, friendly, platform = "mqtt", attributes = {}) => {
    hass.entities[id] = { device_id: "dev_vclu", entity_id: id, platform };
    hass.states[id] = {
      attributes: { friendly_name: friendly, current_temperature: 22.4, temperature: 23, ...attributes },
      entity_id: id,
      state: "heat",
    };
  };
  add("climate.virtual_clu_th_kitchen", "Virtual CLU TH_Kitchen");
  add("climate.virtual_clu_th_bathroom_first_floor", "Virtual CLU TH_Bathroom_First_Floor");
  add("climate.living_room_ac", "Living room AC", "rotenso");
  add("switch.virtual_clu_th_not_climate", "TH_Not_Climate");
  return hass;
};

test("room thermostats come from the Grenton TH_ climate entities", async () => {
  const [heatPump] = (await generateDashboard({}, withThermostats())).views;
  const tiles = sectionNamed(heatPump, "Room thermostats").cards.filter((card) => card.type === "tile");
  assert.deepEqual(
    tiles.map((card) => [card.entity, card.name]),
    [
      ["climate.virtual_clu_th_bathroom_first_floor", "Bathroom First Floor"],
      ["climate.virtual_clu_th_kitchen", "Kitchen"],
    ],
  );
  assert.deepEqual(tiles[0].state_content, ["current_temperature", "temperature"]);
  assert.equal(sectionNamed((await generateDashboard({}, fixture())).views[0], "Room thermostats"), undefined);
});

test("room thermostats can be listed or hidden", async () => {
  const hass = withThermostats();
  const config = { grenton: { thermostats: ["climate.virtual_clu_th_kitchen"] } };
  const tiles = sectionNamed((await generateDashboard(config, hass)).views[0], "Room thermostats").cards.filter(
    (card) => card.type === "tile",
  );
  assert.deepEqual(tiles.map((card) => card.name), ["Kitchen"]);
  const hidden = (await generateDashboard({ grenton: { thermostats: null } }, hass)).views[0];
  assert.equal(sectionNamed(hidden, "Room thermostats"), undefined);
});

test("DHW circulation pump matches binary_sensor and alternate object names", async () => {
  const { findGrenton, grentonEntities } = await import("../dist/appliance-dashboards.js");
  const base = fixture();
  assert.equal(
    findGrenton(base, "DHW_Circulation_Pump", ["switch", "binary_sensor"]),
    "switch.grenton_dhw_circulation_pump",
  );
  const alt = structuredClone(base);
  alt.entities["binary_sensor.grenton_clu_main_dhw_pump"] = {
    device_id: "dev_vclu",
    entity_id: "binary_sensor.grenton_clu_main_dhw_pump",
    platform: "mqtt",
  };
  alt.states["binary_sensor.grenton_clu_main_dhw_pump"] = {
    attributes: {},
    entity_id: "binary_sensor.grenton_clu_main_dhw_pump",
    state: "off",
  };
  delete alt.entities["switch.grenton_dhw_circulation_pump"];
  delete alt.states["switch.grenton_dhw_circulation_pump"];
  assert.equal(
    grentonEntities(alt).dhw_circulation_pump,
    "binary_sensor.grenton_clu_main_dhw_pump",
  );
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
  assert.equal(card.entities.dhw_heater, "binary_sensor.aquami_tank_heater");
});

test("the ventilation drawing gets AirPack4 and HomEvap entities", async () => {
  const hass = fixture();
  const [, ventilation] = (await generateDashboard({}, hass)).views;
  const card = drawingCard(ventilation);
  assert.equal(card.type, `custom:${VENTILATION_CARD}`);
  assert.equal(card.entities.extract, "sensor.airpack4_extract_temperature");
  assert.equal(card.entities.duct_humidity, "sensor.homevap_32_duct_humidity");
  assert.equal(card.entities.co2, "sensor.grenton_extract_co2");
  assert.equal(card.entities.voc, "sensor.grenton_extract_voc");
  assert.ok(Object.keys(card.entities).length >= 30);
  for (const id of Object.values(card.entities)) {
    assert.ok(id in hass.entities, id);
    assert.ok(["dev_airpack", "dev_homevap", "dev_vclu"].includes(hass.entities[id].device_id), id);
  }
});

test("exhaust air estimate and colour scale", () => {
  assert.equal(estimateExhaust({ hxIn: 0, supply: 18, extract: 22 }), 4);
  assert.equal(estimateExhaust({ hxIn: 0, supply: 18, extract: 22, supplyFlow: 200, exhaustFlow: 400 }), 13);
  assert.equal(estimateExhaust({ hxIn: 0, supply: 18, extract: 22, bypass: true }), 22);
  assert.ok(Number.isNaN(estimateExhaust({ hxIn: 0, extract: 22 })));
  assert.equal(temperatureColor(-20), "hsl(220, 75%, 50%)");
  assert.equal(temperatureColor(40), "hsl(0, 75%, 50%)");
  assert.equal(efficiencyColor(80), "#16a34a");
  assert.equal(efficiencyColor(79), "#f59e0b");
  assert.equal(efficiencyColor(59), "#dc2626");
  assert.ok(efficiencyColor(NaN).startsWith("var("));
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
    co2: ["652.4"], voc: ["900.0"],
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
  for (const expected of [
    "-2.5 °C", "22.0 °C", "87 %", "RH 41.2 %", "≈ 3.0 °C", "Error", 'class="blades spin"',
    "CO₂ 652 ppm", "VOC 900 ppb", 'fill="#16a34a"', 'fill="#f59e0b"',
  ]) {
    assert.ok(html.includes(expected), expected);
  }
  assert.ok(!/undefined|NaN/.test(html));
  assert.ok(!html.includes("Bypass open"));
  // Along the air: intake filter, FPX pre-heater, fan (left to right); extract filter, fan (right to left).
  const x = (pattern) => [...html.matchAll(pattern)].map((match) => Number(match[1]));
  const [supplyFilter, extractFilter] = x(/class="track" x="(\d+)" y="83"/g);
  const [heater] = x(/class="heater[^"]*" x="(\d+)"/g);
  const [supplyFan, extractFan] = x(/class="fan" cx="(\d+)"/g);
  assert.ok(supplyFilter < heater && heater < supplyFan);
  assert.ok(extractFan < extractFilter);
  // The FPX pre-heater shows the unit's anti-freeze flag, whatever the temperatures are.
  const withFlag = (state) =>
    card._html(entities, { ...states, antifreeze: { entity_id: entities.antifreeze, state, attributes: {} } });
  assert.ok(entities.antifreeze);
  assert.ok(withFlag("on").includes('class="heater on"') && withFlag("on").includes(">FPX on<"));
  assert.ok(withFlag("off").includes('class="heater"') && withFlag("off").includes(">FPX off<"));
  assert.ok(withFlag("unavailable").includes('class="heater"') && withFlag("unavailable").includes(">FPX<"));
});

test("extract air quality colours", () => {
  assert.equal(airQualityColor(800, "co2"), "#16a34a");
  assert.equal(airQualityColor(1000, "co2"), "#84cc16");
  assert.equal(airQualityColor(1400, "co2"), "#f59e0b");
  assert.equal(airQualityColor(1401, "co2"), "#dc2626");
  assert.equal(airQualityColor(220, "voc"), "#16a34a");
  assert.equal(airQualityColor(661, "voc"), "#f59e0b");
  assert.equal(airQualityColor(2201, "voc"), "#dc2626");
  assert.ok(airQualityColor(NaN, "co2").startsWith("var("));
});

test("CO2 and VOC show the mean of the last minute, refreshed once a minute", () => {
  assert.equal(windowMean([{ t: 0, value: 600 }, { t: 30000, value: 900 }], 60000), 750);
  assert.equal(windowMean([{ t: 0, value: 600 }, { t: 90000, value: 900 }], 105000), 675);
  assert.equal(windowMean([{ t: 0, value: 600 }], 0), 600);
  assert.ok(Number.isNaN(windowMean([], 0)));
  const card = new AppliancesVentilationCard();
  const reading = (state) => ({ entity_id: "sensor.co2", state, attributes: {} });
  assert.equal(card._averagedState("co2", reading("600"), 0).state, "600");
  assert.equal(card._averagedState("co2", reading("900"), 30000).state, "600");
  card._shown = null;
  assert.equal(card._averagedState("co2", reading("900"), 60000).state, "750");
});

const heatingCurveCards = (view) => cards(view).filter((card) => card.type === `custom:${HEATING_CURVE_CARD}`);

// Values read from an Aquami Split: 33 °C is what the unit itself calculates at 1 °C outdoors.
const curveHtml = async (changes = {}, drop = []) => {
  const hass = fixture();
  const [heatPump] = (await generateDashboard({}, hass)).views;
  const { entities: all } = heatingCurveCards(heatPump)[0];
  const entities = Object.fromEntries(Object.entries(all).filter(([key]) => !drop.includes(key)));
  const values = {
    outdoor: "1", target: "33", setpoint: "35", curve: "9", active: "on", mode: "heating", mode_setting: "heat",
    cold_outdoor: "-10", cold_water: "35", warm_outdoor: "10", warm_water: "31", outdoor_min: "-25", outdoor_max: "25",
    ...changes,
  };
  const plain = ["curve", "active", "mode", "mode_setting"];
  const states = Object.fromEntries(
    Object.entries(entities).map(([key, id]) => [
      key,
      { entity_id: id, state: values[key], attributes: plain.includes(key) ? {} : { unit_of_measurement: "°C" } },
    ]),
  );
  const card = new AppliancesHeatingCurveCard();
  card._config = {};
  card._hass = hass;
  const html = card._html(entities, states);
  assert.ok(!/undefined|NaN|Infinity/.test(html));
  return html;
};

test("each zone gets a heating curve with the Aquami entities", async () => {
  const hass = fixture();
  const [heatPump] = (await generateDashboard({ heating_curve_card: { title: "Krzywa" } }, hass)).views;
  const [zone1, zone2, ...rest] = heatingCurveCards(heatPump);
  assert.equal(rest.length, 0);
  assert.equal(zone1.title, "Krzywa");
  assert.equal(Object.keys(zone1.entities).length, 13);
  assert.equal(zone1.entities.target, "sensor.aquami_zone_1_curve_water_target");
  assert.equal(zone2.entities.target, "sensor.aquami_zone_2_curve_water_target");
  assert.equal(zone2.entities.cold_water, zone1.entities.cold_water);
  for (const id of Object.keys(hass.entities)) if (id.includes("aquami_zone_2")) delete hass.entities[id];
  assert.equal(heatingCurveCards((await generateDashboard({}, hass)).views[0]).length, 1);
});

test("curve 9 is a line between its points and level outside them", () => {
  const points = { coldOutdoor: -10, coldWater: 35, warmOutdoor: 10, warmWater: 31 };
  assert.equal(Math.round(heatingCurveWater(points, 1)), 33);
  assert.equal(heatingCurveWater(points, 0), 33);
  assert.equal(heatingCurveWater(points, -25), 35);
  assert.equal(heatingCurveWater(points, 20), 31);
  assert.equal(heatingCurveWater({ ...points, coldOutdoor: 10, warmOutdoor: -10 }, -25), 35);
  assert.ok(Number.isNaN(heatingCurveWater({ ...points, coldWater: NaN }, 0)));
});

test("the heating curve shows all parameters and the value in use", async () => {
  const html = await curveHtml();
  for (const expected of [
    'class="curve-line"', "Now: water 33 °C at 1 °C outdoors", "now, 1 °C outdoors", "Curve 9", "In use",
    "Cold point, outdoor</span><b>-10 °C", "Cold point, water</span><b>35 °C",
    "Warm point, outdoor</span><b>10 °C", "Warm point, water</span><b>31 °C",
    "Fixed water set point</span><b>35 °C", "(min. outdoor)</span><b>-25 °C", "(max. outdoor)</span><b>25 °C",
  ]) {
    assert.ok(html.includes(expected), expected);
  }
  assert.ok(!html.includes('class="note"'));
});

test("the heating curve says when it is off, cooling, a preset or not readable", async () => {
  const off = await curveHtml({ active: "off" });
  assert.ok(off.includes("Now: water 35 °C") && off.includes("curve-line off") && off.includes("The curve is off"));
  const cooling = await curveHtml({ mode_setting: "cool" });
  assert.ok(cooling.includes("curve-line off") && cooling.includes("set to cooling") && !cooling.includes("Now:"));
  const preset = await curveHtml({ curve: "4" });
  assert.ok(preset.includes("Now: water 33 °C") && preset.includes("Curve 4 is a preset"));
  assert.ok(!preset.includes('class="curve-line') && !preset.includes("Cold point"));
  const disabled = await curveHtml({}, ["cold_outdoor", "cold_water", "warm_outdoor", "warm_water"]);
  assert.ok(disabled.includes("Now: water 33 °C") && disabled.includes("enable the four"));
  const unavailable = await curveHtml({ outdoor: "unavailable", target: "unavailable", cold_water: "unavailable" });
  assert.ok(!unavailable.includes("<svg"));
});

test("a click on a tank target opens the target, not the tank temperature", () => {
  assert.deepEqual(targetLabelEntities({ dhw_target: "sensor.dhw_set" }, "sensor.water_set"), {
    "t-dhw-mode": "sensor.dhw_set",
    "t-buf-mode": "sensor.water_set",
  });
  // With a hot water mode the line also shows the mode: it keeps opening the tank.
  assert.deepEqual(targetLabelEntities({ dhw_target: "sensor.dhw_set", dhw_mode: "sensor.mode" }, "sensor.water_set"), {
    "t-buf-mode": "sensor.water_set",
  });
  assert.deepEqual(targetLabelEntities({}, undefined), {});
});
