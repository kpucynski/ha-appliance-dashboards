import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  AppliancesActivityCard, activityOf, windOnWall, windReading, AppliancesFloorPlanCard, alarmStatus, floorPlanViews, inPolygon, planFloor, roomMiddle, spreadInRoom,
  AppliancesHeatingCurveCard,
  AppliancesLoadAnalysisCard,
  AppliancesParticleCard,
  AppliancesPowerMonitorCard,
  AppliancesVentilationCard,
  bufferTargetHass,
  HEAT_PUMP_CARD,
  HEATING_CURVE_CARD,
  HYDRAULIC_CARD,
  heatingCurveWater,
  LOAD_CARD,
  loadAnalysis,
  loadMeters,
  meterReadings,
  AppliancesEnergyPriceCard,
  PRICE_CARD,
  dailyEnergy,
  hourlyCost,
  hourlyPrices,
  priceEntities,
  priceOutlook,
  phaseBalance,
  phaseShifts,
  POWER_CARD,
  quarterDemand,
  supplyChecks,
  tanHistory,
  voltageUnbalance,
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
  absoluteHumidity,
  AIR_ANALYSIS_CARD,
  AIR_CARD,
  airGrade,
  airRooms,
  airSensors,
  airSummary,
  airValue,
  AppliancesAirAnalysisCard,
  AppliancesAirQualityCard,
  AppliancesSunCard,
  blindReading,
  compassPoint,
  houseBlinds,
  houseWalls,
  SUN_CARD,
  sunDay,
  sunOnWall,
  sunPosition,
  cornerHumidity,
  dewPoint,
  histogram,
  quantile,
  spread,
  stepMeans,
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
    ["heat-pump", "ventilation", "air-purification", "air-quality", "energy"],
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
  assert.deepEqual(dashboard.views.map((view) => view.path), ["heat-pump", "ventilation", "air-quality", "energy"]);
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

// --- Electrical energy ---

const METER = "sensor.hager_ecr380d_";
// The sensors the integration enables by default.
const DEFAULT_METER = ["voltage_l1", "voltage_l2", "voltage_l3", "frequency", "current_l1", "current_l2", "current_l3",
  "current_neutral", "power", "power_l1", "power_l2", "power_l3", "power_factor", "energy_import", "energy_export", "active_tariff"];
const defaultMeter = () => {
  const hass = fixture();
  for (const id of Object.keys(hass.entities)) {
    if (id.startsWith(METER) && !DEFAULT_METER.includes(id.slice(METER.length))) delete hass.entities[id];
  }
  return hass;
};
const energyPage = async (hass, config = {}) => (await generateDashboard(config, hass)).views.find((view) => view.path === "energy");
const readingsOf = async (hass) => {
  const { entities } = drawingCard(await energyPage(hass));
  return meterReadings(entities, Object.fromEntries(Object.entries(entities).map(([key, id]) => [key, hass.states[id]])));
};
const monitorHtml = async (hass, energyCard = {}) => {
  const config = drawingCard(await energyPage(hass, { energy_card: energyCard }));
  const card = new AppliancesPowerMonitorCard();
  card._hass = hass;
  card._config = config;
  return card._html(config.entities, Object.fromEntries(Object.entries(config.entities).map(([key, id]) => [key, hass.states[id]])));
};

test("the energy tab needs a Hager meter and passes its options on", async () => {
  const hass = fixture();
  const page = await energyPage(hass, {
    energy_card: { contracted_power: 14, main_fuse: 25, entities: { active_tariff: null, power: "sensor.hager_ecr380d_power_l1" } },
  });
  const [monitor, load] = [drawingCard(page), page.sections[1].cards[0]];
  assert.equal(monitor.type, `custom:${POWER_CARD}`);
  assert.equal(load.type, `custom:${LOAD_CARD}`);
  for (const card of [monitor, load]) {
    assert.equal(card.contracted_power, 14);
    assert.equal(card.entities.power, "sensor.hager_ecr380d_power_l1");
  }
  assert.equal(monitor.main_fuse, 25);
  assert.ok(!("active_tariff" in monitor.entities));
  // Only the tariff registers in use get a tile.
  const tiles = [...entityIds(page)].filter((id) => id.includes("_tariff_"));
  assert.deepEqual(tiles, ["sensor.hager_ecr380d_energy_import_tariff_1"]);
  for (const id of Object.keys(hass.entities)) if (id.startsWith(METER)) delete hass.entities[id];
  assert.equal(await energyPage(hass), undefined);
});

test("meter readings are measured where possible and calculated otherwise", async () => {
  const measured = await readingsOf(fixture());
  assert.equal(measured.calculated.size, 0);
  assert.equal(measured.total.p, 3);
  assert.equal(measured.total.q, 0.9);
  assert.ok(measured.phases.every((phase) => phase.signed));
  const calculated = await readingsOf(defaultMeter());
  assert.ok(Math.abs(calculated.total.s - 3 / 0.958) < 1e-9);
  assert.ok(Math.abs(calculated.total.q - 0.898) < 0.01);
  assert.ok(Math.abs(calculated.phases[0].s - (231 * 3.699) / 1000) < 1e-9);
  assert.ok(Math.abs(calculated.lineVoltages[0] - 401.4) < 0.1);
  assert.ok(!calculated.total.signed && calculated.calculated.has("line_voltage"));
  const kilowatts = fixture();
  kilowatts.states[`${METER}power`] = { entity_id: `${METER}power`, state: "2.5", attributes: { unit_of_measurement: "kW" } };
  assert.equal((await readingsOf(kilowatts)).total.p, 2.5);
});

test("voltage unbalance is negative over positive sequence", () => {
  assert.ok(voltageUnbalance([400, 400, 400]) < 1e-4);
  // Phasors with 230 V positive and 4.6 V negative sequence: 2 %.
  const phase = (n) => [1, -1].map((side) => (-side * n * 2 * Math.PI) / 3);
  const u = [0, 1, 2].map((n) => {
    const [a, b] = phase(n);
    return [230 * Math.cos(a) + 4.6 * Math.cos(b), 230 * Math.sin(a) + 4.6 * Math.sin(b)];
  });
  const line = [0, 1, 2].map((n) => Math.hypot(u[n][0] - u[(n + 1) % 3][0], u[n][1] - u[(n + 1) % 3][1]));
  assert.ok(Math.abs(voltageUnbalance(line) - 2) < 1e-6);
  assert.ok(Number.isNaN(voltageUnbalance([400, NaN, 400])));
  assert.ok(Number.isNaN(voltageUnbalance([])));
});

test("supply checks grade the worst phase against the limits", async () => {
  const state = (checks, id) => checks.find((check) => check.id === id)?.state;
  const hass = fixture();
  const good = supplyChecks(await readingsOf(hass), { main_fuse: 25, contracted_power: 14 });
  assert.deepEqual(good.map((check) => check.state), ["ok", "ok", "ok", "ok", "ok", "ok"]);
  assert.equal(good[0].detail, "L2");
  hass.states[`${METER}voltage_l1`].state = "254";
  hass.states[`${METER}frequency`].state = "49.52";
  hass.states[`${METER}reactive_power`].state = "2000";
  hass.states[`${METER}current_l2`].state = "26";
  const bad = supplyChecks(await readingsOf(hass), { main_fuse: 25, contracted_power: 3.2 });
  assert.equal(state(bad, "voltage"), "alarm");
  assert.equal(state(bad, "frequency"), "warn");
  assert.equal(state(bad, "tan_phi"), "warn");
  assert.equal(state(bad, "fuse"), "alarm");
  assert.equal(state(bad, "contract"), "warn");
  assert.equal(state(supplyChecks(await readingsOf(hass)), "fuse"), undefined);
  // Hardly any load: tan phi says nothing. Exporting does not use up the contracted power.
  hass.states[`${METER}power`].state = "100";
  assert.equal(state(supplyChecks(await readingsOf(hass)), "tan_phi"), "unknown");
  hass.states[`${METER}power`].state = "-9000";
  assert.equal(state(supplyChecks(await readingsOf(hass), { contracted_power: 4 }), "contract"), "ok");
});

test("the power monitor renders measured, calculated, exported and missing values", async () => {
  const html = await monitorHtml(fixture(), { main_fuse: 25, contracted_power: 14 });
  for (const expected of ["3.00<small>kW", "Importing from the grid", "Supply within limits", "21 % of 14.0 kW", "Tariff T1", "Live power", "inductive", "21°"]) {
    assert.ok(html.includes(expected), expected);
  }
  assert.ok(!/undefined|NaN|Infinity/.test(html));
  const calculated = await monitorHtml(defaultMeter());
  assert.ok(calculated.includes("≈ ") && calculated.includes("are calculated") && calculated.includes("±"));
  const exporting = fixture();
  exporting.states[`${METER}power`].state = "-2000";
  for (const n of [1, 2, 3]) exporting.states[`${METER}power_l${n}`].state = "-650";
  const exported = await monitorHtml(exporting);
  assert.ok(exported.includes("Exporting to the grid"));
  const offline = fixture();
  for (const id of Object.keys(offline.states)) if (id.startsWith(METER)) offline.states[id].state = "unavailable";
  const missing = await monitorHtml(offline);
  assert.ok(missing.includes("No data from the meter"));
  for (const page of [calculated, exported, missing]) assert.ok(!/undefined|NaN|Infinity/.test(page));
});

test("load meters follow the limits that are set", async () => {
  const readings = await readingsOf(fixture());
  const show = (options) => loadMeters(readings, options).map((meter) => [meter.key, meter.limit, meter.unit, meter.state]);
  assert.deepEqual(show({}), []);
  assert.deepEqual(show({ contracted_power: 6 }), [
    ["power_l1", 2, "kW", "ok"], ["power_l2", 2, "kW", "warn"], ["power_l3", 2, "kW", "ok"], ["power", 6, "kW", "ok"],
  ]);
  assert.deepEqual(show({ contracted_power: 2.9, main_fuse: 10 }), [
    ["current_l1", 10, "A", "ok"], ["current_l2", 10, "A", "ok"], ["current_l3", 10, "A", "ok"], ["power", 2.9, "kW", "alarm"],
  ]);
  // Exported power does not load the connection.
  assert.equal(loadMeters({ ...readings, total: { p: -5 } }, { contracted_power: 6 }).at(-1).ratio, 0);
  const html = await monitorHtml(fixture(), { contracted_power: 6 });
  assert.equal(html.match(/class="gauge"/g).length, 4);
  assert.ok(html.includes("L2</u> · 85 % of 2.0 kW") && !/undefined|NaN|Infinity/.test(html));
  assert.ok(!(await monitorHtml(fixture())).includes("Load meters"));
});

test("the live power trend joins history and live values", async () => {
  const hass = fixture();
  const card = new AppliancesPowerMonitorCard();
  const now = Date.now();
  const power = `${METER}power`;
  let request;
  hass.callWS = async (message) => {
    if (message.type === "recorder/statistics_during_period") {
      return Object.fromEntries(message.statistic_ids.map((id, n) => [id, [{ mean: n + 1 }, { mean: n + 3 }]]));
    }
    request = message;
    return { [power]: [
      { s: "1000", lu: now / 1000 - 3600 }, { s: "unavailable", lu: now / 1000 - 1800 }, { s: "2000", lu: now / 1000 - 900 },
    ] };
  };
  let html = "";
  card.shadowRoot = {};
  card._paint = (content) => { html = content; };
  card.setConfig(drawingCard(await energyPage(hass)));
  card.hass = hass;
  await new Promise((resolve) => setTimeout(resolve));
  assert.deepEqual(request.entity_ids, [power]);
  assert.deepEqual(card._trend.map((sample) => sample.value), [1000, NaN, 2000, 3000]);
  // The time offline splits the line and does not count: 30 min at 1 kW and 15 min at 2 kW.
  assert.equal(html.match(/<polyline class="duration"/g).length, 2);
  for (const expected of ["Lowest</u></span><b>1.00", "Mean</u></span><b>1.33", "Highest</u></span><b>3.00"]) assert.ok(html.includes(expected), expected);
  assert.ok(!/undefined|NaN|Infinity/.test(html));
  // Means of 2, 3 and 4 A over the day.
  assert.ok(html.includes("unbalance</u> <b>33 %") && html.includes("Over 24 hours L1 carries 1.0 A less than the mean of 3.0 A"));
});

test("phase balance is the share of each current and the largest deviation", async () => {
  const balance = phaseBalance([2, 5, 2]);
  assert.deepEqual([balance.mean, balance.worst, balance.deviation], [3, 1, 2]);
  assert.ok(Math.abs(balance.unbalance - 200 / 3) < 1e-9);
  assert.ok(Math.abs(balance.shares.reduce((a, b) => a + b) - 100) < 1e-9);
  assert.equal(phaseBalance([4, 4, 4]).unbalance, 0);
  for (const none of [[0, 0, 0], [1, NaN, 1], [5]]) assert.equal(phaseBalance(none), null);
  const html = await monitorHtml(fixture());
  assert.ok(html.includes("Phase load balance") && html.includes("Now L2 carries"));
});

test("a single-phase meter gets no phasors and no unbalance", async () => {
  const hass = fixture();
  for (const id of Object.keys(hass.entities)) if (id.startsWith(METER) && /l[23]/.test(id)) delete hass.entities[id];
  const html = await monitorHtml(hass);
  assert.ok(!html.includes("Phasor") && !html.includes("balance <") && !html.includes("unbalance") && !/undefined|NaN|Infinity/.test(html));
});

const HOUR = 3600000;
// Constant 1 kW since 40 days before 2026-10-15 10:30 in Warsaw, 3 kW from 08:00 to 08:30 on the last day.
const loadRows = (now) => {
  const first = Math.floor(now / HOUR) * HOUR;
  const hours = Array.from({ length: 40 * 24 }, (_, n) => {
    const start = first - (40 * 24 - n) * HOUR;
    return { start, end: start + HOUR, change: 1, sum: n + 1 };
  });
  const fine = Array.from({ length: 7 * 288 }, (_, n) => {
    const start = Math.floor(now / 300000) * 300000 - (7 * 288 - n) * 300000;
    const spike = start >= first - 2 * HOUR && start < first - 1.5 * HOUR;
    return { start, end: start + 300000, mean: spike ? 3 : 1 };
  });
  return {
    hourImport: hours,
    hourPower: hours.map(({ start, end }, n) => ({ start, end, max: n === hours.length - 2 ? 5 : 2 })),
    finePower: fine,
    // The first sum equals the whole register: the tail must be counted from the last full hour.
    fineImport: Array.from({ length: 6 }, (_, n) => ({
      start: first + n * 300000, end: first + (n + 1) * 300000, sum: 960 + (n + 1) / 12,
    })),
  };
};

test("load analysis counts energy, demand, peaks and load factor", () => {
  const now = Date.parse("2026-10-15T08:30:00Z");
  const data = loadAnalysis(loadRows(now), now, "Europe/Warsaw");
  assert.ok(Math.abs(data.today - 10.5) < 1e-6, String(data.today));
  assert.ok(Math.abs(data.todayChange) < 1e-6);
  assert.ok(Math.abs(data.month - (14 * 24 + 10.5)) < 1e-6);
  // Recorded since 5 September: last month is not complete, so there is nothing to compare with.
  assert.ok(Number.isNaN(data.monthChange));
  assert.equal(data.peak.kw, 3);
  assert.equal(data.peak.start, Date.parse("2026-10-15T06:00:00Z"));
  assert.equal(data.monthPeak.max, 5);
  assert.equal(data.base, 1);
  assert.ok(data.loadFactor > 33 && data.loadFactor < 37);
  assert.equal(data.heat.length, 14);
  assert.equal(data.heat.at(-1).date, "2026-10-15");
  assert.equal(data.heat.at(-1).hours[11], null);
  assert.equal(data.duration[0], 3);
  assert.ok(data.duration.length >= 7 * 96 - 2);
});

test("a quarter hour is complete with three 5-minute means", () => {
  const quarters = quarterDemand([0, 1, 2, 3].map((n) => ({ start: n * 300000, mean: n })));
  assert.deepEqual(quarters, [{ start: 0, kw: 1, complete: true }, { start: 900000, kw: 3, complete: false }]);
});

test("the load analysis renders statistics, no statistics and errors", () => {
  const card = new AppliancesLoadAnalysisCard();
  card._hass = { ...fixture(), locale: { language: "en" } };
  card._config = { contracted_power: 14 };
  const entities = card._entities();
  assert.equal(Object.keys(entities).length, 5 + 2 * (3 + 8) + 2);
  assert.ok(card._html(entities).includes("Loading"));
  const at = Date.parse("2026-10-15T08:30:00Z");
  card._data = { rows: loadRows(at), at };
  const html = card._html(entities);
  for (const expected of ["15-minute demand", "Peak 3.00", "Contracted 14.0 kW", "Load heat map", "Load duration curve", "last 7 days"]) {
    assert.ok(html.includes(expected), expected);
  }
  assert.ok(!/undefined|NaN|Infinity/.test(html));
  const exporting = loadRows(at);
  exporting.finePower = exporting.finePower.map((row) => ({ ...row, mean: -row.mean }));
  card._data = { rows: exporting, at };
  assert.ok(card._html(entities).includes("bar export") && !/undefined|NaN|Infinity/.test(card._html(entities)));
  card._data = { rows: {}, at };
  assert.ok(card._html(entities).includes("No statistics yet"));
  card._data = { error: true };
  assert.ok(card._html(entities).includes("could not be read"));
});

test("tan phi history uses reactive power, or the power factor without a sign", () => {
  const now = 100 * 24 * HOUR;
  const row = (ago, mean) => ({ start: now - ago * HOUR, end: now - (ago - 1) * HOUR, mean });
  const hourPower = [row(200, 1), row(30, 2), row(3, 4), row(2, 0.1), row(1, -1)];
  const measured = tanHistory({ hourPower, hourReactive: [row(200, 1), row(30, 1), row(3, -2), row(2, 0.1), row(1, 0.2)], hourFactor: [row(3, 1)] }, now);
  assert.ok(measured.signed);
  // The hour at 0.1 kW is not drawn but counts in the periods; exported power counts by its size.
  assert.deepEqual(measured.hours.map((hour) => hour.tan), [0.5, -0.5, 0.2]);
  assert.ok(Math.abs(measured.day - -1.7 / 5.1) < 1e-9);
  assert.ok(Math.abs(measured.week - -0.7 / 7.1) < 1e-9);
  assert.ok(Math.abs(measured.month - 0.3 / 8.1) < 1e-9);
  const estimated = tanHistory({ hourPower, hourFactor: [row(3, 0.8), row(1, -0.8)] }, now);
  assert.ok(!estimated.signed);
  assert.ok(estimated.hours.every((hour) => Math.abs(hour.tan - 0.75) < 1e-9) && estimated.hours.length === 2);
  const none = tanHistory({}, now);
  assert.ok(none.hours.length === 0 && Number.isNaN(none.day));
});

test("the tan phi panel draws both signs, and says when the sign is unknown", () => {
  const card = new AppliancesLoadAnalysisCard();
  card._hass = { ...fixture(), locale: { language: "en" } };
  card._config = {};
  const at = Date.parse("2026-10-15T08:30:00Z");
  const rows = loadRows(at);
  rows.hourPower = rows.hourPower.map((row) => ({ ...row, mean: 1 }));
  const html = (extra) => {
    card._data = { rows: { ...rows, ...extra }, at };
    return card._html(card._entities());
  };
  assert.ok(!html({}).includes("tan φ history"));
  const signed = html({ hourReactive: rows.hourPower.map((row, n) => ({ ...row, mean: n % 2 ? 0.5 : -0.3 })) });
  assert.ok(signed.includes("guide value ±0.4") && signed.includes("bar over") && signed.includes("below 0 capacitive"));
  assert.equal(signed.match(/class="limit guide"/g).length, 2);
  const unsigned = html({ hourFactor: rows.hourPower.map((row) => ({ ...row, mean: 0.95 })) });
  assert.ok(unsigned.includes("≈ 0.33") && unsigned.includes("Calculated from the power factor"));
  for (const page of [signed, unsigned]) assert.ok(!/undefined|NaN|Infinity/.test(page));
});

test("a high tan phi only warns on its own row", async () => {
  const hass = fixture();
  hass.states[`${METER}reactive_power`].state = "9000";
  const html = await monitorHtml(hass);
  assert.ok(html.includes("Supply within limits") && html.includes("Guide value") && html.includes(">High<"));
  hass.states[`${METER}reactive_power`].state = "1150";
  assert.equal(supplyChecks(await readingsOf(hass)).find((check) => check.id === "tan_phi").state, "ok");
});

test("every technical term has a short explanation", async () => {
  const card = new AppliancesLoadAnalysisCard();
  card._hass = { ...fixture(), locale: { language: "en" } };
  card._config = {};
  const at = Date.parse("2026-10-15T08:30:00Z");
  card._data = { rows: loadRows(at), at };
  const html = (await monitorHtml(fixture(), { main_fuse: 25, contracted_power: 14 })) + card._html(card._entities());
  const tips = [...html.matchAll(/class="term" data-tip="([^"]*)"/g)].map((match) => match[1]);
  assert.ok(tips.length >= 55, String(tips.length));
  for (const tip of tips) assert.ok(tip.length > 10 && tip.length <= 90 && tip !== "undefined", tip);
});

test("the shift between the phases comes from the voltages between them", async () => {
  const phases = [230, 235, 225].map((u) => ({ u }));
  const line = (a, b, degrees) => Math.sqrt(a * a + b * b - 2 * a * b * Math.cos((degrees * Math.PI) / 180));
  const lines = [line(230, 235, 118), line(235, 225, 121), line(225, 230, 121)];
  const near = (actual, expected, within) => actual.forEach((value, n) => assert.ok(Math.abs(value - expected[n]) < within, `${actual}`));
  near(phaseShifts(phases, lines), [118, 121, 121], 1e-6);
  // Readings come in steps of 0.01 V.
  const rounded = phaseShifts(phases, lines.map((value) => Number(value.toFixed(2))));
  near(rounded, [118, 121, 121], 0.02);
  assert.ok(Math.abs(rounded.reduce((a, b) => a + b) - 360) < 1e-6);
  assert.equal(phaseShifts(phases, [0, 0, 0]), null);
  assert.equal(phaseShifts(phases, [400, NaN, 400]), null);

  // Without the phase-to-phase sensors there is a hint and no made-up shift.
  const hass = fixture();
  const names = ["voltage_l1_l2", "voltage_l2_l3", "voltage_l3_l1"];
  const config = drawingCard(await energyPage(hass, {}));
  const card = new AppliancesPowerMonitorCard();
  card._hass = hass;
  card._config = config;
  const show = (volts) => {
    const entities = { ...config.entities };
    const states = Object.fromEntries(Object.entries(entities).map(([key, id]) => [key, hass.states[id]]));
    names.forEach((name, n) => {
      delete entities[name];
      if (volts) [entities[name], states[name]] = [`sensor.${name}`, { entity_id: `sensor.${name}`, state: String(volts[n]), attributes: {} }];
    });
    [230, 235, 225].forEach((u, n) => { states[`voltage_l${n + 1}`] = { ...states[`voltage_l${n + 1}`], state: String(u) }; });
    return card._html(entities, states);
  };
  const without = show();
  assert.ok(without.includes("enable the meter's sensors") && !without.includes('class="wave"'));
  const html = show(lines);
  assert.equal(html.match(/class="wave"/g).length, 3);
  for (const expected of [">118.0°<", ">121.0°<", ">−2.0°<", ">+1.0°<"]) assert.ok(html.includes(expected), expected);
  assert.ok(!/undefined|NaN|Infinity/.test(without + html));
  const odd = show([0, 0, 0]);
  assert.ok(odd.includes("do not fit together") && !/undefined|NaN|Infinity/.test(odd));
});

test("the phase and reactive energy registers are drawn per day once they are enabled", async () => {
  const now = Date.parse("2026-10-15T08:30:00Z");
  const hour = Math.floor(now / HOUR) * HOUR;
  const rows = (hours, change) => Array.from({ length: hours }, (_, n) => ({ start: hour - (hours - n) * HOUR, change }));
  const daily = {
    energy_import_l1: rows(50, 1), energy_import_l2: rows(50, 2), energy_import_l3: [...rows(50, 1), { start: hour, change: -500 }],
    energy_export_l1: rows(50, 0), reactive_energy_export: rows(50, 0.5),
  };
  // 08:00 UTC is 10:00 in Warsaw: 10 hours of today, 24 and then the 16 last hours of the first day.
  const days = dailyEnergy(daily, now, "Europe/Warsaw");
  assert.deepEqual(days.map((day) => [day.date, day.values.energy_import_l2, day.values.energy_import_l3]),
    [["2026-10-13", 32, 16], ["2026-10-14", 48, 24], ["2026-10-15", 20, 10]]);
  assert.deepEqual(dailyEnergy({}, now, "Europe/Warsaw"), []);

  const card = new AppliancesLoadAnalysisCard();
  card._hass = { ...fixture(), locale: { language: "en" } };
  card._config = {};
  card._data = { rows: loadRows(now), at: now };
  const before = card._html(card._entities());
  assert.ok(!before.includes("Energy by phase") && before.includes("Meter totals"));
  card._data = { rows: { ...loadRows(now), daily }, at: now };
  const html = card._html(card._entities());
  assert.ok(html.includes("Energy by phase") && html.includes("Reactive energy") && html.includes("kWh · 50 %"));
  // Registers that never counted stay out.
  assert.ok(!html.includes("L1 export") && !html.includes("Energy by tariff") && !/undefined|NaN|Infinity/.test(html));
  const tips = [...html.matchAll(/class="term" data-tip="([^"]*)"/g)].map((match) => match[1]);
  for (const tip of tips) assert.ok(tip.length > 10 && tip.length <= 90, tip);
});

test("the meter totals show shares and tan phi since installation", () => {
  const hass = { ...fixture(), locale: { language: "en" } };
  const set = (name, state) => { hass.states[`${METER}${name}`] = { entity_id: `${METER}${name}`, state: String(state), attributes: { unit_of_measurement: name.startsWith("reactive") ? "kvarh" : "kWh" } }; };
  const card = new AppliancesLoadAnalysisCard();
  card._hass = hass;
  card._config = {};
  const names = { energy_import_l1: "l1", energy_import_l2: "l2", energy_import_l3: "l3", energy_import_t1: "t1", energy_import_t2: "t2",
    reactive_energy_import: "qi", reactive_energy_export: "qe", energy_import: "ei" };
  card._config = { entities: Object.fromEntries(Object.entries(names).map(([key, name]) => [key, `${METER}${name}`])) };
  const values = { l1: 1000, l2: 2000, l3: 1000, t1: 3000, t2: 1000, ei: 4000 };
  for (const [name, value] of Object.entries(values)) set(name, value);
  hass.states[`${METER}qi`] = { state: "200", attributes: { unit_of_measurement: "kvarh" } };
  hass.states[`${METER}qe`] = { state: "1000", attributes: { unit_of_measurement: "kvarh" } };
  const html = card._lifetime((value, digits = 0) => value.toFixed(digits))(500, "");
  for (const expected of ["L2 <b>2000</b> kWh · 50 %", "T1 <b>3000</b> kWh · 75 %", "Exported <b>1000</b> kvarh · 83 %", "over all this time: -0.20"]) {
    assert.ok(html.includes(expected), expected);
  }
  assert.ok(!html.includes("Export by") && !html.includes("T3"));
  hass.states = {};
  assert.equal(card._lifetime(String), null);
});

// --- Energy prices ---

test("price entities of each Pstryk integration are found by their IDs", () => {
  const found = (platform, ...names) => priceEntities({ entities: Object.fromEntries(names.map((name) => [name, { entity_id: `sensor.${name}`, platform }])) });
  assert.deepEqual(found("pstryk", "pstryk_current_buy_price", "pstryk_current_sell_price", "pstryk_json_buy", "pstryk_monthly_financial_balance", "pstryk_buy_monthly_average"), {
    buy: "sensor.pstryk_current_buy_price", sell: "sensor.pstryk_current_sell_price", buy_list: "sensor.pstryk_json_buy",
    balance_month: "sensor.pstryk_monthly_financial_balance",
  });
  assert.deepEqual(found("pstryk", "pstryk_energy_prices_buy_price", "pstryk_energy_prices_sell_price", "pstryk_energy_prices_buy_price_next_hour"), {
    buy: "sensor.pstryk_energy_prices_buy_price", sell: "sensor.pstryk_energy_prices_sell_price",
  });
  assert.deepEqual(found("pstryk_energy", "pstryk_next_hour_price", "pstryk_current_price", "pstryk_cost_month", "pstryk_consumption_month"), {
    buy: "sensor.pstryk_current_price", cost_month: "sensor.pstryk_cost_month", energy_month: "sensor.pstryk_consumption_month",
  });
  assert.deepEqual(found("pstryk_aio", "pstryk_aio_cena_zakupu_pradu_jutro", "pstryk_aio_obecna_cena_zakupu_pradu", "pstryk_aio_prognoza_rachunku"), {
    buy: "sensor.pstryk_aio_obecna_cena_zakupu_pradu", bill_forecast: "sensor.pstryk_aio_prognoza_rachunku",
  });
  assert.deepEqual(found("other", "current_price"), {});
});

test("hourly prices are read in every format", () => {
  const zone = "Europe/Warsaw";
  const expected = [{ start: Date.parse("2026-10-15T08:00:00Z"), price: 0.5 }, { start: Date.parse("2026-10-15T09:00:00Z"), price: 0.7 }];
  const read = (attributes, more = {}) => hourlyPrices([{ attributes }, { attributes: more }, undefined], zone);
  assert.deepEqual(read({ "All prices": [{ start: "2026-10-15T10:00:00", price: 0.5 }, { start: "2026-10-15T11:00:00", price: 0.7 }] }), expected);
  assert.deepEqual(read({ prices_today: [{ time: "2026-10-15T11:00:00+02:00", price: 0.7 }], prices_tomorrow: [] },
    { prices: [{ time: "2026-10-15T10:00:00+02:00", price: 0.5 }, { time: "2026-10-15T11:00:00+02:00", price: 0.7 }] }), expected);
  const both = [{ start: "2026-10-15T08:00:00+00:00", gross: 0.5, net: 0.4 }, { start: "2026-10-15T09:00:00+00:00", gross: 0.7, net: 0.6 }];
  assert.deepEqual(read({ basis: "gross", today_prices: both }), expected);
  assert.deepEqual(read({ basis: "net", today_prices: both }).map((row) => row.price), [0.4, 0.6]);
  assert.deepEqual(read({ prices: [{ start: "nonsense", price: 1 }, { start: "2026-10-15T08:00:00Z", price: null }, null] }), []);
});

test("the price outlook ranks the hour and finds the cheapest hours ahead", () => {
  const midnight = Date.parse("2026-10-14T22:00:00Z");
  const prices = Array.from({ length: 24 }, (_, hour) => ({ start: midnight + hour * HOUR, price: hour < 6 ? 0.3 : hour === 13 || hour === 14 || hour === 15 ? 0.4 : hour > 17 && hour < 21 ? 1.5 : 1 }));
  const at = (hour) => priceOutlook(prices, midnight + hour * HOUR + 60000, "Europe/Warsaw");
  assert.equal(at(2).level, "low");
  assert.equal(at(19).level, "high");
  // The cheap night is over: only hours from now on count.
  const noon = at(12);
  assert.equal((noon.cheapest.start - midnight) / HOUR, 13);
  assert.equal((noon.dearest.start - midnight) / HOUR, 18);
  assert.equal(noon.next.price, 0.4);
  assert.equal(at(23).cheapest, null);
  assert.equal(priceOutlook([], midnight, "Europe/Warsaw").level, "unknown");
  const cost = hourlyCost([{ start: midnight, change: 4 }, { start: midnight + 7 * HOUR, change: 1 }, { start: midnight + 30 * HOUR, change: 9 }], prices);
  assert.ok(Math.abs(cost.cost - 2.2) < 1e-9 && Math.abs(cost.paid - 0.44) < 1e-9 && Math.abs(cost.plain - 0.65) < 1e-9 && cost.kwh === 5);
});

test("the price card stands on the energy page and shows prices, costs and the supplier's sums", async () => {
  const hass = { ...fixture(), locale: { language: "en" }, config: { time_zone: "Europe/Warsaw" } };
  const cards = async (config) => (await energyPage(hass, config)).sections.map((section) => section.cards[0].type);
  assert.ok(!(await cards()).includes(`custom:${PRICE_CARD}`));
  assert.ok((await cards({ price_card: { entities: { buy: "sensor.mine" } } })).includes(`custom:${PRICE_CARD}`));
  const now = Date.parse("2026-10-15T10:30:00Z");
  const midnight = Date.parse("2026-10-14T22:00:00Z");
  const list = (from, factor = 1) => Array.from({ length: 24 }, (_, hour) => ({ start: new Date(midnight + (from + hour) * HOUR).toISOString(), price: factor * (0.5 + hour / 50) }));
  const add = (id, state, attributes) => {
    hass.states[id] = { entity_id: id, state: String(state), attributes };
    hass.entities[id] = { entity_id: id, platform: "pstryk", device_id: "p" };
  };
  add("sensor.pstryk_current_buy_price", 0.74, { unit_of_measurement: "PLN/kWh", "All prices": list(0) });
  add("sensor.pstryk_current_sell_price", 0.3, { unit_of_measurement: "PLN/kWh", "All prices": list(0, 0.4) });
  add("sensor.pstryk_monthly_financial_balance", 120, { "Buy cost": -120, "Energy bought": 150, "Sell revenue": 0 });
  const page = await energyPage(hass);
  const config = page.sections[1].cards[0];
  assert.equal(config.type, `custom:${PRICE_CARD}`);
  const card = new AppliancesEnergyPriceCard();
  card._hass = hass;
  card._config = config;
  card._energy = Array.from({ length: 12 }, (_, n) => ({ start: midnight + n * HOUR, change: 1 }));
  const show = () => card._html(config.entities, Object.fromEntries(Object.entries(config.entities).map(([key, id]) => [key, hass.states[id]])), now);
  const html = show();
  for (const expected of ["Average hour", "0.76 in the next hour", "12:00–15:00", "Cost by hour", ">120.00<", ">150.0<", "Sale price"]) assert.ok(html.includes(expected), expected);
  assert.ok(!html.includes(">Tomorrow<") && !html.includes("Sold") && !/undefined|NaN|Infinity/.test(html));
  const tips = [...html.matchAll(/class="term" data-tip="([^"]*)"/g)].map((match) => match[1]);
  for (const tip of tips) assert.ok(tip.length > 10 && tip.length <= 90, tip);
  add("sensor.pstryk_json_buy", "x", { prices: list(24) });
  config.entities.buy_list = "sensor.pstryk_json_buy";
  assert.ok(show().includes(">Tomorrow<") && !/undefined|NaN|Infinity/.test(show()));
  hass.states["sensor.pstryk_current_buy_price"] = { state: "unavailable", attributes: {} };
  delete config.entities.buy_list;
  assert.ok(show().includes("no list of hourly prices") && !/undefined|NaN|Infinity/.test(show()));
});

// --- Air quality ---

// Rows: entity ID, platform, device, device class, unit, state, more registry fields, more attributes.
const airHome = (rows, { areas = {}, devices = {} } = {}) => {
  const hass = { states: {}, entities: {}, areas: {}, devices: {}, locale: { language: "en" }, config: { unit_system: { temperature: "°C" }, time_zone: "Europe/Warsaw" } };
  for (const [id, name, more] of Object.entries(areas).map(([id, name]) => [id, ...[name].flat()])) hass.areas[id] = { area_id: id, name, ...more };
  for (const [id, [name, area]] of Object.entries(devices)) hass.devices[id] = { id, name, area_id: area };
  for (const [id, platform, device, device_class, unit, state, entry = {}, attributes = {}] of rows) {
    hass.entities[id] = { entity_id: id, platform, device_id: device, ...entry };
    hass.states[id] = { entity_id: id, state: String(state), attributes: { ...(device_class && { device_class }), ...(unit && { unit_of_measurement: unit }), ...attributes } };
  }
  return hass;
};
const placesOf = (sensors) => Object.fromEntries(sensors.map((sensor) => [`${sensor.entity}${sensor.kind === "humidity" && sensor.attribute ? "#h" : ""}`, `${sensor.place}/${sensor.room}/${sensor.kind}`]));

test("air sensors of these integrations stand for their place", () => {
  const sensors = airSensors(fixture(), { grenton: { co2: "sensor.grenton_extract_co2", voc: "sensor.grenton_extract_voc" } });
  const places = placesOf(sensors);
  assert.equal(places["sensor.grenton_extract_co2"], "extract/Extract air/co2");
  assert.equal(places["sensor.airpack4_extract_temperature"], "extract/Extract air/temperature");
  assert.equal(places["sensor.airpack4_outside_temperature"], "outdoor/Outdoors/temperature");
  assert.equal(places["sensor.homevap_32_duct_humidity"], "supply/Supply air/humidity");
  assert.equal(places["sensor.particle_indoor_pm2_5"], "supply/Supply air/pm25");
  assert.ok(Object.keys(places).every((id) => !/tank|water|curve|setpoint|compressor|refrigerant/.test(id)), Object.keys(places).join());
});

test("rooms come from areas, devices and names; machines and set points are left out", () => {
  const t = ["temperature", "°C", 21];
  const hass = airHome([
    ["sensor.a_t", "zha", "a", ...t], ["sensor.a_h", "zha", "a", "humidity", "%", 45],
    ["sensor.lone_t", "zha", "lone", ...t], ["sensor.noroom_t", "zha", "noroom", ...t],
    ["sensor.cpu_temperature", "other", "a", ...t], ["sensor.x_dew_point", "belimo_sensors", "a", ...t],
    ["sensor.diag", "zha", "a", ...t, { entity_category: "diagnostic" }], ["sensor.hidden", "zha", "a", ...t, { hidden: true }],
    ["sensor.fridge_temperature", "zha", "lone", ...t],
    ["sensor.vclu_1", "mqtt", "v", null, null, 22.5, {}, { friendly_name: "Grenton Salon_Temperature" }],
    ["sensor.vclu_2", "mqtt", "v", null, null, 50, {}, { friendly_name: "Grenton Łazienka_Wilgotność" }],
    ["sensor.vclu_3", "mqtt", "v", null, null, 20, {}, { friendly_name: "Grenton Gabinet_Temperatura" }],
    ["sensor.vclu_4", "mqtt", "v", null, null, 55, {}, { friendly_name: "Grenton CWU_Temperatura" }],
    ["climate.grenton_th_salon", "mqtt", "v", null, null, "heat", {}, { friendly_name: "Grenton TH_Salon", current_temperature: 22 }],
    ["climate.grenton_th_hall", "mqtt", "v", null, null, "heat", {}, { friendly_name: "Grenton TH_Hall", current_temperature: 20.5 }],
    ["sensor.balcony_t", "zha", "out", ...t], ["sensor.gios_pm25", "gios", "g", "pm25", "µg/m³", 30],
    ["weather.home", "met", "w", null, null, "sunny", {}, { temperature: 41, temperature_unit: "°F", humidity: 80 }],
  ], {
    areas: { bed: "Bedroom", kit: "Kitchen", bath: "Łazienka", tech: "Technical", bal: "Balcony" },
    devices: { a: ["Sensor A", "bed"], lone: ["Plug", "kit"], noroom: ["Thing", null], v: ["Grenton", "tech"], out: ["O", "bal"] },
  });
  assert.deepEqual(placesOf(airSensors(hass)), {
    "sensor.a_t": "room/Bedroom/temperature", "sensor.a_h": "room/Bedroom/humidity", "sensor.lone_t": "room/Kitchen/temperature",
    "sensor.vclu_1": "room/Salon/temperature", "sensor.vclu_2": "room/Łazienka/humidity", "sensor.vclu_3": "room/Gabinet/temperature",
    "climate.grenton_th_hall": "room/Hall/temperature",
    "sensor.balcony_t": "outdoor/Outdoors/temperature", "sensor.gios_pm25": "outdoor/Outdoors/pm25", "weather.home#h": "outdoor/Outdoors/humidity",
  });
  const own = placesOf(airSensors(hass, { overrides: {
    "sensor.a_t": null, "sensor.noroom_t": "Attic", "weather.home": "outdoor", "sensor.diag": { room: "Cellar" }, "sensor.vclu_4": { room: "Odd", kind: "voc" },
  } }));
  assert.ok(!("sensor.a_t" in own) && !("sensor.balcony_t" in own));
  assert.equal(own["sensor.noroom_t"], "other/Attic/temperature");
  assert.equal(own["weather.home"], "outdoor/Outdoors/temperature");
  assert.equal(own["sensor.diag"], "other/Cellar/temperature");
  assert.equal(own["sensor.vclu_4"], "room/Odd/voc");
  assert.ok(Math.abs(airValue(hass, { entity: "weather.home", attribute: "temperature", kind: "temperature" }) - 5) < 1e-9);
});

test("a second sensor of a room keeps its own row", () => {
  const hass = airHome(
    [["sensor.a", "zha", "a", "co2", "ppm", 1], ["sensor.b1", "zha", "b", "humidity", "%", 40], ["sensor.b2", "zha", "c", "humidity", "%", 42]],
    { areas: { bed: "Bedroom" }, devices: { a: ["A", "bed"], b: ["B", "bed"], c: ["C", "bed"] } },
  );
  assert.deepEqual(airSensors(hass).map((sensor) => sensor.room), ["Bedroom", "Bedroom · C"]);
  hass.areas.bed.humidity_entity_id = "sensor.b2";
  assert.equal(placesOf(airSensors(hass))["sensor.b2"], "room/Bedroom/humidity");
});

test("air grades, dew point and the humidity at a cold corner", () => {
  const grade = (...args) => { const { word, side } = airGrade(...args); return [word, side].filter(Boolean).join(" "); };
  assert.deepEqual([21, 19, 29, 10].map((value) => grade("temperature", value)), ["Good", "Fair low", "Poor high", "Very poor low"]);
  assert.deepEqual([30, 65, 85].map((value) => grade("humidity", value)), ["Good", "Fair high", "Very poor high"]);
  assert.equal(grade("temperature", 19, { temperature: [18, 24] }), "Good");
  assert.equal(grade("temperature", 19, { temperature: ["x"] }), "Fair low");
  assert.deepEqual([700, 1400, 1401].map((value) => grade("co2", value)), ["Good", "Poor", "Very poor"]);
  assert.deepEqual([5, 200].map((value) => grade("pm25", value)), ["Good", "Extremely poor"]);
  assert.equal(grade("co2", NaN), "–");
  assert.ok(Math.abs(dewPoint(20, 50) - 9.3) < 0.1 && Math.abs(absoluteHumidity(20, 50) - 8.6) < 0.1);
  assert.ok(Math.abs(cornerHumidity(20, 50, -5) - 80) < 1, String(cornerHumidity(20, 50, -5)));
  assert.ok(Math.abs(cornerHumidity(20, 50, 30) - 50) < 1e-9 && Number.isNaN(cornerHumidity(20, 50, undefined)) && Number.isNaN(dewPoint(20, 0)));
});

const spareRooms = () => airHome([
  ["sensor.bed_t", "zha", "a", "temperature", "°C", 21], ["sensor.bed_h", "zha", "a", "humidity", "%", 45],
  ["sensor.cellar_t", "zha", "b", "temperature", "°C", 9], ["sensor.cellar_h", "zha", "b", "humidity", "%", 88],
  ["sensor.garage_t", "zha", "c", "temperature", "°C", 12], ["sensor.garage_c", "zha", "c", "carbon_dioxide", "ppm", 1900],
  ["sensor.hobby_t", "zha", "d", "temperature", "°C", 15],
], { areas: { bed: "Bedroom", cel: "Wine cellar", gar: "Garage", hob: "Hobby room" }, devices: { a: ["A", "bed"], b: ["B", "cel"], c: ["C", "gar"], d: ["D", "hob"] } });

test("garage, cellar and the like stay out of the comfort of the home", () => {
  const hass = spareRooms();
  const otherRooms = { "wine cellar": { temperature: [6, 12] }, "Hobby room": {} };
  const sensors = airSensors(hass, { otherRooms });
  assert.deepEqual(placesOf(sensors), {
    "sensor.bed_t": "room/Bedroom/temperature", "sensor.bed_h": "room/Bedroom/humidity",
    "sensor.cellar_t": "other/Wine cellar/temperature", "sensor.cellar_h": "other/Wine cellar/humidity",
    "sensor.garage_t": "other/Garage/temperature", "sensor.garage_c": "other/Garage/co2", "sensor.hobby_t": "other/Hobby room/temperature",
  });
  assert.equal(placesOf(airSensors(hass, { otherRooms: { Garage: null } }))["sensor.garage_t"], "room/Garage/temperature");
  const rows = airRooms(hass, sensors);
  const summary = airSummary(rows, "temperature");
  assert.deepEqual([summary.mean, summary.count], [21, 1]);
  assert.equal(airSummary(rows, "co2"), null);
  const cellar = rows.find((row) => row.room === "Wine cellar").comfort;
  assert.equal(airGrade("temperature", 9, cellar).word, "Good");
  assert.equal(airGrade("temperature", 13, cellar).side, "high");
  assert.equal(airGrade("humidity", 88, cellar).level, -1);

  const card = new AppliancesAirQualityCard();
  Object.assign(card, { _hass: hass, _config: {} });
  const html = card._html(rows);
  for (const expected of ["All good", "1 rooms", "Other spaces", "Good range: Wine cellar 6 to 12 °C."]) assert.ok(html.includes(expected), expected);
  assert.ok(html.indexOf(">Garage<") > html.indexOf("Other spaces") && !/undefined|NaN|Infinity/.test(html));
  const alone = card._html(rows.filter((row) => row.place === "other"));
  assert.ok(alone.includes("No air sensor of the home") && alone.includes("Other spaces"));
});

test("the analysis shows a room outside the home alone, on its own scale", () => {
  const hass = spareRooms();
  const now = Date.now();
  const hour = Math.floor(now / HOUR) * HOUR;
  const steps = (count, step, base) => new Map(Array.from({ length: count }, (_, n) => [hour - (count - n) * step, base + (n % 5) / 5]));
  const card = new AppliancesAirAnalysisCard();
  const rows = airSensors(hass, { otherRooms: { "Wine cellar": { temperature: [6, 12] } } })
    .map((sensor) => ({ ...sensor, hours: steps(168, HOUR, airValue(hass, sensor)), quarters: steps(96, HOUR / 4, airValue(hass, sensor)) }));
  Object.assign(card, { _hass: hass, _config: {}, _width: 1200, _data: { rows, at: now }, _kind: "temperature" });
  const home = card._html();
  assert.ok(home.includes(">Other</") && home.includes('data-value="Garage"'));
  assert.ok(!home.split('<div class="panels')[1].includes("Garage"));
  card._room = "Wine cellar";
  const cellar = card._html();
  assert.ok(cellar.includes("Time in each class") && cellar.includes("<b>100 %</b>") && !cellar.split('<div class="panels')[1].includes("Bedroom"));
  card._room = "Garage";
  const garage = card._html();
  assert.ok(garage.includes("Distribution") && !garage.includes("Time in each class") && !garage.includes("limit of Good"));
  card._kind = "co2";
  assert.ok(card._html().includes("Time in each class"));
  for (const html of [home, cellar, garage]) assert.ok(!/undefined|NaN|Infinity/.test(html));
});

test("units are brought to those of the cards", () => {
  const hass = airHome([["sensor.v", "x", "d", "volatile_organic_compounds", "µg/m³", 1000], ["sensor.f", "x", "d", "temperature", "°F", 68], ["sensor.u", "x", "d", "temperature", "°C", "unknown"]]);
  assert.equal(airValue(hass, { entity: "sensor.v", kind: "voc" }), 220);
  assert.equal(airValue(hass, { entity: "sensor.f", kind: "temperature" }), 20);
  assert.ok(Number.isNaN(airValue(hass, { entity: "sensor.u", kind: "temperature" })));
});

test("means by step, spread, quantiles and bins of the history", () => {
  const means = stepMeans([{ t: 0, value: 10 }, { t: 30, value: 20 }, { t: 100, value: NaN }, { t: 250, value: 5 }], 0, 300, 100);
  assert.deepEqual([...means], [[0, 17], [200, 5]]);
  const moments = spread([{ room: "A", values: new Map([[0, 1], [1, 2]]) }, { room: "B", values: new Map([[0, 3]]) }, { room: "C", values: new Map([[0, 5]]) }]);
  assert.equal(moments.length, 1);
  assert.deepEqual([moments[0].mean, moments[0].low.room, moments[0].high.room], [3, "A", "C"]);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  const bins = histogram([20, 20.5, 21, 24], 4, 0.1);
  assert.equal(bins.reduce((sum, bin) => sum + bin.count, 0), 4);
  assert.ok(histogram([7, 7]).length === 1 && histogram([]).length === 0);
});

const airDemo = () => airHome([
  ["sensor.bed_t", "zha", "a", "temperature", "°C", 21], ["sensor.bed_h", "zha", "a", "humidity", "%", 45], ["sensor.bed_c", "zha", "a", "carbon_dioxide", "ppm", 1200],
  ["sensor.kit_t", "zha", "b", "temperature", "°C", 23], ["sensor.kit_h", "zha", "b", "humidity", "%", "unavailable"],
  ["sensor.out_outdoor_t", "zha", "c", "temperature", "°C", -2], ["sensor.out_outdoor_h", "zha", "c", "humidity", "%", 85],
  ["climate.hall", "mqtt", "v", null, null, "heat", {}, { friendly_name: "TH_Hall<b>", current_temperature: 20 }],
  ["sensor.co", "zha", "b", "carbon_monoxide", "ppm", 0],
], { areas: { bed: "Bedroom", kit: "Kitchen" }, devices: { a: ["A", "bed"], b: ["B", "kit"], c: ["C", null], v: ["V", null] } });

test("the air page stands before the energy page and needs an indoor sensor", async () => {
  const views = async (hass, config = {}) => (await generateDashboard(config, hass)).views;
  const page = (await views(airDemo(), { air_card: { comfort: { temperature: [19, 24] }, sensors: { "sensor.kit_t": null } } })).find((view) => view.path === "air-quality");
  assert.deepEqual(page.sections.slice(0, 2).map((section) => section.cards[0].type), [`custom:${AIR_CARD}`, `custom:${SUN_CARD}`]);
  assert.deepEqual(page.sections[0].cards[0].comfort, { temperature: [19, 24] });
  assert.ok(!entityIds(page).has("sensor.kit_t") && entityIds(page.sections[3]).has("sensor.co"));
  const outdoorOnly = airHome([["sensor.outdoor_temperature", "zha", "c", "temperature", "°C", 1]]);
  assert.ok(!(await views(outdoorOnly)).some((view) => view.path === "air-quality"));
});

test("the air quality card shows rooms, grades and checks", () => {
  const hass = airDemo();
  const card = new AppliancesAirQualityCard();
  card._hass = hass;
  card._config = {};
  const rows = airRooms(hass, airSensors(hass));
  assert.equal(airSummary(rows, "co2").worst.grade.word, "Poor");
  const html = card._html(rows);
  for (const expected of ["CO₂: Poor", "Bedroom", "Outdoors", "Comfort diagram", "Cold corners", "Airing dries", "Hall&#60;b&#62;", "20 Hall&#60;b&#62;".replace("20", "20.0")]) assert.ok(html.includes(expected), expected);
  assert.ok(!/undefined|NaN|Infinity/.test(html));
  for (const state of Object.values(hass.states)) Object.assign(state, { state: "unavailable" });
  assert.ok(card._html(airRooms(hass, airSensors(hass))).includes("No air sensor reports a value"));
});

test("the air analysis reads statistics, and the history of sensors without them", async () => {
  const hass = airDemo();
  const now = Date.now();
  const hour = Math.floor(now / HOUR) * HOUR;
  const calls = [];
  hass.callWS = async (message) => {
    calls.push(message);
    if (message.type.startsWith("recorder")) {
      const step = message.period === "hour" ? HOUR : 300000;
      const count = message.period === "hour" ? 14 * 24 : 24 * 12;
      return Object.fromEntries(message.statistic_ids.filter((id) => id !== "sensor.kit_h").map((id, k) =>
        [id, Array.from({ length: count }, (_, n) => ({ start: hour - (n + 1) * step, mean: id.endsWith("_c") ? 500 + 5 * (n % 200) : 20 + k + (n % 5) / 5 })).reverse()]));
    }
    return Object.fromEntries(message.entity_ids.map((id) => [id, [{ s: "heat", a: { current_temperature: 20 }, lu: now / 1000 - 86400 }, { s: "heat", a: { current_temperature: 22 }, lu: now / 1000 - 43200 }]]));
  };
  const card = new AppliancesAirAnalysisCard();
  card._hass = hass;
  card.setConfig = undefined;
  card._config = {};
  card._samples = {};
  const rows = await card._load();
  const hall = rows.find((row) => row.entity === "climate.hall");
  assert.ok(hall.hours.size >= 24 && [...hall.hours.values()][1] === 20 && [...hall.hours.values()].at(-1) === 22);
  card._data = { rows, at: now };
  card._width = 1200;
  for (const kind of ["temperature", "humidity", "co2"]) {
    for (const room of [null, "Bedroom"]) {
      Object.assign(card, { _kind: kind, _room: room });
      const html = card._html();
      for (const expected of ["Distribution", "Hours and days", "Range by room", "Time in each class"]) assert.ok(html.includes(expected), `${kind} ${expected}`);
      assert.ok(!/undefined|NaN|Infinity/.test(html), `${kind} ${room}`);
      assert.equal(html.includes("Rooms by hour"), kind === "temperature");
    }
  }
  // The next refresh reads only the new states.
  calls.length = 0;
  await card._load();
  const again = calls.find((call) => call.type.startsWith("history"));
  assert.ok(Date.parse(again.start_time) >= now - 1000);
  card._data = { rows: [], at: now };
  assert.ok(card._html().includes("No history yet"));
});

// --- Sun and blinds ---

test("the sun stands where almanacs say", () => {
  // Equinox noon at the equator and Greenwich; midsummer and midwinter heights at 52° N.
  const top = (date, latitude, longitude) => sunDay(Date.parse(`${date}T00:00:00Z`), latitude, longitude);
  assert.ok(Math.abs(top("2026-03-20", 0, 0).noon.elevation - 90) < 1);
  const summer = top("2026-06-21", 52, 0);
  assert.ok(Math.abs(summer.noon.elevation - 61.4) < 0.2 && Math.abs(summer.noon.azimuth - 180) < 2);
  assert.ok(Math.abs((summer.sunset - summer.sunrise) / HOUR - 16.75) < 0.1, String((summer.sunset - summer.sunrise) / HOUR));
  assert.ok(Math.abs(top("2026-12-21", 52, 0).noon.elevation - 14.6) < 0.2);
  const morning = sunPosition(Date.parse("2026-03-20T06:07:00Z"), 52, 0);
  assert.ok(Math.abs(morning.azimuth - 90) < 1.5 && Math.abs(morning.elevation) < 1);
  assert.ok(Number.isNaN(top("2026-06-21", 75, 0).sunset));
});

test("walls get sun from their side of the sky, with the house turned", () => {
  const walls = houseWalls(-10);
  assert.deepEqual(walls, { north: 350, east: 80, south: 170, west: 260 });
  assert.ok(sunOnWall({ azimuth: 100, elevation: 20 }, walls.east) && !sunOnWall({ azimuth: 100, elevation: 20 }, walls.west));
  assert.ok(!sunOnWall({ azimuth: 100, elevation: -2 }, walls.east));
  const { spans } = sunDay(Date.parse("2026-12-21T00:00:00Z"), 52, 0, houseWalls());
  assert.equal(spans.north.length, 0);
  assert.equal(spans.south.length, 1);
  assert.deepEqual([0, 359, 180, 226].map(compassPoint), ["N", "N", "S", "SW"]);
});

const blindHome = () => {
  const hass = airDemo();
  Object.assign(hass.config, { latitude: 52, longitude: 0, time_zone: "UTC" });
  const add = (id, state, attributes) => {
    hass.states[id] = { entity_id: id, state, attributes };
    hass.entities[id] = { entity_id: id, platform: "mqtt" };
  };
  add("cover.south_1", "open", { friendly_name: "South window", current_position: 40, current_tilt_position: 50 });
  add("cover.sypialnia", "closed", { friendly_name: "Roleta Wschód" });
  add("cover.odd", "unavailable", { friendly_name: "Odd <one>" });
  add("cover.gate", "closed", { device_class: "gate", friendly_name: "North gate" });
  add("cover.garage", "closed", { friendly_name: "Brama garażowa" });
  add("cover.all", "open", { friendly_name: "All", entity_id: ["cover.odd"] });
  add("sensor.slats", "25", {});
  return hass;
};

test("blinds are sorted by side from their names and the configuration", () => {
  const hass = blindHome();
  const sides = (options) => Object.fromEntries(houseBlinds(hass, options).map(({ entity, side }) => [entity, side]));
  assert.deepEqual(sides(), { "cover.south_1": "south", "cover.sypialnia": "east", "cover.odd": undefined });
  assert.deepEqual(sides({ rotation: 40, overrides: { "cover.odd": 300, "cover.south_1": null, "cover.sypialnia": 0, "cover.all": { side: "west" } } }),
    { "cover.odd": "west", "cover.sypialnia": "north", "cover.all": "west" });
});

test("blind position and slat angle", () => {
  const hass = blindHome();
  const south = blindReading(hass, { entity: "cover.south_1" });
  assert.deepEqual([south.position, south.tilt, south.angle], [40, 50, 45]);
  assert.equal(blindReading(hass, { entity: "cover.south_1", tilt: "sensor.slats" }, [90, -45]).angle, 56.25);
  const closed = blindReading(hass, { entity: "cover.sypialnia" });
  assert.ok(closed.position === 0 && !closed.exact && Number.isNaN(closed.tilt));
  assert.ok(Number.isNaN(blindReading(hass, { entity: "cover.odd" }).position) && Number.isNaN(blindReading(hass, { entity: "cover.none" }).position));
});

test("the sun card shows the compass, the sides and the blinds, by day and night", () => {
  const hass = blindHome();
  const card = new AppliancesSunCard();
  card._hass = hass;
  card._config = {};
  const html = (time) => card._html(houseBlinds(hass).map((blind) => ({ ...blind, ...blindReading(hass, blind) })), Date.parse(time));
  const day = html("2026-06-21T09:00:00Z");
  for (const expected of ["Sun on the east and south sides", "40 % open", "slats 45°", "Closed", "Blinds without a side", "Odd &#60;one&#62;", "No blinds on this side", ">SW<"]) assert.ok(day.includes(expected), expected);
  const night = html("2026-12-21T23:00:00Z");
  assert.ok(night.includes("Sun is down") && night.includes("no sun today") && !night.includes('class="ray"'));
  hass.config.latitude = 75;
  for (const text of [day, night, html("2026-06-21T23:30:00Z"), html("2026-12-21T12:00:00Z")]) assert.ok(!/undefined|NaN|Infinity/.test(text));
  const tips = [...day.matchAll(/class="term" data-tip="([^"]*)"/g)].map((match) => match[1]);
  for (const tip of tips) assert.ok(tip.length > 10 && tip.length <= 90, tip);
  hass.config = {};
  assert.ok(html("2026-06-21T09:00:00Z").includes("Set the location"));
});

test("pergolas and screens are a group of their own, on their side of the house", () => {
  const hass = blindHome();
  const add = (id, attributes, area_id) => {
    hass.states[id] = { entity_id: id, state: "open", attributes };
    hass.entities[id] = { entity_id: id, platform: "mqtt", area_id };
  };
  hass.areas.garden = { area_id: "garden", name: "Garden" };
  add("cover.pergola_east", { friendly_name: "Pergola East", current_position: 60 });
  add("cover.zip", { friendly_name: "Zip <screen>", current_position: 25, current_tilt_position: 50 }, "garden");
  add("cover.sail", { friendly_name: "Sail" });
  const types = (options) => Object.fromEntries(houseBlinds(hass, options).filter(({ type }) => type).map(({ entity, type, side }) => [entity, `${type}/${side}`]));
  assert.deepEqual(types(), { "cover.pergola_east": "pergola/east", "cover.zip": "screen/undefined" });
  const overrides = { "cover.zip": "south", "cover.sail": { side: "south", type: "pergola" }, "cover.pergola_east": { side: "east", type: "blind" } };
  assert.deepEqual(types({ overrides }), { "cover.zip": "screen/south", "cover.sail": "pergola/south" });
  delete overrides["cover.pergola_east"];
  const card = new AppliancesSunCard();
  Object.assign(card, { _hass: hass, _config: {} });
  const html = (time) => card._html(houseBlinds(hass, { overrides }).map((blind) => ({ ...blind, ...blindReading(hass, blind) })), Date.parse(time));
  const day = html("2026-06-21T13:00:00Z");
  const garden = day.slice(day.indexOf("pergolas and screens"));
  for (const expected of ["60 % open", "25 % open", "East, in the shade", "South, in the sun", "Zip &#60;screen&#62;"]) assert.ok(garden.includes(expected), expected);
  assert.ok(!day.slice(0, day.indexOf("pergolas and screens")).includes("60 % open"));
  assert.equal((day.match(/class="pergola/g) ?? []).length, 2);
  for (const text of [day, html("2026-12-21T23:00:00Z")]) assert.ok(!/undefined|NaN|Infinity/.test(text));
});

test("the wind comes from a weather entity or from sensors, in the wanted unit", () => {
  const states = {
    "weather.calm_source": { state: "sunny", attributes: {} },
    "weather.home": { state: "cloudy", attributes: { wind_speed: 36, wind_gust_speed: 54, wind_bearing: 350, wind_speed_unit: "km/h" } },
    "sensor.mast": { state: "4", attributes: { unit_of_measurement: "m/s" } }, "sensor.vane": { state: "SW", attributes: {} },
  };
  const hass = { states };
  const found = windReading(hass);
  assert.deepEqual([found.entity, found.speed, found.unit, found.from], ["weather.home", 36, "km/h", 350]);
  const metric = windReading(hass, { unit: "m/s", limits: { 12: "Raise all", 7.5: "Close the screen" } });
  assert.ok(Math.abs(metric.speed - 10) < 1e-9 && Math.abs(metric.gust - 15) < 1e-9);
  assert.deepEqual(metric.limits.map(({ above, reached }) => [above, reached]), [[7.5, true], [12, false]]);
  const mast = windReading(hass, { speed: "sensor.mast", direction: "sensor.vane" });
  assert.deepEqual([mast.entity, mast.speed, mast.from], ["sensor.mast", 4, 225]);
  assert.equal(windReading(hass, null), null);
  assert.equal(windReading(hass, "weather.missing"), null);
  assert.equal(windReading({ states: {} }), null);
  const walls = houseWalls(0);
  const on = (wind) => Object.keys(walls).filter((side) => windOnWall(wind, walls[side]));
  assert.deepEqual(on(found), ["north"]);
  assert.deepEqual(on(mast), ["south", "west"]);
  assert.deepEqual(on({ ...mast, calm: true }), []);
});

test("the sun card draws the wind", () => {
  const hass = blindHome();
  const card = new AppliancesSunCard();
  Object.assign(card, { _hass: hass, _config: {} });
  const html = (wind) => card._html(houseBlinds(hass).map((blind) => ({ ...blind, ...blindReading(hass, blind) })), Date.parse("2026-06-21T09:00:00Z"), wind);
  const wind = { entity: "weather.home", speed: 6.2, gust: NaN, unit: "m/s", from: 0, calm: false, limits: [{ above: 6, text: "Close <it>", reached: true }] };
  const windy = html(wind);
  for (const expected of ["Sun, wind and house", 'class="wind"', "6.2 m/s", "on the north side", "Close &#60;it&#62;", "Reached", "0° N"]) assert.ok(windy.includes(expected), expected);
  const still = html({ ...wind, speed: 0, calm: true });
  assert.ok(still.includes("Calm") && !still.includes('class="wind"') && !still.includes('class="windy"'));
  const blind = html({ ...wind, from: NaN });
  assert.ok(!blind.includes('class="wind"'));
  assert.ok(!html(null).includes("Wind"));
  for (const text of [windy, still, blind, html(null)]) assert.ok(!/undefined|NaN|Infinity/.test(text));
});

test("the sun card can be configured and hidden", async () => {
  const sunCard = async (config) => (await generateDashboard(config, blindHome())).views.find((view) => view.path === "air-quality").sections.flatMap((section) => section.cards).find((card) => card.type === `custom:${SUN_CARD}`);
  const card = await sunCard({ sun_card: { house_rotation: 15, blinds: { "cover.odd": "west" } } });
  assert.equal(card.house_rotation, 15);
  assert.equal(card.blinds.find((blind) => blind.entity === "cover.odd").side, "west");
  assert.equal(await sunCard({ sun_card: null }), undefined);
});

const PLAN = {
  floors: [
    {
      name: "Lower", north: 90,
      rooms: { Den: [[0, 0], [400, 0], [400, 300], [0, 300]], Corner: [400, 0, 800, 0, 800, 100, 500, 100, 500, 300, 400, 300] },
      outline: [-20, -20, 820, -20, 820, 320, -20, 320], windows: [[50, -10, 150, -10]], doors: [[[400, 100], [400, 180]]],
      lights: { "light.den": "Den", "switch.den_2": { room: "Den", name: "Reading <lamp>" }, "light.porch": [600, 400], "light.lost": "Nowhere", "light.hidden": null },
      sensors: { "binary_sensor.ct_den": [50, -10, 150, -10], "binary_sensor.grenton_m_wicket": "Den", "binary_sensor.nc": { room: "Corner", type: "door", invert: true } },
    },
    { name: "Outside", lights: { "switch.fence": { name: "Fence" } } },
  ],
};
const planHass = (states) => ({
  themes: {}, states: Object.fromEntries(Object.entries(states).map(([id, [state, attributes = {}]]) => [id, { entity_id: id, state, attributes, last_changed: "2026-05-01T10:00:00Z" }])),
});
const planCard = (config, hass) => {
  const card = new AppliancesFloorPlanCard();
  card._paint = (html) => { card.html = html; };
  card.setConfig(config);
  card.hass = hass;
  return card;
};

test("a floor plan reads rooms, lines and places in both notations", () => {
  const floor = planFloor(PLAN.floors[0], "lights");
  assert.deepEqual(floor.rooms[1].corners[3], [500, 100]);
  assert.deepEqual(floor.doors, [[[400, 100], [400, 180]]]);
  assert.deepEqual(floor.items.map((item) => item.entity), ["light.den", "switch.den_2", "light.porch", "light.lost"]);
  assert.equal(planFloor({ name: "Empty", rooms: { Odd: [1, 2, 3] } }, "lights").drawn, false);
  assert.equal(planFloor(null, "lights").items.length, 0);
});

test("marks stay inside their room and apart", () => {
  const corners = planFloor(PLAN.floors[0], "lights").rooms[1].corners;
  assert.ok(inPolygon(roomMiddle(corners), corners));
  for (const count of [1, 2, 5, 9]) {
    const places = spreadInRoom(corners, count, 60);
    assert.equal(places.length, count);
    assert.ok(places.every((at) => inPolygon(at, corners)));
    assert.equal(new Set(places.map(String)).size, count);
  }
});

test("the lights page counts, draws and escapes", () => {
  const states = { "light.den": ["on", { brightness: 128, rgb_color: [1, 2, 3] }], "switch.den_2": ["off"], "light.porch": ["unavailable"], "switch.fence": ["on"] };
  const { html } = planCard({ mode: "lights", floors: PLAN.floors }, planHass(states));
  assert.match(html, /2 of 5 on/);
  assert.match(html, /On, 50 %/);
  assert.match(html, /rgb\(1,2,3\)/);
  assert.match(html, /class="room on"/);
  assert.match(html, /Not found in Home Assistant: light\.lost/);
  assert.ok(!html.includes("<lamp>"));
  assert.ok(!/NaN|undefined/.test(html));
  assert.ok(!html.includes("data-toggle"));
  const toggling = planCard({ mode: "lights", tap: "toggle", floors: PLAN.floors }, planHass(states)).html;
  assert.match(toggling, /data-toggle="switch\.fence"/);
  assert.match(toggling, /data-entity="light\.porch"/);
});

test("the alarm page tells open, motion and raised alarms apart", () => {
  const states = { "binary_sensor.ct_den": ["on"], "binary_sensor.grenton_m_wicket": ["on"], "binary_sensor.nc": ["on"], "binary_sensor.o_fire": ["off"], "binary_sensor.o_armed": ["on"] };
  const config = { mode: "sensors", floors: PLAN.floors, status: { "binary_sensor.o_fire": "Fire", "binary_sensor.o_armed": "Armed" } };
  const { html } = planCard(config, planHass(states));
  assert.match(html, /1 open/);
  assert.match(html, /class="room motion"/);
  assert.match(html, /aria-label="binary_sensor\.nc, Closed"/);
  assert.ok(!/NaN|undefined/.test(html));
  const fire = planCard(config, planHass({ ...states, "binary_sensor.o_fire": ["on"] })).html;
  assert.match(fire, /var\(--bad\)"><\/i>Fire<\/span>/);
  assert.deepEqual(alarmStatus(planHass(states), config.status).map((line) => line.level), ["alarm", "info"]);
});

test("the plan pages appear only when configured", async () => {
  assert.deepEqual(floorPlanViews(undefined), []);
  assert.deepEqual(floorPlanViews({ floors: [{ name: "Lower" }] }), []);
  assert.deepEqual(floorPlanViews(PLAN).map((page) => page.title), ["Lights", "Alarm"]);
  const only = { ...PLAN, floors: [PLAN.floors[1]], lights_title: "Lamps" };
  assert.deepEqual(floorPlanViews(only).map((page) => page.title), ["Lamps"]);
  const { views } = await generateDashboard({ floor_plan: PLAN }, { states: {}, entities: {}, devices: {}, areas: {} });
  assert.ok(views.some((page) => page.path === "lights"));
});

test("activity counts switching on and time by hour, without gaps", () => {
  const at = (hour) => hour * 3600000;
  const hourOf = (t) => Math.floor(t / 3600000) % 24;
  const use = activityOf([{ t: at(-2), on: true }, { t: at(1), on: false }, { t: at(2.5), on: true }, { t: at(4), on: null }, { t: at(5), on: true }, { t: at(6), on: false }], 0, at(24), hourOf);
  assert.equal(use.starts, 1);
  assert.equal(use.time, at(3.5));
  assert.equal(use.known, at(23));
  assert.equal(use.hourStarts[2], 1);
  assert.deepEqual([use.hourTime[2], use.hourTime[3], use.hourKnown[4]], [at(0.5), at(1), 0]);
  assert.equal(activityOf([], 0, at(24), hourOf).known, 0);
});

test("the activity card reads each group of sensors once and shows its use", async () => {
  const states = { "binary_sensor.ct_den": ["off"], "binary_sensor.grenton_m_wicket": ["off"], "binary_sensor.nc": ["on"] };
  const hass = planHass(states);
  const asked = [];
  const now = Date.now() / 1000;
  hass.callWS = async (message) => {
    asked.push(message.entity_ids);
    return Object.fromEntries(message.entity_ids.map((id) => [id, [{ s: "off", lu: now - 8 * 86400 }, { s: "on", lu: now - 86400 }, { s: "off", lu: now - 82800 }, { s: "unavailable", lu: now - 3600 }]]));
  };
  const card = new AppliancesActivityCard();
  card._paint = (html) => { card.html = html; };
  card.setConfig({ mode: "sensors", floors: PLAN.floors });
  card.hass = hass;
  assert.match(card.html, /Loading/);
  const settle = () => new Promise((resolve) => { setTimeout(resolve, 5); });
  await settle();
  assert.deepEqual(asked, [["binary_sensor.ct_den", "binary_sensor.nc"]]);
  assert.match(card.html, /Doors and windows/);
  assert.match(card.html, /0\.1 a day/);
  assert.ok(!/NaN|undefined|Infinity/.test(card.html));
  card._measure = "long";
  card._item = "binary_sensor.nc";
  card._render();
  assert.match(card.html, /minutes of the hour/);
  // Off means open for the inverted one: nearly all day.
  assert.match(card.html, /23 h \d+ min a day/);
  card._group = "motion";
  card._loadedAt = 0;
  card._render();
  await settle();
  assert.deepEqual(asked[1], ["binary_sensor.grenton_m_wicket"]);
  assert.match(card.html, /Detected|active at once/);
  hass.callWS = async () => { throw new Error("no recorder"); };
  const broken = new AppliancesActivityCard();
  broken._paint = (html) => { broken.html = html; };
  broken.setConfig({ mode: "sensors", floors: PLAN.floors });
  const warn = console.warn;
  console.warn = () => {};
  broken.hass = hass;
  await settle();
  console.warn = warn;
  assert.match(broken.html, /could not be read/);
});

test("the activity card follows the plans and can be hidden", () => {
  const cards = (config) => floorPlanViews(config).map((page) => page.sections.length);
  assert.deepEqual(cards(PLAN), [2, 2]);
  assert.deepEqual(cards({ ...PLAN, history: false }), [1, 1]);
});
