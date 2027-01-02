// Dashboard strategy "custom:comfort": a heat pump page (Rotenso Aquami, drawn by the Heat Pump Hydraulic Card, with
// the heating curve drawn by comfort-heating-curve-card), a ventilation page (Thessla Green AirPack4 and HomEvap, drawn
// by comfort-ventilation-card, and an optional Particle+, drawn by comfort-particle-card), an air quality page from all
// air sensors of the home (comfort-air-quality-card, comfort-sun-card, comfort-air-analysis-card) and an air
// conditioning page (Midea CCM18), built from the entities of their integrations.

export const VERSION = "0.10.0";

const REPOS = "https://github.com/kpucynski";

// The marker entity tells one device of the integration apart from other devices of the same integration
// (an AirPack4 from a Particle+ on the thesslagreen integration).
export const APPLIANCES = {
  aquami: {
    name: "Rotenso Aquami",
    platform: "rotenso_aquami",
    marker: "sensor.compressor_frequency",
    repo: "ha-rotenso-aquami",
  },
  airpack: {
    name: "Thessla Green AirPack4",
    platform: "thesslagreen",
    marker: "sensor.heat_recovery_efficiency",
    repo: "ha-thesslagreen",
  },
  particle: {
    name: "Thessla Green Particle+",
    platform: "thesslagreen",
    marker: "sensor.hepa_wear",
    repo: "ha-thesslagreen",
  },
  homevap: {
    name: "HomEvap",
    platform: "homevap",
    marker: "sensor.system_mode",
    repo: "ha-homevap",
  },
  ccm18: {
    name: "Midea CCM18",
    platform: "ccm18",
    marker: "binary_sensor.running",
    repo: "ha-midea-ccm18",
  },
  hager: {
    name: "Hager energy meter",
    platform: "hager_energy_meter",
    marker: "sensor.energy_import",
    repo: "ha-hager-energy-meter",
  },
};

// Entities keyed "<domain>.<translation key>"; entities named by their device class only (power, problem)
// are keyed by the device class instead.
export function findAppliance(hass, { platform, marker }) {
  const entries = Object.values(hass.entities ?? {}).filter(
    (entry) => entry.platform === platform && !entry.hidden,
  );
  const keyOf = (entry) => {
    const domain = entry.entity_id.split(".")[0];
    const key =
      entry.translation_key ?? hass.states[entry.entity_id]?.attributes?.device_class;
    return key ? `${domain}.${key}` : null;
  };
  const markerEntry = entries.find((entry) => keyOf(entry) === marker);
  if (!markerEntry) return null;
  const entities = {};
  for (const entry of entries) {
    if (entry.device_id !== markerEntry.device_id) continue;
    const key = keyOf(entry);
    if (key && !(key in entities)) entities[key] = entry.entity_id;
  }
  return entities;
}

// Grenton objects reach Home Assistant through the vCLU, named after the object (sensor.grenton_extract_co2), the
// readings without units. A name matches the end of the entity ID or friendly name, so a prefix in front of it
// (a device name, a room or module code) does not matter. Set the entity under grenton: when a name does not fit.
export const GRENTON = {
  co2: [["sensor", "number"], "Extract_CO2"],
  voc: [["sensor", "number"], "Extract_VOC"],
  water_pressure: [["sensor", "number"], "Water_Pressure_In"],
  water_valve: [["switch", "valve"], "Water_Valve"],
  dhw_circulation_pump: [["switch", "binary_sensor"], "DHW_Circulation_Pump"],
};

// Extra names, tried in order only when the canonical one matches nothing ("Zawor_Wody" is Polish for water valve).
const GRENTON_NAME_ALIASES = {
  water_valve: ["Zawor_Wody"],
  dhw_circulation_pump: ["DHW_Pump"],
};

const slug = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

function findGrentonAny(hass, names, domains) {
  for (const name of names) {
    const entity = findGrenton(hass, name, domains);
    if (entity) return entity;
  }
  return undefined;
}

// Exact object id or friendly name first; then a device name in front, the shortest match winning.
export function findGrenton(hass, name, domains = ["sensor", "number"]) {
  const want = slug(name);
  const candidates = Object.values(hass.entities ?? {})
    .filter((entry) => !entry.hidden && domains.includes(entry.entity_id.split(".")[0]))
    .map((entry) => [
      entry.entity_id,
      [entry.entity_id.split(".")[1], slug(hass.states[entry.entity_id]?.attributes?.friendly_name ?? "")],
    ]);
  const exact = candidates.find(([, names]) => names.includes(want));
  if (exact) return exact[0];
  const suffixed = candidates
    .flatMap(([id, names]) => names.filter((n) => n.endsWith(`_${want}`)).map((n) => [id, n]))
    .sort(([, a], [, b]) => a.length - b.length);
  return suffixed[0]?.[0];
}

// Grenton room objects from the vCLU, found by a name prefix: HF_<room> floor heating circuits (thermostat outputs
// that drive the manifold actuators, switch or binary_sensor; CO_<room>, the Polish abbreviation, also works) and TH_<room> thermostats (climate entities, exposed
// in a vCLU module with expose(th, "climate")). Override with grenton.floor_heating / grenton.thermostats: a list
// of entity IDs or { entity_id: name }; null hides the section.
const ROOM_OBJECTS = {
  floor_heating: { prefix: "(?:hf|co)", domains: ["switch", "binary_sensor"] },
  thermostats: { prefix: "th", domains: ["climate"] },
};

const roomName = (hass, entityId, prefix, suffix) => {
  const friendly = hass.states[entityId]?.attributes?.friendly_name ?? "";
  const raw = friendly.match(new RegExp(`(?:^|[\\s_])${prefix}_(\\S+)$`, "i"))?.[1] ?? suffix;
  const words = raw.split("_").filter(Boolean).join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export function grentonRoomObjects(hass, kind, override) {
  const { prefix, domains } = ROOM_OBJECTS[kind];
  const pattern = new RegExp(`(?:^|_)${prefix}_([a-z0-9][a-z0-9_]*)$`);
  if (override === null) return [];
  if (Array.isArray(override))
    return override.map((entity) => {
      const objectId = entity.split(".")[1] ?? entity;
      return { entity, name: roomName(hass, entity, prefix, objectId.match(pattern)?.[1] ?? objectId) };
    });
  if (override && typeof override === "object")
    return Object.entries(override).map(([entity, name]) => ({ entity, name }));
  const found = [];
  for (const entry of Object.values(hass.entities ?? {})) {
    const [domain, objectId] = entry.entity_id.split(".");
    if (entry.hidden || !domains.includes(domain)) continue;
    if (entry.platform && entry.platform !== "mqtt") continue;
    const friendly = slug(hass.states[entry.entity_id]?.attributes?.friendly_name ?? "");
    const match = objectId.match(pattern) ?? friendly.match(pattern);
    if (match) found.push({ entity: entry.entity_id, name: roomName(hass, entry.entity_id, prefix, match[1]) });
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

export const floorHeatingCircuits = (hass, override) => grentonRoomObjects(hass, "floor_heating", override);

export const roomThermostats = (hass, override) => grentonRoomObjects(hass, "thermostats", override);

// Optional house supply meter (Hager); set grid_meter: true or { ... } on the strategy. Not used on the drawing.
export function gridMeterEntities(hass, override = {}) {
  if (override === null) return {};
  const h = findAppliance(hass, APPLIANCES.hager);
  if (!h) return {};
  const pick = (key) => (key in override ? override[key] : h[`sensor.${key}`]);
  return defined({
    energy_import: pick("energy_import"),
    energy_export: pick("energy_export"),
    power: pick("power"),
    power_factor: pick("power_factor"),
    frequency: pick("frequency"),
  });
}

export function grentonEntities(hass, override = {}) {
  return defined(
    Object.fromEntries(
      Object.entries(GRENTON).map(([key, [domains, name]]) => {
        if (key in override) return [key, override[key]];
        const aliases = GRENTON_NAME_ALIASES[key];
        const names = aliases ? [name, ...aliases] : [name];
        return [key, findGrentonAny(hass, names, domains)];
      }),
    ),
  );
}

const FULL = { columns: "full" };

const heading = (text, icon) => ({ type: "heading", heading: text, icon });

const tile = (entity, options = {}) => entity && { type: "tile", entity, ...options };

const activeOnly = (entity, state = { state: "on" }) =>
  tile(entity, {
    visibility: [{ condition: "state", entity, ...state }],
    grid_options: FULL,
  });

// A gauge card shows "Entity is non-numeric" for unknown (the heat pump COP while only the tank
// heater runs) and a warning for unavailable: hide it until there is a number.
const gauge = (entity, options) =>
  entity && {
    type: "gauge",
    entity,
    needle: true,
    min: 0,
    ...options,
    visibility: [{ condition: "state", entity, state_not: ["unknown", "unavailable"] }],
  };

const named = (pairs) =>
  pairs.filter(([entity]) => entity).map(([entity, name]) => ({ entity, name }));

const history = (title, pairs) => {
  const entities = named(pairs);
  return entities.length
    ? { type: "history-graph", title, hours_to_show: 24, entities, grid_options: FULL }
    : null;
};

const section = (title, icon, cards, options = {}) => {
  const present = cards.filter(Boolean);
  return present.length
    ? { type: "grid", ...options, cards: [heading(title, icon), ...present] }
    : null;
};

const badges = (entities) =>
  entities.filter(Boolean).map((entity) => ({ type: "entity", entity }));

const missing = (appliance) => ({
  type: "grid",
  cards: [
    heading(appliance.name, "mdi:alert-circle-outline"),
    {
      type: "markdown",
      content:
        `No ${appliance.name} found. Install the [${appliance.repo}](${REPOS}/${appliance.repo}) ` +
        "integration, add the device, and reload this page.",
    },
  ],
});

const view = (title, path, icon, viewBadges, sections) => ({
  title,
  path,
  icon,
  type: "sections",
  max_columns: 4,
  badges: viewBadges,
  sections: sections.filter(Boolean),
});

export const HYDRAULIC_CARD = "heatpump-hydraulic-card";
export const HEAT_PUMP_CARD = "comfort-heat-pump-card";
const HYDRAULIC_CARD_REPO = "https://github.com/Sturmi77/heatpump-hydraulic-card";

const defined = (entries) =>
  Object.fromEntries(Object.entries(entries).filter(([, value]) => value));

// Overrides replace generated options; their entities are merged key by key, null removes one.
const merge = (generated, override = {}) => ({
  ...generated,
  ...override,
  entities: { ...generated.entities, ...override.entities },
});

export function heatPumpCardConfig(e, hass, override, grenton = {}) {
  const curveActive = hass.states[e["binary_sensor.zone1_curve_enabled"]]?.state === "on";
  const zone2 = Boolean(e["binary_sensor.zone2"]);
  // Outdoor voltage x current (VA); the unit does not report active watts. Good enough for power/grid on the drawing.
  const electrical = e["sensor.outdoor_apparent_power"];
  const waterTarget = curveActive ? e["sensor.zone1_curve_target"] : e["sensor.zone1_water_setpoint"];
  const generated = {
    type: `custom:${HYDRAULIC_CARD}`,
    title: APPLIANCES.aquami.name,
    hc_type: "underfloor",
    hc_count: zone2 ? 2 : 1,
    primary_pump: true,
    ...(e["binary_sensor.external_pump"] && { hc_pump_name: "External pump" }),
    timeline: true,
    // The Aquami reports Off, Cooling or Heating; hot water shows through the 3-way valve.
    mode_map: { off: "off", heating: "heating", cooling: "cooling" },
    entities: defined({
      mode: e["sensor.operating_mode"],
      compressor: e["binary_sensor.compressor"],
      compressor_speed: e["sensor.compressor_frequency"],
      fan_speed: e["sensor.fan_speed"],
      defrost: e["binary_sensor.defrost"],
      heat: e["sensor.heat_output"],
      flow: e["sensor.total_water_outlet_temperature"] ?? e["sensor.water_outlet_temperature"],
      return: e["sensor.water_inlet_temperature"],
      volume: e["sensor.water_flow"],
      primary_pump_state: e["binary_sensor.internal_pump"],
      outdoor: e["sensor.outdoor_temperature"],
      valve: e["binary_sensor.three_way_valve"],
      heater: e["binary_sensor.backup_heater_1"],
      // Tank electric heater (TBH): drawn as a rod in the hot water tank, apart from the backup heater.
      dhw_heater: e["binary_sensor.tank_heater"],
      dhw_top: e["sensor.tank_temperature"],
      dhw_target: e["sensor.tank_setpoint"],
      buffer_top: e["sensor.buffer_tank_upper_temperature"],
      buffer_bottom: e["sensor.buffer_tank_lower_temperature"],
      hc_pump: e["binary_sensor.external_pump"],
      hc_setpoint: waterTarget,
      // The Aquami has no set point of its own for the buffer: it heats the buffer to the water target.
      buffer_target: waterTarget,
      room: e["sensor.room_temperature"],
      room_target: e["sensor.room_setpoint"],
      hc2_flow: zone2 && e["sensor.zone2_water_temperature"],
      hc2_setpoint: zone2 && e["sensor.zone2_water_setpoint"],
      // House loop: the Grenton output that drives the circulation pump; else the Aquami P_d output bit.
      circulation: grenton.dhw_circulation_pump ?? e["binary_sensor.return_pump"],
      hours: e["sensor.compressor_hours"],
      energy_total: e["sensor.energy_consumption"],
      heat_total: e["sensor.heat_energy"],
      hot_gas: e["sensor.discharge_temperature"],
      suction_temp: e["sensor.suction_temperature"],
      cond_temp: e["sensor.condenser_temperature"],
      liquid_temp: e["sensor.refrigerant_liquid_temperature"],
      eev: e["sensor.expansion_valve"],
      power: electrical,
      grid: electrical,
    }),
    errors: [e["binary_sensor.problem"]].filter(Boolean),
    badges: named([
      [e["binary_sensor.silent_mode"], "Silent"],
      [e["binary_sensor.eco"], "ECO"],
      [e["binary_sensor.disinfection"], "Disinfection"],
      [e["binary_sensor.anti_freeze"], "Anti-freeze"],
    ]).map(({ entity, name }) => ({ entity, label: name })),
    details: [
      e["sensor.outdoor_current"],
      e["sensor.outdoor_voltage"],
      e["sensor.lifetime_cop"],
    ].filter(Boolean),
    tile_sources: defined({
      energy: e["sensor.energy_consumption"],
      heat: e["sensor.heat_energy"],
    }),
    tiles: [
      e["sensor.cop"] && { entity: e["sensor.cop"], name: "COP" },
      "cop_total:today",
      "energy:today",
      "heat:today",
      "cop_total:month",
      "defrosts:today",
      "hours",
      // SG and EVU arrive as one signal: EVU on is Free, SG on Normal, neither High price.
      e["sensor.electricity"] && { entity: e["sensor.electricity"], name: "Smart grid (SG/EVU)" },
      // The card's system pressure is the heating circuit; the house cold-water inlet gets a tile instead.
      grenton.water_pressure && { entity: grenton.water_pressure, name: "Water inlet", decimals: 1 },
      grenton.water_valve && { entity: grenton.water_valve, name: "Water valve" },
    ].filter(Boolean),
  };
  const card = merge(generated, override);
  // The Hydraulic Card colours a buffer like a hot water tank, blue to red from 20 to 58 °C, so floor heating water looks cold.
  if (card.hc_type === "underfloor" && !card.buffer_scale) {
    const fahrenheit = hass.config?.unit_system?.temperature === "°F";
    card.buffer_scale = fahrenheit ? [59, 104] : [15, 40];
  }
  return withBufferTarget(card, override?.entities);
}

// The Hydraulic Card has no buffer target. When there is one to show, our wrapper draws it.
function withBufferTarget(card, own = {}) {
  const { buffer_target, ...entities } = card.entities;
  const shown = buffer_target && !entities.buffer_mode && (entities.buffer_top || card.buffer);
  if (!shown) return { ...card, entities };
  const drawn = { ...card.entities };
  // The same target above the circuit's pump reads like a value of the pump: show it once, below the tank.
  if (!own.hc_setpoint && drawn.hc_setpoint === buffer_target) delete drawn.hc_setpoint;
  return { ...card, type: `custom:${HEAT_PUMP_CARD}`, entities: drawn };
}

const drawing = (card) => ({ type: "grid", column_span: 2, cards: [{ ...card, grid_options: FULL }] });

const heatingCurveSection = (e, zone, override) => {
  const card = heatingCurveCardConfig(e, zone);
  if (!card.entities.target && !card.entities.setpoint) return null;
  return {
    type: "grid",
    column_span: 2,
    cards: [heading(`Heating curve zone ${zone}`, "mdi:chart-bell-curve-cumulative"), { ...merge(card, override), grid_options: FULL }],
  };
};

const hydraulicMissing = () => ({
  type: "grid",
  column_span: 2,
  cards: [
    {
      type: "markdown",
      content:
        "The heat pump drawing needs the **Heat Pump Hydraulic Card**: in HACS search for it, download it, " +
        `and reload the browser ([repository](${HYDRAULIC_CARD_REPO})).`,
    },
  ],
});

export function heatPumpView(hass, options = {}) {
  const e = findAppliance(hass, APPLIANCES.aquami);
  const grenton = options.grenton ?? {};
  const grid = options.grid ?? {};
  const floor = options.floorHeating ?? [];
  const thermostats = options.thermostats ?? [];
  if (!e) return view("Heat pump", "heat-pump", "mdi:heat-pump", [], [missing(APPLIANCES.aquami)]);
  return view(
    "Heat pump",
    "heat-pump",
    "mdi:heat-pump",
    badges([e["sensor.operating_mode"], e["sensor.outdoor_temperature"], e["sensor.cop"], e["sensor.electricity"]]),
    [
      options.hydraulicCard
        ? drawing(heatPumpCardConfig(e, hass, options.heatPumpCard, grenton))
        : hydraulicMissing(),
      section("Status", "mdi:information-outline", [
        activeOnly(e["binary_sensor.problem"]),
        activeOnly(e["sensor.fault"], { state_not: "none" }),
        tile(e["binary_sensor.running"]),
        tile(e["binary_sensor.compressor"]),
        tile(e["sensor.operating_mode"]),
        tile(e["sensor.mode_setting"]),
        tile(e["sensor.electricity"], { name: "Smart grid (SG/EVU)" }),
        tile(e["binary_sensor.smart_grid"]),
        tile(e["binary_sensor.defrost"]),
        tile(e["binary_sensor.silent_mode"]),
        tile(e["binary_sensor.eco"]),
        tile(e["binary_sensor.three_way_valve"]),
      ]),
      section("Heating zone 1", "mdi:radiator", [
        tile(e["binary_sensor.zone1"]),
        tile(e["binary_sensor.zone1_curve_enabled"]),
        tile(e["sensor.water_outlet_temperature"]),
        tile(e["sensor.water_inlet_temperature"]),
        tile(e["sensor.total_water_outlet_temperature"]),
        tile(e["sensor.zone1_water_setpoint"]),
        tile(e["sensor.zone1_curve_target"]),
        tile(e["sensor.zone1_curve"]),
        tile(e["sensor.room_temperature"]),
        tile(e["sensor.room_setpoint"]),
        tile(e["sensor.water_flow"]),
      ]),
      heatingCurveSection(e, 1, options.heatingCurveCard),
      // Room temperature and set point of each Grenton thermostat, read only.
      section(
        "Room thermostats",
        "mdi:thermostat",
        thermostats.map(({ entity, name }) =>
          tile(entity, { name, state_content: ["current_temperature", "temperature"] }),
        ),
      ),
      section(
        "Floor heating circuits",
        "mdi:heating-coil",
        floor.length
          ? [
              ...floor.map(({ entity, name }) => tile(entity, { name })),
              history(
                "Floor heating circuits (24 h)",
                floor.map(({ entity, name }) => [entity, name]),
              ),
            ]
          : [],
      ),
      section("Heating zone 2", "mdi:radiator", [
        tile(e["binary_sensor.zone2"]),
        tile(e["binary_sensor.zone2_curve_enabled"]),
        tile(e["sensor.zone2_water_temperature"]),
        tile(e["sensor.zone2_water_setpoint"]),
        tile(e["sensor.zone2_curve_target"]),
        tile(e["sensor.zone2_curve"]),
      ]),
      heatingCurveSection(e, 2, options.heatingCurveCard),
      section("Hot water", "mdi:water-boiler", [
        tile(e["binary_sensor.hot_water"]),
        tile(e["sensor.fast_dhw"]),
        tile(e["sensor.tank_temperature"]),
        tile(e["sensor.tank_setpoint"]),
        tile(e["binary_sensor.tank_heater"]),
        tile(e["binary_sensor.disinfection"]),
        tile(e["binary_sensor.dhw_recirculation"]),
        tile(grenton.dhw_circulation_pump ?? e["binary_sensor.return_pump"], { name: "Circulation pump" }),
        tile(grenton.dhw_circulation_pump && e["binary_sensor.return_pump"], {
          name: "Hydraulic P_d output",
        }),
      ]),
      section("Buffer tank", "mdi:storage-tank", [
        tile(e["sensor.buffer_tank_upper_temperature"], { name: "Upper temperature" }),
        tile(e["sensor.buffer_tank_lower_temperature"], { name: "Lower temperature" }),
      ]),
      section("Water inlet", "mdi:water-pump", [
        tile(grenton.water_valve, { name: "Water valve" }),
        tile(grenton.water_pressure, { name: "Water inlet pressure" }),
      ]),
      section("Performance", "mdi:speedometer", [
        gauge(e["sensor.cop"], {
          name: "COP",
          max: 7,
          severity: { red: 0, yellow: 2.5, green: 3.5 },
        }),
        gauge(e["sensor.compressor_frequency"], { name: "Compressor", max: 120 }),
        tile(e["sensor.heat_output"]),
        tile(e["sensor.outdoor_apparent_power"]),
        tile(e["sensor.fan_speed"]),
        tile(e["sensor.target_frequency"]),
        tile(e["sensor.discharge_temperature"]),
        tile(e["sensor.condenser_temperature"]),
        tile(e["sensor.suction_temperature"]),
        tile(e["sensor.expansion_valve"]),
        tile(e["sensor.outdoor_current"]),
        tile(e["sensor.outdoor_voltage"]),
      ]),
      section("Pumps and heaters", "mdi:pump", [
        tile(e["binary_sensor.internal_pump"]),
        tile(e["binary_sensor.external_pump"]),
        tile(e["binary_sensor.backup_heater_1"]),
        tile(e["binary_sensor.backup_heater_2"]),
        tile(e["binary_sensor.tank_heater"], { name: "Tank heater (TBH)" }),
        tile(e["binary_sensor.mixing_pump"]),
        tile(e["binary_sensor.anti_freeze"]),
      ]),
      section("Energy", "mdi:lightning-bolt", [
        tile(e["sensor.energy_consumption"], { name: "Heat pump electricity" }),
        tile(e["sensor.heat_energy"]),
        tile(e["sensor.lifetime_cop"]),
        tile(e["sensor.compressor_hours"]),
        tile(grid.energy_import, { name: "House grid import" }),
        tile(grid.energy_export, { name: "House grid export" }),
        e["sensor.energy_consumption"] && {
          type: "statistics-graph",
          title: "Daily energy (30 days)",
          chart_type: "bar",
          period: "day",
          days_to_show: 30,
          stat_types: ["change"],
          entities: named([
            [e["sensor.energy_consumption"], "Heat pump electricity"],
            [e["sensor.heat_energy"], "Heat produced"],
            [grid.energy_import, "House grid import"],
          ]),
          grid_options: FULL,
        },
      ]),
      section(
        "History",
        "mdi:chart-line",
        [
          history("Water temperatures (24 h)", [
            [e["sensor.water_outlet_temperature"], "Outlet"],
            [e["sensor.water_inlet_temperature"], "Inlet"],
            [e["sensor.zone1_curve_target"], "Curve target"],
            [e["sensor.tank_temperature"], "Hot water tank"],
            [e["sensor.buffer_tank_upper_temperature"], "Buffer upper"],
            [e["sensor.buffer_tank_lower_temperature"], "Buffer lower"],
          ]),
          history("Outdoor and compressor (24 h)", [
            [e["sensor.outdoor_temperature"], "Outdoor"],
            [e["sensor.compressor_frequency"], "Compressor"],
            [e["binary_sensor.defrost"], "Defrost"],
          ]),
        ],
        { column_span: 2 },
      ),
    ],
  );
}

export function ventilationView(hass, options = {}) {
  const a = findAppliance(hass, APPLIANCES.airpack);
  const h = findAppliance(hass, APPLIANCES.homevap);
  const sections = [];
  if (a) {
    sections.push(
      drawing(
        merge(
          { type: `custom:${VENTILATION_CARD}`, entities: ventilationEntities(a, h, options.grenton) },
          options.ventilationCard,
        ),
      ),
      section("Heat recovery unit", "mdi:air-filter", [
        activeOnly(a["binary_sensor.error"]),
        activeOnly(a["binary_sensor.warning"]),
        tile(a["binary_sensor.power"]),
        tile(a["binary_sensor.fans"]),
        tile(a["sensor.mode"]),
        tile(a["sensor.season"]),
        tile(a["sensor.special_mode"]),
        tile(a["sensor.airflow_rate_manual"]),
      ]),
      section("Air temperatures", "mdi:thermometer", [
        tile(a["sensor.outside_temperature"]),
        tile(a["sensor.fpx_temperature"]),
        tile(a["sensor.supply_temperature"]),
        tile(a["sensor.exhaust_temperature"]),
        tile(a["sensor.ambient_temperature"]),
      ]),
      section("Heat recovery", "mdi:heat-wave", [
        gauge(a["sensor.heat_recovery_efficiency"], {
          name: "Efficiency",
          max: 100,
          severity: { red: 0, yellow: 60, green: 80 },
        }),
        tile(a["sensor.heat_recovery_power"]),
        tile(a["sensor.bypass"]),
        tile(a["binary_sensor.bypass_damper"]),
        tile(a["binary_sensor.antifreeze"]),
        tile(a["sensor.antifreeze_stage"]),
      ]),
      section("Airflow", "mdi:fan", [
        tile(a["sensor.supply_air_flow"]),
        tile(a["sensor.exhaust_air_flow"]),
        tile(a["sensor.supply_percentage"]),
        tile(a["sensor.exhaust_percentage"]),
      ]),
      section("Filters", "mdi:air-filter", [
        gauge(a["sensor.supply_filter_wear"], {
          name: "Supply filter",
          max: 100,
          needle: false,
          severity: { green: 0, yellow: 70, red: 90 },
        }),
        gauge(a["sensor.exhaust_filter_wear"], {
          name: "Exhaust filter",
          max: 100,
          needle: false,
          severity: { green: 0, yellow: 70, red: 90 },
        }),
        tile(a["sensor.supply_filter_date"]),
        tile(a["sensor.exhaust_filter_date"]),
      ]),
    );
  } else {
    sections.push(missing(APPLIANCES.airpack));
  }
  if (h) {
    const alarms = named([
      [h["binary_sensor.alarm_no_water"], "No water"],
      [h["binary_sensor.alarm_drain_blocked"], "Drain"],
      [h["binary_sensor.alarm_no_airflow"], "Airflow"],
      [h["binary_sensor.alarm_airflow_switch"], "Air switch"],
      [h["binary_sensor.alarm_heater"], "Heater"],
      [h["binary_sensor.alarm_no_air"], "No air"],
      [h["binary_sensor.alarm_no_cooling"], "Cooling"],
      [h["binary_sensor.alarm_service"], "Service"],
    ]);
    sections.push(
      section("Humidifier", "mdi:air-humidifier", [
        activeOnly(h["binary_sensor.problem"]),
        tile(h["binary_sensor.power"]),
        tile(h["sensor.system_mode"]),
        tile(h["sensor.room_humidity"]),
        tile(h["sensor.room_humidity_setpoint"]),
        tile(h["sensor.duct_humidity"]),
        tile(h["sensor.duct_humidity_setpoint"]),
        tile(h["sensor.room_temperature"]),
        tile(h["sensor.duct_temperature"]),
        tile(h["sensor.humidity_demand"]),
        tile(h["sensor.fan_output"]),
        tile(h["sensor.valve_1_output"]),
        tile(h["sensor.valve_2_output"]),
      ]),
      section("Humidifier alarms", "mdi:alert-outline", [
        alarms.length && {
          type: "glance",
          show_state: false,
          columns: 4,
          entities: alarms,
          grid_options: FULL,
        },
        tile(h["sensor.valve_1_cycles"]),
        tile(h["sensor.service_interval"]),
      ]),
    );
  } else {
    sections.push(missing(APPLIANCES.homevap));
  }
  sections.push(
    section(
      "History",
      "mdi:chart-line",
      [
        history("Air temperatures (24 h)", [
          [a?.["sensor.outside_temperature"], "Outside"],
          [a?.["sensor.supply_temperature"], "Supply"],
          [a?.["sensor.exhaust_temperature"], "Extract"],
        ]),
        history("Humidity (24 h)", [
          [h?.["sensor.room_humidity"], "Room"],
          [h?.["sensor.duct_humidity"], "Duct"],
          [h?.["sensor.humidity_demand"], "Demand"],
        ]),
        history("Airflow (24 h)", [
          [a?.["sensor.supply_air_flow"], "Supply"],
          [a?.["sensor.exhaust_air_flow"], "Exhaust"],
        ]),
        history("Extract air quality (24 h)", [
          [options.grenton?.co2, "CO₂ (ppm)"],
          [options.grenton?.voc, "VOC (ppb)"],
        ]),
      ],
      { column_span: 2 },
    ),
  );
  return view(
    "Mechanical Heat Recovery Ventilation",
    "ventilation",
    "mdi:hvac",
    badges([
      a?.["sensor.mode"],
      a?.["sensor.heat_recovery_efficiency"],
      h?.["sensor.room_humidity"],
    ]),
    sections,
  );
}

// The Particle+ is optional, so without one there is no tab at all rather than an install hint.
export function purifierView(hass, options = {}) {
  const p = findAppliance(hass, APPLIANCES.particle);
  if (!p) return null;
  const card = particleCardConfig(p);
  const pm = card.entities;
  return view(
    "Air Purification",
    "air-purification",
    "mdi:air-purifier",
    badges([pm.pm_in, pm.pm_out, p["sensor.particle_mode"]]),
    [
      drawing(merge(card, options.particleCard)),
      section("Air purifier", "mdi:air-purifier", [
        activeOnly(p["binary_sensor.error"]),
        activeOnly(p["binary_sensor.warning"]),
        tile(p["binary_sensor.power"]),
        tile(p["sensor.particle_mode"]),
        tile(p["binary_sensor.filtration_paused"]),
        tile(p["sensor.fan"]),
        tile(pm.pm_in, { name: "In" }),
        tile(pm.pm_out, { name: "Out" }),
        tile(pm.pm_setpoint),
        tile(p["sensor.regulation"]),
      ]),
      section("Purifier filters", "mdi:air-filter", [
        gauge(p["sensor.prefilter_wear"], {
          name: "Pre-filter F7",
          max: 100,
          needle: false,
          severity: { green: 0, yellow: 70, red: 90 },
        }),
        gauge(p["sensor.hepa_wear"], {
          name: "HEPA filter",
          max: 100,
          needle: false,
          severity: { green: 0, yellow: 70, red: 90 },
        }),
        tile(p["sensor.prefilter_pressure_drop"]),
        tile(p["sensor.hepa_pressure_drop"]),
        tile(p["sensor.message"], { grid_options: FULL }),
      ]),
      section(
        "History",
        "mdi:chart-line",
        [history("Particulate matter (24 h)", [[pm.pm_in, "In"], [pm.pm_out, "Out"]])],
        { column_span: 2 },
      ),
    ],
  );
}

// --- Air conditioning ----------------------------------------------------------------------------------

// The units of a Midea CCM18 gateway (ha-midea-ccm18), grouped by device: an indoor unit owns a climate entity,
// the gateway (the whole refrigerant system) owns the diagnostic running sensor, and any other device is an
// outdoor unit. The integration adds only the units online when it starts.
export function airConditioners(hass, platform = APPLIANCES.ccm18.platform) {
  const byDevice = new Map();
  for (const entry of Object.values(hass.entities ?? {})) {
    if (entry.platform !== platform || entry.hidden || !(entry.entity_id in hass.states)) continue;
    const list = byDevice.get(entry.device_id) ?? [];
    list.push(entry);
    byDevice.set(entry.device_id, list);
  }
  const system = { running: null, problem: null, sensors: [] };
  const outdoor = [];
  const indoor = [];
  const classOf = (entry) => hass.states[entry.entity_id]?.attributes?.device_class;
  const of = (entries, domain, deviceClass) =>
    entries.find((entry) => entry.entity_id.startsWith(`${domain}.`) && (!deviceClass || classOf(entry) === deviceClass))?.entity_id ?? null;
  const sensors = (entries) => entries.filter((entry) => entry.entity_id.startsWith("sensor.")).map((entry) => entry.entity_id).sort();
  for (const [device, entries] of byDevice) {
    const climate = of(entries, "climate");
    const running = of(entries, "binary_sensor", "running");
    const problem = of(entries, "binary_sensor", "problem");
    if (climate) {
      const areaId = hass.entities[climate].area_id ?? hass.devices?.[device]?.area_id;
      const area = hass.areas?.[areaId]?.name;
      indoor.push({ device, climate, problem, sensors: sensors(entries), name: area ?? hass.states[climate].attributes?.friendly_name ?? climate });
    } else if (running && entries.find((entry) => entry.entity_id === running).entity_category === "diagnostic") {
      Object.assign(system, { running, problem, sensors: sensors(entries) });
    } else {
      outdoor.push({ device, running, problem, sensors: sensors(entries), name: hass.devices?.[device]?.name_by_user ?? hass.devices?.[device]?.name });
    }
  }
  // Midea numbers its units from 0; the entity IDs carry that number (climate.living_room_midea_1).
  const number = (unit) => Number((unit.climate ?? unit.running ?? "").match(/_(\d+)(?:_|$)/)?.[1] ?? Infinity);
  const order = (a, b) => number(a) - number(b) || a.name.localeCompare(b.name);
  indoor.sort(order);
  outdoor.sort(order);
  outdoor.forEach((unit, n) => { unit.name ??= outdoor.length > 1 ? `Outdoor unit ${n + 1}` : "Outdoor unit"; });
  return indoor.length || system.running || outdoor.length ? { system, outdoor, indoor } : null;
}

const AC_MODES = ["off", "cool", "heat", "dry", "fan_only", "auto"];

const acTile = (unit) =>
  tile(unit.climate, {
    name: unit.name,
    vertical: false,
    features_position: "bottom",
    features: [
      { type: "climate-hvac-modes", hvac_modes: unit.modes ?? AC_MODES },
      { type: "target-temperature" },
      unit.fanModes?.length > 1 && { type: "climate-fan-modes", style: "dropdown", fan_modes: unit.fanModes },
    ].filter(Boolean),
    grid_options: FULL,
  });

// Only with a CCM18 gateway, so a home without one gets no tab.
export function airConditioningView(hass, { acCard = {} } = {}) {
  const found = airConditioners(hass);
  if (!found) return null;
  const { system, outdoor, indoor } = found;
  const names = acCard?.names ?? {};
  for (const unit of indoor) {
    unit.name = names[unit.climate] ?? unit.name;
    const attributes = hass.states[unit.climate].attributes ?? {};
    unit.modes = (attributes.hvac_modes ?? AC_MODES).filter((mode) => AC_MODES.includes(mode));
    unit.fanModes = attributes.fan_modes ?? [];
  }
  const page = view(
    "Air Conditioning",
    "air-conditioning",
    "mdi:air-conditioner",
    badges([system.running, system.problem, ...outdoor.map((unit) => unit.running)]),
    [
      section("System", "mdi:hvac", [
        activeOnly(system.problem),
        ...indoor.map((unit) => activeOnly(unit.problem)),
        ...outdoor.map((unit) => activeOnly(unit.problem)),
        tile(system.running, { name: "Refrigerant system" }),
        {
          type: "markdown",
          content: acSummary(indoor),
          grid_options: FULL,
        },
        ...system.sensors.map((entity) => tile(entity)),
      ]),
      ...outdoor.map((unit) =>
        section(unit.name, "mdi:hvac", [
          tile(unit.running, { name: "Running" }),
          tile(unit.problem, { name: "Problem" }),
          ...unit.sensors.map((entity) => tile(entity)),
        ]),
      ),
      ...indoor.map((unit) =>
        section(unit.name, "mdi:air-conditioner", [
          acTile(unit),
          tile(unit.problem, { name: "Problem" }),
          ...unit.sensors.map((entity) => tile(entity)),
        ]),
      ),
      section(
        "History, 24 h",
        "mdi:chart-line",
        [
          history("Room temperature at the units", indoor.map((unit) => [unit.climate, unit.name])),
          history("Running", [[system.running, "Refrigerant system"], ...outdoor.map((unit) => [unit.running, unit.name])]),
        ],
        { column_span: 2 },
      ),
    ],
  );
  return page;
}

// A markdown template, so the count and the list follow the units without regenerating the dashboard.
function acSummary(indoor) {
  // JSON is a Jinja literal too, and its double quotes keep names with an apostrophe whole.
  const ids = JSON.stringify(indoor.map((unit) => unit.climate));
  const names = JSON.stringify(Object.fromEntries(indoor.map((unit) => [unit.climate, unit.name])));
  return [
    `{% set names = ${names} %}`,
    `{% set on = ${ids} | reject('is_state', 'off') | reject('is_state', 'unavailable') | list %}`,
    "{% if on %}**{{ on | count }} of {{ names | count }} units on**{% else %}**All {{ names | count }} units off**{% endif %}",
    "{%- for id in on %}",
    "- {{ names[id] }}: {{ state_translated(id) | lower }}, {{ state_attr(id, 'temperature') }} °C set, {{ state_attr(id, 'current_temperature') }} °C now",
    "{%- endfor %}",
  ].join("\n");
}

// Only with sensors of the air indoors; outdoor ones alone make no page.
export function airView(hass, { airCard = {}, sunCard = {}, grenton = {} } = {}) {
  const { sensors: overrides, other_rooms: otherRooms, title, comfort } = airCard ?? {};
  const sensors = airSensors(hass, { overrides, otherRooms, grenton });
  if (!sensors.some((sensor) => sensor.place !== "outdoor")) return null;
  const wide = (type, options) => ({ type: "grid", column_span: 3, cards: [{ type: `custom:${type}`, ...options, ...(comfort && { comfort }), sensors, grid_options: FULL }] });
  const { blinds, ...sunOptions } = sunCard ?? {};
  const others = Object.values(hass.states)
    .filter((state) => AIR_OTHER_CLASSES.includes(state.attributes?.device_class) && !hass.entities?.[state.entity_id]?.hidden && !(state.entity_id in (overrides ?? {})))
    .map((state) => state.entity_id)
    .sort();
  const page = view("Air Quality", "air-quality", "mdi:weather-windy", [], [
    wide(AIR_CARD, title && { title }),
    sunCard !== null && { type: "grid", column_span: 3, cards: [{ type: `custom:${SUN_CARD}`, ...sunOptions, blinds: houseBlinds(hass, { overrides: blinds, rotation: sunOptions.house_rotation }), grid_options: FULL }] },
    wide(AIR_ANALYSIS_CARD),
    section("Other air sensors", "mdi:molecule", others.map((entity) => tile(entity)), { column_span: 3 }),
  ]);
  return { ...page, max_columns: 3 };
}

// HACS resources load in parallel, so the hydraulic card may be defined a moment after this strategy runs.
async function cardDefined(name, timeoutMs = 3000) {
  if (typeof customElements === "undefined") return false;
  if (customElements.get(name)) return true;
  return Promise.race([
    customElements.whenDefined(name).then(() => true),
    new Promise((resolve) => setTimeout(() => resolve(false), timeoutMs)),
  ]);
}

export async function generateDashboard(config, hass) {
  const hydraulicCard = await cardDefined(HYDRAULIC_CARD);
  const grenton = grentonEntities(hass, config.grenton);
  const floorHeating = floorHeatingCircuits(hass, config.grenton?.floor_heating);
  const thermostats = roomThermostats(hass, config.grenton?.thermostats);
  const grid =
    config.grid_meter != null
      ? gridMeterEntities(hass, config.grid_meter === true ? {} : config.grid_meter)
      : {};
  return {
    title: config.title ?? "Comfort",
    views: [
      heatPumpView(hass, { hydraulicCard, heatPumpCard: config.heat_pump_card, heatingCurveCard: config.heating_curve_card, grenton, grid, floorHeating, thermostats }),
      ventilationView(hass, { ventilationCard: config.ventilation_card, grenton }),
      purifierView(hass, { particleCard: config.particle_card }),
      airView(hass, { airCard: config.air_card, sunCard: config.sun_card, grenton }),
      airConditioningView(hass, { acCard: config.ac_card }),
    ].filter(Boolean),
  };
}

// --- Ventilation drawing -------------------------------------------------------------------------------

export const VENTILATION_CARD = "comfort-ventilation-card";

export function ventilationEntities(a, h, grenton = {}) {
  return defined({
    co2: grenton.co2,
    voc: grenton.voc,
    outside: a?.["sensor.outside_temperature"],
    ambient: a?.["sensor.ambient_temperature"],
    after_preheater: a?.["sensor.fpx_temperature"],
    supply: a?.["sensor.supply_temperature"],
    extract: a?.["sensor.exhaust_temperature"],
    efficiency: a?.["sensor.heat_recovery_efficiency"],
    recovery_power: a?.["sensor.heat_recovery_power"],
    supply_flow: a?.["sensor.supply_air_flow"],
    exhaust_flow: a?.["sensor.exhaust_air_flow"],
    supply_intensity: a?.["sensor.supply_percentage"],
    exhaust_intensity: a?.["sensor.exhaust_percentage"],
    fans: a?.["binary_sensor.fans"],
    bypass_damper: a?.["binary_sensor.bypass_damper"],
    bypass: a?.["sensor.bypass"],
    mode: a?.["sensor.mode"],
    season: a?.["sensor.season"],
    special_mode: a?.["sensor.special_mode"],
    antifreeze: a?.["binary_sensor.antifreeze"],
    warning: a?.["binary_sensor.warning"],
    error: a?.["binary_sensor.error"],
    supply_filter: a?.["sensor.supply_filter_wear"],
    exhaust_filter: a?.["sensor.exhaust_filter_wear"],
    humidifier_power: h?.["binary_sensor.power"],
    humidifier_mode: h?.["sensor.system_mode"],
    humidifier_problem: h?.["binary_sensor.problem"],
    humidity_demand: h?.["sensor.humidity_demand"],
    duct_humidity: h?.["sensor.duct_humidity"],
    duct_humidity_setpoint: h?.["sensor.duct_humidity_setpoint"],
    room_humidity: h?.["sensor.room_humidity"],
    room_humidity_setpoint: h?.["sensor.room_humidity_setpoint"],
  });
}

export const PARTICLE_CARD = "comfort-particle-card";

// The unit measures either PM2.5 or PM10, so the integration creates only one of each pair.
export function particleCardConfig(p) {
  const pm10 = !p["sensor.pm_outdoor_pm25"] && Boolean(p["sensor.pm_outdoor_pm10"]);
  const pick = (name) => p[`sensor.${name}_${pm10 ? "pm10" : "pm25"}`];
  return {
    type: `custom:${PARTICLE_CARD}`,
    pm: pm10 ? "PM10" : "PM2.5",
    entities: defined({
      pm_in: pick("pm_outdoor"),
      pm_out: pick("pm_indoor"),
      pm_setpoint: pick("pm_setpoint"),
      prefilter: p["sensor.prefilter_wear"],
      hepa: p["sensor.hepa_wear"],
      fan: p["sensor.fan"],
      power: p["binary_sensor.power"],
      mode: p["sensor.particle_mode"],
      paused: p["binary_sensor.filtration_paused"],
      message: p["sensor.message"],
      warning: p["binary_sensor.warning"],
      error: p["binary_sensor.error"],
    }),
  };
}

export const HEATING_CURVE_CARD = "comfort-heating-curve-card";

// The four points of curve 9 are shared by both zones; everything else is per zone.
export function heatingCurveCardConfig(e, zone = 1) {
  return {
    type: `custom:${HEATING_CURVE_CARD}`,
    zone,
    entities: defined({
      outdoor: e["sensor.outdoor_temperature"],
      target: e[`sensor.zone${zone}_curve_target`],
      setpoint: e[`sensor.zone${zone}_water_setpoint`],
      curve: e[`sensor.zone${zone}_curve`],
      active: e[`binary_sensor.zone${zone}_curve_enabled`],
      mode: e["sensor.operating_mode"],
      mode_setting: e["sensor.mode_setting"],
      cold_outdoor: e["sensor.curve9_cold_outdoor"],
      cold_water: e["sensor.curve9_cold_water"],
      warm_outdoor: e["sensor.curve9_warm_outdoor"],
      warm_water: e["sensor.curve9_warm_water"],
      outdoor_min: e["sensor.heating_outdoor_min"],
      outdoor_max: e["sensor.heating_outdoor_max"],
    }),
  };
}

// Water temperature of curve 9 at an outdoor temperature: a straight line between the cold and the warm point,
// level outside them. The unit swaps the two outdoor temperatures when they are set the wrong way round.
export function heatingCurveWater({ coldOutdoor, coldWater, warmOutdoor, warmWater }, outdoor) {
  if (![coldOutdoor, coldWater, warmOutdoor, warmWater, outdoor].every(Number.isFinite)) return NaN;
  const cold = Math.min(coldOutdoor, warmOutdoor);
  const warm = Math.max(coldOutdoor, warmOutdoor);
  if (outdoor <= cold) return coldWater;
  if (outdoor >= warm) return warmWater;
  return coldWater + ((warmWater - coldWater) * (outdoor - cold)) / (warm - cold);
}

// European Air Quality Index (EEA, 2024 bands): upper limits in µg/m³ of Good, Fair, Moderate, Poor and Very poor;
// above the last one is Extremely poor. Good and Fair in green and lime (the air quality greens of the ventilation
// drawing) instead of the index's cyan and teal.
const EAQI_LIMITS = { "PM2.5": [5, 15, 50, 90, 140], PM10: [15, 45, 120, 195, 270] };
const EAQI_COLORS = ["#16a34a", "#84cc16", "#f0e641", "#ff5050", "#960032", "#7d2181"];

export function pmColor(value, kind = "PM2.5") {
  if (!Number.isFinite(value)) return "var(--disabled-text-color, #9e9e9e)";
  const limits = EAQI_LIMITS[kind] ?? EAQI_LIMITS["PM2.5"];
  const level = limits.findIndex((limit) => value <= limit);
  return EAQI_COLORS[level === -1 ? limits.length : level];
}

// Indoor air: CO2 by the EN 13779 classes IDA 1-3 at 400 ppm outdoors (800, 1000, 1400 ppm); TVOC by the
// UBA guide levels 1-2, 3 and 4 (1, 3 and 10 mg/m³ = 220, 660 and 2200 ppb). Upper limits of Good, Fair and
// Poor; above the last one is Very poor.
const AIR_LIMITS = { co2: [800, 1000, 1400], voc: [220, 660, 2200] };
const AIR_COLORS = ["#16a34a", "#84cc16", "#f59e0b", "#dc2626"];

export function airQualityColor(value, kind) {
  if (!Number.isFinite(value)) return "var(--disabled-text-color, #9e9e9e)";
  const level = AIR_LIMITS[kind].findIndex((limit) => value <= limit);
  return AIR_COLORS[level === -1 ? AIR_LIMITS[kind].length : level];
}

const TEMP_MIN = -10;
const TEMP_MAX = 30;

export function temperatureColor(value) {
  if (!Number.isFinite(value)) return "var(--disabled-text-color, #9e9e9e)";
  const ratio = Math.min(1, Math.max(0, (value - TEMP_MIN) / (TEMP_MAX - TEMP_MIN)));
  return `hsl(${Math.round(220 - 220 * ratio)}, 75%, 50%)`;
}

// With balanced flows the extract air loses what the outdoor air gains in the exchanger.
export function estimateExhaust({ hxIn, supply, extract, supplyFlow, exhaustFlow, bypass }) {
  if (![hxIn, supply, extract].every(Number.isFinite)) return NaN;
  if (bypass) return extract;
  const ratio =
    Number.isFinite(supplyFlow) && Number.isFinite(exhaustFlow) && exhaustFlow > 0
      ? supplyFlow / exhaustFlow
      : 1;
  return extract - (supply - hxIn) * ratio;
}

const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Same steps as the efficiency gauge on the page: red below 60 %, amber below 80 %, green from 80 %.
export const efficiencyColor = (efficiency) =>
  !Number.isFinite(efficiency)
    ? "var(--disabled-text-color, #9e9e9e)"
    : efficiency >= 80 ? "#16a34a" : efficiency >= 60 ? "#f59e0b" : "#dc2626";

const wearColor = (wear) =>
  !Number.isFinite(wear) ? "var(--disabled-text-color, #9e9e9e)" : wear >= 90 ? "#dc2626" : wear >= 70 ? "#f59e0b" : "#16a34a";

const VENTILATION_STYLE = `
  ha-card { padding: 12px 12px 8px; }
  .header { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 4px; }
  .title { font-size: 1.15em; font-weight: 500; margin-right: auto; }
  .chip { border-radius: 12px; padding: 2px 10px; font-size: 0.85em; cursor: pointer;
    background: var(--secondary-background-color); color: var(--primary-text-color); }
  .chip.alert { background: #dc2626; color: #fff; }
  .chip.on { background: var(--primary-color); color: var(--text-primary-color, #fff); }
  svg { width: 100%; height: auto; display: block; }
  text { fill: var(--primary-text-color); font-size: 13px; font-family: inherit; }
  text.small { fill: var(--secondary-text-color); font-size: 11px; }
  text.big { font-size: 18px; font-weight: 600; }
  [data-entity] { cursor: pointer; }
  .unit { fill: var(--secondary-background-color); stroke: var(--divider-color, #ccc); }
  .hx { fill: var(--card-background-color, #fff); stroke: var(--secondary-text-color); stroke-width: 1.5; }
  .dash { fill: none; stroke: rgba(255,255,255,.85); stroke-width: 3; stroke-linecap: round;
    stroke-dasharray: 2 16; animation: flow var(--speed, 2s) linear infinite; }
  .fan { fill: var(--card-background-color, #fff); stroke: var(--secondary-text-color); stroke-width: 1.5; }
  .blades { fill: var(--secondary-text-color); transform-box: view-box; }
  .spin { animation: spin var(--fan, 2s) linear infinite; }
  .bypass { fill: none; stroke-width: 6; stroke-linecap: round; }
  .bypass.closed { stroke: var(--disabled-text-color, #9e9e9e); opacity: 0.45; }
  .damper { fill: var(--card-background-color, #fff); stroke: var(--secondary-text-color); stroke-width: 1.5; }
  .blade { stroke: var(--secondary-text-color); stroke-width: 2.5; stroke-linecap: round; }
  .heater { fill: var(--card-background-color, #fff); stroke: var(--secondary-text-color); stroke-width: 1.5; }
  .coil { fill: none; stroke: var(--secondary-text-color); stroke-width: 1.5; stroke-linecap: round;
    stroke-linejoin: round; }
  .heater.on, .coil.on { stroke: #ea580c; }
  .track { fill: var(--card-background-color, #fff); stroke: var(--secondary-text-color); stroke-width: 1; }
  .filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 6px 16px;
    padding: 6px 4px 0; font-size: 0.9em; color: var(--secondary-text-color); }
  .bar { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 8px; cursor: pointer; }
  .bar-track { height: 8px; border-radius: 4px; background: var(--secondary-background-color); overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 4px; }
  .humidifier { fill: var(--card-background-color, #fff); stroke: #0ea5e9; stroke-width: 1.5; }
  .humidifier.off { stroke: var(--disabled-text-color, #9e9e9e); }
  .house { fill: var(--card-background-color, #fff); stroke: var(--secondary-text-color); stroke-width: 1.5;
    stroke-linejoin: round; }
  text.aq { font-size: 11px; }
  .grid-line { stroke: var(--divider-color, #ccc); stroke-width: 1; }
  .curve-line { fill: none; stroke: var(--primary-color, #03a9f4); stroke-width: 2.5; stroke-linecap: round;
    stroke-linejoin: round; }
  .curve-line.off { stroke: var(--disabled-text-color, #9e9e9e); }
  .curve-point { fill: var(--card-background-color, #fff); stroke: var(--primary-color, #03a9f4); stroke-width: 2; }
  .curve-point.off { stroke: var(--disabled-text-color, #9e9e9e); }
  .guide { fill: none; stroke: #ea580c; stroke-width: 1.5; stroke-dasharray: 4 4; }
  .now { fill: #ea580c; stroke: var(--card-background-color, #fff); stroke-width: 2; }
  .halo { paint-order: stroke; stroke: var(--card-background-color, #fff); stroke-width: 4; stroke-linejoin: round; }
  .hit { fill: transparent; }
  .note { padding: 4px; font-size: 0.9em; color: var(--secondary-text-color); }
  .params { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 4px 16px;
    padding: 6px 4px 0; font-size: 0.9em; color: var(--secondary-text-color); }
  .param { display: flex; justify-content: space-between; gap: 8px; }
  .param b { color: var(--primary-text-color); font-weight: 500; white-space: nowrap; }
  .drop-text { fill: #fff; font-size: 11px; font-weight: 600; }
  @keyframes flow { to { stroke-dashoffset: -36; } }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .dash, .spin { animation: none; } }
`;

const fanSvg = (x, y, spinning, style = "") => `
  <g style="${style}">
    <circle class="fan" cx="${x}" cy="${y}" r="17"/>
    <g class="blades${spinning ? " spin" : ""}" style="transform-origin:${x}px ${y}px">
      <path d="M${x},${y} q-4,-13 0,-14 q5,1 0,14 z"/>
      <path d="M${x},${y} q-4,-13 0,-14 q5,1 0,14 z" transform="rotate(120 ${x} ${y})"/>
      <path d="M${x},${y} q-4,-13 0,-14 q5,1 0,14 z" transform="rotate(240 ${x} ${y})"/>
    </g>
  </g>`;

const ElementBase = typeof HTMLElement === "undefined" ? class {} : HTMLElement;

export const AVERAGE_MS = 60000;

// Time-weighted mean over the window ending at now; each value holds until the next sample.
export function windowMean(samples, now, windowMs = AVERAGE_MS) {
  let sum = 0;
  let weight = 0;
  samples.forEach(({ t, value }, i) => {
    const start = Math.max(t, now - windowMs);
    const end = samples[i + 1]?.t ?? now;
    if (end > start && Number.isFinite(value)) {
      sum += value * (end - start);
      weight += end - start;
    }
  });
  return weight > 0 ? sum / weight : samples.at(-1)?.value ?? NaN;
}

class DrawingCard extends ElementBase {
  // Keys whose readings change every few seconds: shown as the mean of the last minute, refreshed once a minute,
  // because every redraw restarts the animations.
  get _averaged() {
    return [];
  }

  connectedCallback() {
    if (this._averaged.length && !this._timer) {
      this._timer = setInterval(() => {
        this._shown = null;
        this._render();
      }, AVERAGE_MS);
    }
  }

  disconnectedCallback() {
    clearInterval(this._timer);
    this._timer = null;
  }

  _averagedState(key, state, now) {
    const samples = ((this._samples ??= {})[key] ??= []);
    const value = Number.parseFloat(state?.state);
    const last = samples.at(-1);
    if (!last || !Object.is(last.value, value)) samples.push({ t: now, value });
    while (samples.length > 1 && samples[1].t <= now - AVERAGE_MS) samples.shift();
    const shown = (this._shown ??= {});
    if (!(key in shown)) shown[key] = windowMean(samples, now);
    return state && Number.isFinite(shown[key]) ? { ...state, state: String(shown[key]) } : state;
  }

  static getStubConfig() {
    return {};
  }

  setConfig(config) {
    this._config = config ?? {};
    this._signature = null;
    if (this._hass) this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  getCardSize() {
    return 7;
  }

  getGridOptions() {
    return { columns: "full", min_columns: 6 };
  }

  _render() {
    if (!this._hass || !this._config) return;
    const entities = this._entities();
    const now = Date.now();
    const states = Object.fromEntries(
      Object.entries(entities).map(([key, id]) => {
        const state = this._hass.states[id];
        return [key, this._averaged.includes(key) ? this._averagedState(key, state, now) : state];
      }),
    );
    const signature = JSON.stringify([
      this._hass.themes?.darkMode,
      ...Object.values(states).map((s) => (s ? [s.entity_id, s.state] : null)),
    ]);
    if (signature === this._signature) return;
    this._signature = signature;
    this._paint(this._html(entities, states));
  }

  get _style() {
    return VENTILATION_STYLE;
  }

  _paint(html) {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" });
      this.shadowRoot.addEventListener("click", (event) => {
        // A tap on an explained term shows its tooltip only.
        const target = event.composedPath().find((node) => node.dataset?.entity || node.classList?.contains("term"));
        if (!target?.dataset.entity) return;
        const moreInfo = new Event("hass-more-info", { bubbles: true, composed: true });
        moreInfo.detail = { entityId: target.dataset.entity };
        this.dispatchEvent(moreInfo);
      });
    }
    this.shadowRoot.innerHTML = `<style>${this._style}</style>${html}`;
  }

  _tools(entities, states) {
    const num = (key) => Number.parseFloat(states[key]?.state);
    const on = (key) => states[key]?.state === "on";
    const text = (key) => {
      const s = states[key];
      if (!s || ["unknown", "unavailable"].includes(s.state)) return "–";
      if (this._hass.formatEntityState) return this._hass.formatEntityState(s);
      const unit = s.attributes?.unit_of_measurement;
      return unit ? `${s.state} ${unit}` : s.state;
    };
    const ref = (key) => (entities[key] ? ` data-entity="${escapeHtml(entities[key])}"` : "");
    const label = (key, x, y, prefix, anchor = "start", cls = "") =>
      entities[key]
        ? `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${cls}"${ref(key)}>${escapeHtml(prefix)}${escapeHtml(text(key))}</text>`
        : "";
    const wear = (key) => Math.min(100, Math.max(0, num(key) || 0));
    const wearBar = (key, name) =>
      entities[key]
        ? `<div class="bar"${ref(key)}>
            <span>${escapeHtml(name)}</span>
            <div class="bar-track"><div class="bar-fill" style="width:${wear(key)}%;background:${wearColor(num(key))}"></div></div>
            <span>${escapeHtml(text(key))}</span>
          </div>`
        : "";
    return { num, on, text, ref, label, wear, wearBar };
  }
}

export class ComfortVentilationCard extends DrawingCard {
  get _averaged() {
    return ["co2", "voc"];
  }

  _entities() {
    if (this._config.entities) return this._config.entities;
    return ventilationEntities(
      findAppliance(this._hass, APPLIANCES.airpack),
      findAppliance(this._hass, APPLIANCES.homevap),
      grentonEntities(this._hass),
    );
  }

  _html(entities, states) {
    const { num, on, text, ref, label, wear, wearBar } = this._tools(entities, states);
    const outside = num("outside");
    const hxIn = Number.isFinite(num("after_preheater")) ? num("after_preheater") : outside;
    const supply = num("supply");
    const extract = num("extract");
    const bypassOpen = on("bypass_damper");
    const exhaust = estimateExhaust({
      hxIn,
      supply,
      extract,
      supplyFlow: num("supply_flow"),
      exhaustFlow: num("exhaust_flow"),
      bypass: bypassOpen,
    });
    const fansOn = entities.fans ? on("fans") : true;
    const flowSeconds = (key) => {
      const intensity = num(key);
      return Number.isFinite(intensity) && intensity > 0 ? Math.max(0.6, 120 / intensity) : 3;
    };
    const supplyStyle = `--speed:${flowSeconds("supply_intensity")}s;--fan:${flowSeconds("supply_intensity") / 2}s`;
    const exhaustStyle = `--speed:${flowSeconds("exhaust_intensity")}s;--fan:${flowSeconds("exhaust_intensity") / 2}s`;
    // Order along the air, as on the AirPack's own panel: intake filter, FPX pre-heater, fan; extract filter, fan.
    const fan = (x, style) => fanSvg(x, 95, fansOn, style);
    const filter = (key, x) =>
      entities[key]
        ? `<g${ref(key)}><title>${escapeHtml(text(key))}</title>
            <rect class="track" x="${x - 4}" y="83" width="8" height="24" rx="2"/>
            <rect x="${x - 4}" y="${107 - (24 * wear(key)) / 100}" width="8" height="${(24 * wear(key)) / 100}" rx="2" fill="${wearColor(num(key))}"/>
          </g>`
        : "";
    const heaterKey = ["antifreeze", "after_preheater"].find((key) => entities[key]);
    // Shows the unit's anti-freeze flag as it is; the AirPack has no register for the heater itself.
    const heaterOn = on("antifreeze") ? " on" : "";
    const fpxState = { on: " on", off: " off" }[states.antifreeze?.state] ?? "";
    const heater = heaterKey
      ? `<g${ref(heaterKey)}><title>FPX anti-freeze system${fpxState}</title>
          <rect class="heater${heaterOn}" x="105" y="84" width="22" height="22" rx="3"/>
          <path class="coil${heaterOn}" d="M108,95 L110,95 L112,89 L115,101 L118,89 L121,101 L123,95 L124,95"/>
          <text x="113" y="118" text-anchor="middle" class="small">FPX${fpxState}</text>
        </g>`
      : "";
    const filters = wearBar("supply_filter", "Supply filter") + wearBar("exhaust_filter", "Extract filter");

    const humidifier = entities.humidifier_mode || entities.duct_humidity;
    const humidifierOn = entities.humidifier_power ? on("humidifier_power") : true;
    const outdoorPath = "M20,95 L180,95 L280,205 L500,205";
    const extractPath = "M500,95 L280,95 L180,205 L20,205";
    // The bypass leaves the outdoor duct before the exchanger and runs along the bottom of the unit, under the
    // other ducts, to the supply duct; the damper sits on its bottom run at (236, 235).
    const bypassPath = "M172,95 L172,223 Q172,235 184,235 L288,235 Q300,235 300,223 L300,205";
    const bypassAngle = bypassOpen ? 0 : 90;
    const hxPoints = "230,108 272,150 230,192 188,150";
    const efficiency = num("efficiency");
    const efficiencyLevel = Number.isFinite(efficiency) ? Math.min(100, Math.max(0, efficiency)) : 0;
    const bypassState = entities.bypass_damper ? (bypassOpen ? "open" : "closed") : "–";
    // The unit's remote sensor (TO) hangs in the room where the unit stands, outside the unit box.
    const ambient = num("ambient");
    const roomSensor = entities.ambient
      ? `<g${ref("ambient")}><title>Unit room temperature ${escapeHtml(text("ambient"))}</title>
          <rect class="track" x="162" y="16" width="6" height="26" rx="3"/>
          <circle class="damper" cx="165" cy="44" r="6.5"/>
          <circle cx="165" cy="44" r="4" fill="${temperatureColor(ambient)}"/>
          <rect x="163.5" y="22" width="3" height="22" rx="1.5" fill="${temperatureColor(ambient)}"/>
          <text x="178" y="28" class="small">environment</text>
          <text x="178" y="46">${escapeHtml(text("ambient"))}</text>
        </g>`
      : "";
    // A CO2/VOC sensor in the extract duct, in a house at the rooms' end of the duct; the vCLU gives its readings
    // without a unit.
    const airQuality = (key, y, name, unit, title) => {
      if (!entities[key]) return "";
      const value = num(key);
      const shown = Number.isFinite(value)
        ? `${Math.round(value)} ${states[key]?.attributes?.unit_of_measurement ?? unit}`
        : "–";
      return `<g${ref(key)}><title>${escapeHtml(title)} ${escapeHtml(shown)}</title>
          <circle cx="439" cy="${y - 4}" r="4.5" fill="${airQualityColor(value, key)}"/>
          <text x="447" y="${y}" class="aq">${escapeHtml(name)} ${escapeHtml(shown)}</text>
        </g>`;
    };
    const roomAir =
      entities.co2 || entities.voc
        ? `<path class="house" d="M430,121 L474,103 L518,121 L518,158 L430,158 Z"/>
          ${airQuality("co2", 138, "CO₂", "ppm", "Extract air CO₂, mean of the last minute:")}
          ${airQuality("voc", 153, "VOC", "ppb", "Extract air VOC, mean of the last minute:")}`
        : "";
    const showDashes = fansOn;
    // The room air box fills the space between the ducts, so the supply labels go below the supply duct and the
    // room humidity target under the humidifier.
    const supplyTop = 232;
    const height = 300;

    const chips = [
      entities.error && on("error") && `<span class="chip alert"${ref("error")}>Error</span>`,
      entities.warning && on("warning") && `<span class="chip alert"${ref("warning")}>Warning</span>`,
      entities.humidifier_problem && on("humidifier_problem") &&
        `<span class="chip alert"${ref("humidifier_problem")}>Humidifier alarm</span>`,
      entities.mode && `<span class="chip"${ref("mode")}>${escapeHtml(text("mode"))}</span>`,
      entities.season && `<span class="chip"${ref("season")}>${escapeHtml(text("season"))}</span>`,
      entities.special_mode && states.special_mode?.state !== "none" &&
        `<span class="chip on"${ref("special_mode")}>${escapeHtml(text("special_mode"))}</span>`,
      bypassOpen && `<span class="chip on"${ref("bypass")}>${escapeHtml(entities.bypass ? text("bypass") : "Bypass")}</span>`,
      entities.antifreeze && on("antifreeze") && `<span class="chip on"${ref("antifreeze")}>Anti-freeze</span>`,
    ].filter(Boolean);

    return `
      <ha-card>
        <div class="header">
          <span class="title">${escapeHtml(this._config.title ?? APPLIANCES.airpack.name)}</span>
          ${chips.join("")}
        </div>
        <svg viewBox="0 0 520 ${height}" role="img" aria-label="Heat recovery unit air flows">
          <defs>
            <linearGradient id="g-outdoor" gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="500" y2="0">
              <stop offset="0" stop-color="${temperatureColor(outside)}"/>
              <stop offset="0.19" stop-color="${temperatureColor(outside)}"/>
              <stop offset="0.23" stop-color="${temperatureColor(hxIn)}"/>
              <stop offset="0.35" stop-color="${temperatureColor(hxIn)}"/>
              <stop offset="0.6" stop-color="${temperatureColor(supply)}"/>
              <stop offset="1" stop-color="${temperatureColor(supply)}"/>
            </linearGradient>
            <linearGradient id="g-extract" gradientUnits="userSpaceOnUse" x1="500" y1="0" x2="20" y2="0">
              <stop offset="0" stop-color="${temperatureColor(extract)}"/>
              <stop offset="0.45" stop-color="${temperatureColor(extract)}"/>
              <stop offset="0.7" stop-color="${temperatureColor(exhaust)}"/>
              <stop offset="1" stop-color="${temperatureColor(exhaust)}"/>
            </linearGradient>
            <clipPath id="hx-clip"><polygon points="${hxPoints}"/></clipPath>
          </defs>
          <rect class="unit" x="80" y="55" width="263" height="225" rx="10"/>
          <g${ref("bypass_damper")}><title>Bypass ${bypassState}</title>
            <path class="bypass${bypassOpen ? "" : " closed"}" stroke="${temperatureColor(hxIn)}" d="${bypassPath}"/>
            ${bypassOpen && showDashes ? `<path class="dash" style="${supplyStyle}" d="${bypassPath}"/>` : ""}
            <circle class="damper" cx="236" cy="235" r="8"/>
            <line class="blade" x1="229" y1="235" x2="243" y2="235" transform="rotate(${bypassAngle} 236 235)"/>
            <text x="248" y="228" class="small">bypass</text>
          </g>
          <path d="${extractPath}" fill="none" stroke="url(#g-extract)" stroke-width="14" stroke-linejoin="round" stroke-linecap="round"/>
          ${showDashes ? `<path class="dash" style="${exhaustStyle}" d="${extractPath}"/>` : ""}
          <path d="${outdoorPath}" fill="none" stroke="url(#g-outdoor)" stroke-width="14" stroke-linejoin="round" stroke-linecap="round"/>
          ${showDashes ? `<path class="dash" style="${supplyStyle}" d="${outdoorPath}"/>` : ""}
          <g${ref("efficiency")}>
            <polygon class="hx" points="${hxPoints}"/>
            <rect clip-path="url(#hx-clip)" x="188" y="${192 - 0.84 * efficiencyLevel}" width="84" height="${0.84 * efficiencyLevel}"
              fill="${efficiencyColor(efficiency)}" opacity="0.35"/>
            <polygon points="${hxPoints}" fill="none" stroke="${entities.efficiency ? efficiencyColor(efficiency) : "var(--secondary-text-color)"}" stroke-width="2"/>
          </g>
          ${filter("supply_filter", 94)}
          ${heater}
          ${filter("exhaust_filter", 331)}
          ${fan(151, supplyStyle)}
          ${fan(303, exhaustStyle)}
          ${entities.efficiency ? `<text x="230" y="150" text-anchor="middle" dominant-baseline="central" class="big"${ref("efficiency")}>${escapeHtml(text("efficiency"))}</text>` : ""}
          ${label("recovery_power", 230, 258, "", "middle")}
          <text x="230" y="273" text-anchor="middle" class="small">heat recovery</text>
          ${label("after_preheater", 90, 72, "after pre-heater ", "start", "small")}

          <text x="20" y="62" class="small">Outdoor air</text>
          ${label("outside", 20, 80, "")}
          ${roomSensor}
          <text x="20" y="232" class="small">Exhaust air</text>
          ${Number.isFinite(exhaust) ? `<text x="20" y="250">≈ ${exhaust.toFixed(1)} °C</text>` : ""}
          ${label("supply_intensity", 165, 126, "", "end", "small")}
          ${label("supply_flow", 165, 140, "", "end", "small")}

          <text x="500" y="${entities.room_humidity ? 44 : 62}" text-anchor="end" class="small">Extract air (rooms)</text>
          ${label("extract", 500, entities.room_humidity ? 62 : 80, "", "end")}
          ${label("room_humidity", 500, 80, "RH ", "end")}
          ${roomAir}
          ${
            entities.room_humidity_setpoint
              ? `<g${ref("room_humidity_setpoint")}><title>Room RH target</title>
                  <text x="393" y="250" text-anchor="middle" class="small">target RH</text>
                  <text x="393" y="268" text-anchor="middle">${escapeHtml(text("room_humidity_setpoint"))}</text></g>`
              : ""
          }
          <text x="500" y="${supplyTop}" text-anchor="end" class="small">Supply air</text>
          ${label("supply", 500, supplyTop + 18, "", "end")}
          ${label("duct_humidity", 500, supplyTop + 36, "RH ", "end")}
          ${label("exhaust_intensity", 303, 126, "", "middle", "small")}
          ${label("exhaust_flow", 303, 140, "", "middle", "small")}

          ${
            humidifier
              ? `<g${ref(entities.humidity_demand ? "humidity_demand" : "humidifier_mode")}>
                  <title>Humidifier ${escapeHtml(text("humidifier_mode"))}, demand ${escapeHtml(text("humidity_demand"))}</title>
                  ${entities.humidity_demand ? `<text x="393" y="170" text-anchor="middle" class="small">humidifier demand</text>` : ""}
                  <rect class="humidifier${humidifierOn ? "" : " off"}" x="365" y="177" width="56" height="56" rx="6"/>
                  <path d="M393,182 C384,195 376,204 376,213 a17,17 0 0 0 34,0 C410,204 402,195 393,182 z"
                    fill="${humidifierOn ? "#0ea5e9" : "var(--disabled-text-color, #9e9e9e)"}"/>
                  ${entities.humidity_demand ? `<text x="393" y="213" dy="0.35em" text-anchor="middle" class="drop-text">${escapeHtml(text("humidity_demand"))}</text>` : ""}
                </g>`
              : ""
          }
        </svg>
        ${filters ? `<div class="filters">${filters}</div>` : ""}
      </ha-card>`;
  }
}

export class ComfortParticleCard extends DrawingCard {
  getCardSize() {
    return 6;
  }

  _entities() {
    if (this._config.entities) return this._config.entities;
    const p = findAppliance(this._hass, APPLIANCES.particle);
    if (!p) return {};
    const generated = particleCardConfig(p);
    this._pm = generated.pm;
    return generated.entities;
  }

  _html(entities, states) {
    const { num, on, text, ref, label, wear, wearBar } = this._tools(entities, states);
    const kind = this._config.pm ?? this._pm ?? "PM2.5";
    const pmIn = pmColor(num("pm_in"), kind);
    const pmOut = pmColor(num("pm_out"), kind);
    const running = (entities.power ? on("power") : true) && !on("paused") && !(num("fan") === 0);
    const fanPercent = num("fan");
    const loopSeconds = Number.isFinite(fanPercent) && fanPercent > 0 ? Math.max(0.6, 120 / fanPercent) : 3;
    const loopStyle = `--speed:${loopSeconds}s;--fan:${loopSeconds / 2}s`;
    const ductPath = "M20,95 L500,95";
    const loopPath = "M205,95 L205,195 L315,195 L315,95";
    const filter = (key, x, width, name) => `
      <g${ref(key)}><title>${escapeHtml(name)} ${escapeHtml(text(key))}</title>
        <text x="${x + width / 2}" y="166" text-anchor="middle" class="small">${escapeHtml(name)}</text>
        <rect class="track" x="${x}" y="172" width="${width}" height="46" rx="2"/>
        <rect x="${x}" y="${218 - (46 * wear(key)) / 100}" width="${width}" height="${(46 * wear(key)) / 100}" rx="2"
          fill="${wearColor(num(key))}"/>
        <text x="${x + width / 2}" y="232" text-anchor="middle" class="small">${escapeHtml(text(key))}</text>
      </g>`;
    const message = states.message?.state;

    const chips = [
      entities.error && on("error") && `<span class="chip alert"${ref("error")}>Error</span>`,
      entities.warning && on("warning") && `<span class="chip alert"${ref("warning")}>Warning</span>`,
      entities.power && !on("power") && `<span class="chip"${ref("power")}>Off</span>`,
      on("paused") && `<span class="chip on"${ref("paused")}>Paused</span>`,
      entities.mode && `<span class="chip"${ref("mode")}>${escapeHtml(text("mode"))}</span>`,
    ].filter(Boolean);
    const filters = wearBar("prefilter", "Pre-filter F7") + wearBar("hepa", "HEPA filter");

    return `
      <ha-card>
        <div class="header">
          <span class="title">${escapeHtml(this._config.title ?? APPLIANCES.particle.name)}</span>
          ${chips.join("")}
        </div>
        <svg viewBox="0 0 520 250" role="img" aria-label="Air purifier air flows">
          <defs>
            <linearGradient id="g-duct" gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="500" y2="0">
              <stop offset="0.35" stop-color="${pmIn}"/>
              <stop offset="0.65" stop-color="${pmOut}"/>
            </linearGradient>
            <linearGradient id="g-loop" gradientUnits="userSpaceOnUse" x1="205" y1="0" x2="315" y2="0">
              <stop offset="0.3" stop-color="${pmIn}"/>
              <stop offset="0.65" stop-color="${pmOut}"/>
            </linearGradient>
          </defs>
          <rect class="unit" x="170" y="55" width="180" height="185" rx="10"/>
          <path d="${loopPath}" fill="none" stroke="url(#g-loop)" stroke-width="10" stroke-linejoin="round"/>
          ${running ? `<path class="dash" style="${loopStyle}" d="${loopPath}"/>` : ""}
          <path d="${ductPath}" fill="none" stroke="url(#g-duct)" stroke-width="14" stroke-linecap="round"/>
          <path class="dash" d="${ductPath}"/>
          ${entities.prefilter ? filter("prefilter", 226, 12, "F7") : ""}
          ${entities.hepa ? filter("hepa", 250, 24, "HEPA") : ""}
          <g${ref("fan")}>${fanSvg(315, 150, running, loopStyle)}</g>
          ${label("fan", 358, 154, "fan ", "start", "small")}
          ${
            entities.pm_setpoint
              ? `<g${ref("pm_setpoint")}>
                  <text x="260" y="130" text-anchor="middle" class="small">target</text>
                  <text x="260" y="148" text-anchor="middle">${escapeHtml(text("pm_setpoint"))}</text></g>`
              : ""
          }

          <text x="20" y="62" class="small">In (${escapeHtml(kind)})</text>
          ${label("pm_in", 20, 80, "")}
          <text x="500" y="62" text-anchor="end" class="small">Out (${escapeHtml(kind)})</text>
          ${label("pm_out", 500, 80, "", "end")}
          ${message && !["unknown", "unavailable"].includes(message) ? `<text x="260" y="72" text-anchor="middle" class="small"${ref("message")}>${escapeHtml(text("message"))}</text>` : ""}
        </svg>
        ${filters ? `<div class="filters">${filters}</div>` : ""}
      </ha-card>`;
  }
}

// Water temperature over outdoor temperature: curve 9 from its four settings, and the point the unit works at now.
// The set points of the presets 1-8 are not readable over Modbus, so for them only the point of now is drawn.
export class ComfortHeatingCurveCard extends DrawingCard {
  getCardSize() {
    return 6;
  }

  _entities() {
    if (this._config.entities) return this._config.entities;
    const e = findAppliance(this._hass, APPLIANCES.aquami);
    return e ? heatingCurveCardConfig(e, this._config.zone ?? 1).entities : {};
  }

  _html(entities, states) {
    const { num, on, text, ref } = this._tools(entities, states);
    const zone = this._config.zone ?? 1;
    const outdoor = num("outdoor");
    const curve = num("curve");
    const active = on("active");
    const cooling = states.mode?.state === "cooling" || states.mode_setting?.state === "cool";
    const unit = states.outdoor?.attributes?.unit_of_measurement ?? "°C";
    const degrees = (value) => `${Number(value.toFixed(1))} ${unit}`;
    // While the curve is off the unit heats the water to the fixed set point.
    const usedKey = active ? "target" : "setpoint";
    const used = cooling ? NaN : num(usedKey);

    const points = {
      coldOutdoor: num("cold_outdoor"),
      coldWater: num("cold_water"),
      warmOutdoor: num("warm_outdoor"),
      warmWater: num("warm_water"),
    };
    const known = Object.values(points).every(Number.isFinite);
    const preset = Number.isFinite(curve) && curve !== 9;
    const drawn = known && !preset;
    const inUse = active && !cooling;

    // Ten degrees to the right of the present point make room for its label.
    const xs = [outdoor, outdoor + 5, ...(drawn ? [points.coldOutdoor, points.warmOutdoor] : [])].filter(Number.isFinite);
    const ys = [used, ...(drawn ? [points.coldWater, points.warmWater] : [])].filter(Number.isFinite);
    const range = (values, pad) => {
      const low = Math.floor((Math.min(...values) - pad) / 5) * 5;
      const high = Math.ceil((Math.max(...values) + pad) / 5) * 5;
      const step = high - low > 50 ? 10 : 5;
      const start = Math.floor(low / step) * step;
      const end = Math.ceil(high / step) * step;
      return { low: start, high: end, ticks: Array.from({ length: (end - start) / step + 1 }, (_, i) => start + i * step) };
    };
    const left = 44;
    const right = 505;
    const top = 28;
    const bottom = 212;
    let plot = "";
    if (xs.length && ys.length) {
      const xRange = range(xs, 5);
      const yRange = range(ys, 3);
      const x = (value) => left + ((right - left) * (value - xRange.low)) / (xRange.high - xRange.low);
      const y = (value) => bottom - ((bottom - top) * (value - yRange.low)) / (yRange.high - yRange.low);
      const grid =
        yRange.ticks
          .map(
            (tick) => `<line class="grid-line" x1="${left}" y1="${y(tick)}" x2="${right}" y2="${y(tick)}"/>
              <text x="${left - 6}" y="${y(tick)}" dy="0.35em" text-anchor="end" class="small">${tick}</text>`,
          )
          .join("") +
        xRange.ticks
          .map((tick) => `<text x="${x(tick)}" y="${bottom + 15}" text-anchor="middle" class="small">${tick}</text>`)
          .join("");

      let line = "";
      if (drawn) {
        const cold = Math.min(points.coldOutdoor, points.warmOutdoor);
        const warm = Math.max(points.coldOutdoor, points.warmOutdoor);
        const off = inUse ? "" : " off";
        const corners = [
          [xRange.low, points.coldWater],
          [cold, points.coldWater],
          [warm, points.warmWater],
          [xRange.high, points.warmWater],
        ];
        // Below the line and outwards, clear of the line and of the label of the present point above it.
        const corner = (key, outdoorAt, water, anchor, dx, name) => `<g${ref(key)}>
            <title>${name} point: water ${escapeHtml(degrees(water))} at ${escapeHtml(degrees(outdoorAt))} outdoors</title>
            <circle class="curve-point${off}" cx="${x(outdoorAt)}" cy="${y(water)}" r="4.5"/>
            <text class="halo" x="${x(outdoorAt) + dx}" y="${y(water) + 19}" text-anchor="${anchor}">${escapeHtml(degrees(water))}</text>
          </g>`;
        const hits = [];
        for (let at = xRange.low; at <= xRange.high; at += 1) {
          const width = x(at + 1) - x(at);
          hits.push(`<rect class="hit" x="${x(at) - width / 2}" y="${top}" width="${width}" height="${bottom - top}">
            <title>${escapeHtml(degrees(at))} outdoors: water ${escapeHtml(degrees(heatingCurveWater(points, at)))}</title></rect>`);
        }
        line = `<polyline class="curve-line${off}" points="${corners.map(([a, b]) => `${x(a)},${y(b)}`).join(" ")}"/>
          ${hits.join("")}
          ${corner("cold_water", cold, points.coldWater, "end", 4, "Cold")}
          ${corner("warm_water", warm, points.warmWater, "start", -4, "Warm")}`;
      }

      let guide = "";
      let now = "";
      if (Number.isFinite(outdoor) && Number.isFinite(used)) {
        const px = x(outdoor);
        const py = y(used);
        const toRight = px < right - 120;
        // Above the point, where the falling curve leaves room to its right; to the left only near the right edge.
        guide = `<path class="guide" d="M${left},${py} L${px},${py} L${px},${bottom}"/>`;
        now = `<g${ref(usedKey)}><title>Now: water ${escapeHtml(text(usedKey))} at ${escapeHtml(text("outdoor"))} outdoors</title>
            <circle class="now" cx="${px}" cy="${py}" r="7"/>
            <text class="big halo" x="${px + (toRight ? 10 : -10)}" y="${py - 26}" text-anchor="${toRight ? "start" : "end"}">${escapeHtml(text(usedKey))}</text>
            <text class="small halo" x="${px + (toRight ? 10 : -10)}" y="${py - 12}" text-anchor="${toRight ? "start" : "end"}">now, ${escapeHtml(text("outdoor"))} outdoors</text>
          </g>`;
      }
      plot = `<svg viewBox="0 0 520 246" role="img" aria-label="Heating curve: water temperature over outdoor temperature">
          <text x="${left - 32}" y="14" class="small">Water (${escapeHtml(unit)})</text>
          ${grid}
          <text x="${right}" y="${bottom + 30}" text-anchor="end" class="small">Outdoor (${escapeHtml(unit)})</text>
          ${guide}
          ${line}
          ${now}
        </svg>`;
    }

    const notes = [
      cooling && "The unit is set to cooling, so the heating curve is not in use.",
      !cooling && !active && entities.active && "The curve is off: the unit uses the fixed water set point.",
      preset && `Curve ${curve} is a preset of the controller. The unit does not report its shape, so only the present value is shown.`,
      !preset && !known &&
        "To draw the curve, enable the four “Curve 9” temperature sensors of the heat pump (Settings > Devices > the heat pump, disabled entities), then reload this page.",
    ].filter(Boolean);

    const param = (key, name) =>
      entities[key]
        ? `<div class="param"${ref(key)}><span>${escapeHtml(name)}</span><b>${escapeHtml(text(key))}</b></div>`
        : "";
    const params = [
      param("outdoor", "Outdoor now"),
      param("target", "Curve target now"),
      param("setpoint", "Fixed water set point"),
      param("curve", "Curve number"),
      !preset && param("cold_outdoor", "Cold point, outdoor"),
      !preset && param("cold_water", "Cold point, water"),
      !preset && param("warm_outdoor", "Warm point, outdoor"),
      !preset && param("warm_water", "Warm point, water"),
      param("outdoor_min", "Heating from (min. outdoor)"),
      param("outdoor_max", "Heating up to (max. outdoor)"),
    ].filter(Boolean);

    return `
      <ha-card>
        <div class="header">
          <span class="title">${escapeHtml(this._config.title ?? `Heating curve, zone ${zone}`)}</span>
          ${Number.isFinite(curve) ? `<span class="chip"${ref("curve")}>Curve ${curve}</span>` : ""}
          ${entities.active ? `<span class="chip${inUse ? " on" : ""}"${ref("active")}>${cooling ? "Cooling" : active ? "In use" : "Off"}</span>` : ""}
        </div>
        ${plot}
        ${notes.map((note) => `<div class="note">${escapeHtml(note)}</div>`).join("")}
        <div class="params">${params.join("")}</div>
      </ha-card>`;
  }
}

const finite = (...values) => values.every(Number.isFinite);

const NUMBER_LOCALES = { comma_decimal: "en-US", decimal_comma: "de", space_comma: "fr", quote_decimal: "de-CH", none: "en-US" };

// Numbers written the way the user's Home Assistant profile asks for.
const numberFormat = (hass) => {
  const { language, number_format: format } = hass.locale ?? {};
  const locale = NUMBER_LOCALES[format] ?? (format === "system" ? undefined : language ?? "en");
  const cache = {};
  return (value, digits = 0) => {
    if (!Number.isFinite(value)) return "–";
    const rounded = Number(value.toFixed(digits)) || 0;
    cache[digits] ??= new Intl.NumberFormat(locale, {
      minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: format !== "none",
    });
    return cache[digits].format(rounded);
  };
};

const ENERGY_STYLE = `
  :host { display: block; }
  ha-card { position: relative; padding: 16px; container-type: inline-size; overflow: hidden;
    --l1: #257de0; --l2: #f47230; --l3: #00b894; --good: #16a34a; --warn: #f59e0b; --bad: #dc2626;
    --line: var(--divider-color, #ddd); --muted: var(--secondary-text-color); }
  ha-card.dark { --l1: #338ced; --l2: #e76624; --l3: #00a888; }
  ha-card { --t1: #6a4ce2; --t2: #f2a600; --t3: #ee7fac; --t4: #008a17; --t5: #257de0; --t6: #f47230; --t7: #00b894; --t8: #ec4647; }
  ha-card.dark { --t1: #9887ef; --t2: #d28e05; --t3: #e24d8b; --t4: #0aac23; --t5: #338ced; --t6: #e76624; --t7: #00a888; --t8: #eb6263; }
  .header { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 12px; }
  .title { font-size: 1.15em; font-weight: 500; }
  .model { color: var(--muted); font-size: 0.9em; margin-right: auto; }
  .chip { display: inline-flex; align-items: center; gap: 6px; border-radius: 4px; padding: 3px 9px; font-size: 0.85em;
    background: var(--secondary-background-color); color: var(--primary-text-color); }
  .lamp { width: 9px; height: 9px; border-radius: 50%; background: var(--disabled-text-color, #9e9e9e); flex: none; }
  .lamp.ok { background: var(--good); } .lamp.warn { background: var(--warn); } .lamp.alarm { background: var(--bad); }
  [data-entity] { cursor: pointer; }
  .panels { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .panel { border: 1px solid var(--line); border-radius: 6px; padding: 12px; min-width: 0; }
  .panel h3 { margin: 0 0 10px; font-size: 11px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase;
    color: var(--muted); display: flex; justify-content: space-between; gap: 8px; }
  .panel h3 .plain { font-style: normal; text-transform: none; font-size: 12px; }
  .panel h3 span { font-weight: 400; letter-spacing: 0; text-transform: none; text-align: right; }
  .hero { font-size: 52px; line-height: 1; font-weight: 500; }
  .hero small { font-size: 20px; font-weight: 400; color: var(--muted); margin-left: 6px; }
  .direction { margin: 4px 0 12px; color: var(--muted); }
  .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px 8px; margin-top: 12px; }
  .stats div { border-top: 1px solid var(--line); padding-top: 6px; }
  .stats span, .kpi span { display: block; font-size: 11px; color: var(--muted); }
  .stats b { font-size: 17px; font-weight: 500; white-space: nowrap; }
  .stats small { color: var(--muted); font-size: 11px; font-weight: 400; }
  .meter { height: 6px; border-radius: 3px; background: var(--secondary-background-color); overflow: hidden; position: relative; }
  .meter i { position: absolute; top: 0; bottom: 0; border-radius: 3px; }
  .meter.mid::after { content: ""; position: absolute; left: 50%; top: 0; bottom: 0; width: 1px; background: var(--muted); }
  table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  th { font-size: 11px; font-weight: 400; color: var(--muted); text-align: right; padding: 0 0 6px 8px; white-space: nowrap; }
  td { text-align: right; padding: 7px 0 7px 8px; border-top: 1px solid var(--line); vertical-align: top; }
  th:first-child, td:first-child { text-align: left; padding-left: 0; white-space: nowrap; }
  td .meter { margin-top: 5px; }
  tr.total td { font-weight: 600; }
  .key { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 6px; }
  .check { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 2px 8px; align-items: center;
    padding: 7px 0; border-top: 1px solid var(--line); }
  .check:first-of-type { border-top: 0; padding-top: 0; }
  .check b { font-weight: 500; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .check small { grid-column: 2; color: var(--muted); }
  .check small.state { grid-column: 3; text-align: right; }
  svg { display: block; width: 100%; height: auto; }
  .fixed svg { max-width: 420px; margin: 0 auto; }
  text { fill: var(--primary-text-color); font-size: 12px; font-family: inherit; }
  text.small { fill: var(--muted); font-size: 11px; }
  .halo { paint-order: stroke; stroke: var(--card-background-color, #fff); stroke-width: 4; stroke-linejoin: round; }
  .axis { stroke: var(--line); stroke-width: 1; fill: none; }
  .gauges { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 12px; }
  .gauge { text-align: center; }
  .gauge svg { max-width: 260px; margin: 0 auto; }
  .gauge b { display: block; font-size: 22px; font-weight: 500; line-height: 1.4; }
  .gauge b small { font-size: 13px; font-weight: 400; color: var(--muted); }
  .gauge span { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
  .balance { margin-bottom: 14px; font-size: 12px; color: var(--muted); }
  .balance > div { display: flex; justify-content: space-between; gap: 8px; }
  .balance b { font-weight: 500; font-size: 14px; color: var(--primary-text-color); }
  .balance .shares { position: relative; height: 16px; gap: 2px; margin: 6px 0; }
  .shares i { border-radius: 2px; min-width: 2px; }
  .shares::before, .shares::after { content: ""; position: absolute; top: -3px; bottom: -3px; left: 33.33%; width: 2px;
    background: var(--primary-text-color); }
  .shares::after { left: 66.67%; }
  .shares.plain::before, .shares.plain::after { display: none; }
  .balance > .parts { flex-wrap: wrap; justify-content: flex-start; gap: 4px 20px; }
  .zone { fill: none; stroke-width: 14; }
  .tick { stroke: var(--muted); stroke-width: 1; }
  .needle { stroke: var(--primary-text-color); stroke-width: 3; stroke-linecap: round; }
  .hub { fill: var(--primary-text-color); }
  .note { margin-top: 10px; font-size: 0.85em; color: var(--muted); }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-bottom: 12px; }
  .kpi { border: 1px solid var(--line); border-radius: 6px; padding: 10px 12px; }
  .kpi b { display: block; font-size: 24px; font-weight: 500; line-height: 1.3; white-space: nowrap; }
  .kpi b small { font-size: 13px; font-weight: 400; color: var(--muted); margin-left: 4px; }
  .limit { stroke: var(--bad); stroke-width: 1.5; stroke-dasharray: 6 4; }
  .bar.over { fill: var(--warn); }
  .limit.guide { stroke: var(--warn); }
  .bar.import { fill: var(--l1); } .bar.export { fill: var(--l2); }
  .dense { grid-auto-flow: dense; }
  .windows { margin-top: 12px; font-size: 12px; color: var(--muted); }
  .windows div { display: flex; align-items: center; gap: 8px; padding: 5px 0; border-top: 1px solid var(--line); flex-wrap: wrap; }
  .windows b { margin-left: auto; font-weight: 500; font-size: 13px; color: var(--primary-text-color); }
  .legend .step { display: inline-block; width: 12px; height: 8px; margin-right: 1px; }
  .sale { fill: none; stroke: var(--l1); stroke-width: 2; }
  .mean { stroke: var(--primary-text-color); stroke-width: 1; stroke-dasharray: 5 4; }
  .now { stroke: var(--primary-text-color); stroke-width: 1.5; }
  .wave { fill: none; stroke-width: 2; stroke-linejoin: round; }
  .guide-line { stroke: var(--muted); stroke-width: 1; stroke-dasharray: 2 3; }
  .shift { stroke: var(--muted); stroke-width: 1; fill: none; }
  .duration { fill: none; stroke: var(--l1); stroke-width: 2; stroke-linejoin: round; }
  .area { fill: var(--l1); opacity: 0.12; }
  .hit { fill: transparent; }
  .hit:hover { fill: var(--primary-text-color); fill-opacity: 0.08; }
  .cell:hover { stroke: var(--primary-text-color); stroke-width: 1.5; }
  .scale { display: flex; align-items: center; gap: 2px; margin-top: 8px; font-size: 11px; color: var(--muted); }
  .scale i { width: 18px; height: 8px; } .scale i:first-of-type { margin-left: 6px; } .scale i:last-of-type { margin-right: 6px; }
  .legend { display: flex; flex-wrap: wrap; gap: 14px; font-size: 11px; color: var(--muted); margin-bottom: 4px; }
  .term { text-decoration: underline dotted; text-underline-offset: 3px; cursor: help; }
  .tip { position: absolute; z-index: 10; pointer-events: none; padding: 5px 9px; border-radius: 4px; font-size: 12px; line-height: 1.4;
    white-space: pre-line; width: max-content; max-width: min(260px, calc(100% - 24px)); box-sizing: border-box;
    background: var(--primary-text-color); color: var(--card-background-color, #fff); display: none; }
  .full, .gauges-panel { grid-column: 1 / -1; }
  @container (min-width: 620px) {
    .monitor { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .monitor .wide { grid-column: 1 / -1; }
  }
  @container (min-width: 1000px) {
    .monitor { grid-template-columns: repeat(12, minmax(0, 1fr)); }
    .monitor > .panel { grid-column: span 4; } .monitor > .wide { grid-column: span 8; } .monitor > .full { grid-column: 1 / -1; }
    .monitor > .gauges-panel { grid-column: span 8; } .monitor > .half { grid-column: span 6; }
    .analysis { grid-template-columns: repeat(2, minmax(0, 1fr)); } .analysis .wide { grid-column: 1 / -1; }
  }
  @container (max-width: 480px) {
    td, th { padding-left: 4px; font-size: 12px; } th { font-size: 10px; } .hero { font-size: 44px; }
  }
`;

// What the technical terms mean, in a few words: shown over the underlined names.
const TERMS = {
  active: "The power that does the work and is billed.",
  power_factor: "Active ÷ apparent power. 1 is ideal.",
  frequency: "How often the grid voltage alternates each second.",
  load: "How much of the allowed load is in use.",
  mean: "Average power over the last 60 minutes.",
  angle: "Shift between voltage and current. 0° is ideal.",
  table: "Present readings of each phase.",
  heat: "Energy used in each hour. Red hours use the most.",
  air_status: "The worst grade of any room and quantity now.",
  air_temperature: "Good from 20 to 26 °C unless set otherwise.",
  air_humidity: "Good from 30 to 60 % unless set otherwise.",
  air_co2: "From breathing. Shows how well a room is ventilated.",
  air_voc: "Vapours from cooking, cleaning, paint and furniture.",
  air_pm25: "Fine dust up to 2.5 µm. Reaches deep into the lungs.",
  air_pm10: "Dust up to 10 µm, such as pollen and road dust.",
  air_rooms: "The lamp shows the grade of each value. Tap a value for its history.",
  air_others: "Rooms nobody lives in. They do not change the grades and means of the home.",
  dew_point: "Surfaces colder than this get wet.",
  water: "Grams of water in each cubic metre of air.",
  comfort: "The green field is the comfort range. Dots outside it are orange.",
  air_checks: "The worst room for each quantity.",
  corner: "Estimated humidity at the coldest corner of a modestly insulated outside wall.",
  airing: "Outdoor air with less water dries the home, even when its humidity in % is high.",
  air_limit: "Where the grade changes from Good to Fair.",
  distribution: "How often each value occurred, from hourly means.",
  p5: "5 % of the hours were below this value.",
  median: "Half of the hours were below, half above.",
  p95: "5 % of the hours were above this value.",
  air_days: "Hourly means by time of day. Shows habits and nights.",
  air_room_hours: "Shows which room stands out, and when.",
  air_range: "How much each room varies, and where it is now.",
  air_half: "Half of all hours lie in this box. The mark in it is the median.",
  air_most: "From the lowest to the highest 5 % of the hours.",
  air_classes: "Share of the hours with each grade.",
  sun_compass: "The outer ring is the horizon, the middle straight up. Dots mark every second hour.",
  wind: "The arrow on the compass shows where the wind blows from.",
  sun_today: "Calculated for the location of your home.",
  azimuth: "Compass direction of the sun: 90° is east, 180° south.",
  elevation: "Angle of the sun above the horizon.",
  sun_hours: "When the sun can reach this wall. Trees and other houses are not considered.",
  garden: "Sun or shade is that of the house side each stands on.",
  blind_side: "Set the side of these blinds in the dashboard configuration.",
};

const term = (name, key) => `<u class="term" data-tip="${escapeHtml(TERMS[key])}">${name}</u>`;

const TOUCH_TIP_MS = 6000;

// A drawing card whose elements with data-tip explain themselves under the mouse or on a tap.
class EnergyCard extends DrawingCard {
  get _style() {
    return ENERGY_STYLE;
  }

  _paint(html) {
    const first = !this.shadowRoot;
    super._paint(html);
    if (first) this._listen();
    // The same element outlives the redraws, so an open tooltip stays.
    this.shadowRoot.querySelector("ha-card")?.append(this._tip);
  }

  _listen() {
    const tip = (this._tip = document.createElement("div"));
    tip.className = "tip";
    const hide = () => {
      tip.style.display = "none";
    };
    const show = (event) => {
      clearTimeout(this._tipTimer);
      const target = event.target.closest?.("[data-tip]");
      if (!target) return hide();
      tip.textContent = target.dataset.tip;
      tip.style.display = "block";
      tip.style.left = "0";
      const box = tip.parentNode.getBoundingClientRect();
      const x = event.clientX - box.left;
      const y = event.clientY - box.top;
      const above = y - tip.offsetHeight - 12;
      tip.style.left = `${Math.max(4, Math.min(x + 12, box.width - tip.offsetWidth - 4))}px`;
      tip.style.top = `${above >= 4 ? above : y + 20}px`;
      // A finger leaves at once: the tooltip then closes by itself, or on the next tap.
      if (event.pointerType === "touch") this._tipTimer = setTimeout(hide, TOUCH_TIP_MS);
    };
    this.shadowRoot.addEventListener("pointermove", show);
    this.shadowRoot.addEventListener("pointerdown", show);
    // A redraw under a resting mouse also reports a leave: only a pointer outside the card closes the tooltip.
    this.addEventListener("pointerleave", (event) => {
      const box = this.getBoundingClientRect();
      const inside = event.clientX > box.left && event.clientX < box.right && event.clientY > box.top && event.clientY < box.bottom;
      if (event.pointerType !== "touch" && !inside) hide();
    });
  }
}

const modelOf = (hass, entityId) => {
  const device = hass.devices?.[hass.entities?.[entityId]?.device_id];
  return device ? device.name_by_user ?? device.name ?? "" : "";
};

// Round steps for about `count` ticks over a span.
const tickStep = (span, count) => {
  const raw = span / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((n) => n * power).find((step) => step >= raw);
};

function yAxis(low, high, y, left, right, fmt) {
  const step = tickStep(high - low, 4);
  const ticks = [];
  for (let n = Math.ceil(low / step - 1e-9); n * step <= high + 1e-9; n += 1) ticks.push(n * step);
  return ticks.map((tick) => `<path class="axis" d="M${left},${y(tick).toFixed(1)} H${right}"/>
    <text class="small" x="${left - 6}" y="${(y(tick) + 4).toFixed(1)}" text-anchor="end">${fmt(tick, step < 1 ? 1 : 0)}</text>`).join("");
}

const REFRESH_MS = 5 * 60000;
const DAY = 24 * 3600000;

// An energy card whose charts are drawn for its width, so that their text keeps its size.
class MeasuredCard extends EnergyCard {
  connectedCallback() {
    this._refresh ??= setInterval(() => this._render(), 60000);
    if (typeof ResizeObserver !== "undefined") {
      this._observer ??= new ResizeObserver(([entry]) => {
        const width = Math.round(entry.contentRect.width);
        if (!width || width === this._width) return;
        this._width = width;
        this._render();
      });
      this._observer.observe(this);
    }
  }

  disconnectedCallback() {
    clearInterval(this._refresh);
    this._refresh = null;
    this._observer?.disconnect();
  }
}

const QUARTER = 15 * 60000;
const HEATMAP_DAYS = 14;

const clocks = {};
// Calendar parts of a moment in a time zone (undefined: the browser's).
function localTime(t, zone) {
  clocks[zone] ??= new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  });
  const parts = Object.fromEntries(clocks[zone].formatToParts(t).map(({ type, value }) => [type, value]));
  return {
    month: `${parts.year}-${parts.month}`,
    date: `${parts.year}-${parts.month}-${parts.day}`,
    day: Number(parts.day),
    minute: Number(parts.hour) * 60 + Number(parts.minute),
    clock: `${parts.hour}:${parts.minute}`,
  };
}

// Low to high load: green, yellow, red.
const HEAT_COLORS = ["#1a9850", "#66bd63", "#a6d96a", "#fee08b", "#fdae61", "#f46d43", "#d73027"];

// A card drawn from recorded data that _load() reads every 5 minutes; _view is what the user picked on the card.
class RecorderCard extends MeasuredCard {
  setConfig(config) {
    this._loadedAt = 0;
    this._data = null;
    super.setConfig(config);
  }

  _render() {
    if (!this._hass || !this._config) return;
    if (Date.now() - (this._loadedAt ?? 0) >= REFRESH_MS) {
      this._loadedAt = Date.now();
      const config = this._config;
      this._load().then(
        (data) => {
          if (config !== this._config) return;
          this._data = { rows: data, at: Date.now() };
          this._render();
        },
        (error) => {
          if (config !== this._config) return;
          console.warn("dashboard-comfort: statistics not loaded", error);
          // A failed refresh keeps the figures already shown.
          this._data ??= { error: true };
          this._render();
        },
      );
    }
    const signature = JSON.stringify([
      this._data?.at, this._data?.error, this._view, this._width, this._hass.themes?.darkMode, this._hass.locale, this._hass.config?.time_zone,
    ]);
    if (signature === this._signature) return;
    this._signature = signature;
    this._paint(this._html(this._entities()));
  }
}

const HOUR = 3600000;

// --- Air quality -----------------------------------------------------------------------------------------

export const AIR_CARD = "comfort-air-quality-card";
export const AIR_ANALYSIS_CARD = "comfort-air-analysis-card";

const AIR_KINDS = {
  temperature: { name: "Temperature", unit: "°C", digits: 1, span: 2 },
  humidity: { name: "Humidity", unit: "%", digits: 0, span: 10 },
  co2: { name: "CO₂", unit: "ppm", digits: 0, floor: 400 },
  voc: { name: "VOC", unit: "ppb", digits: 0, floor: 0 },
  pm25: { name: "PM2.5", unit: "µg/m³", digits: 0, floor: 0 },
  pm10: { name: "PM10", unit: "µg/m³", digits: 0, floor: 0 },
};
const AIR_KEYS = Object.keys(AIR_KINDS);
const AIR_CLASSES = {
  temperature: "temperature", humidity: "humidity", carbon_dioxide: "co2", pm25: "pm25", pm10: "pm10",
  volatile_organic_compounds: "voc", volatile_organic_compounds_parts: "voc",
};
// Measured by some air sensors, without a place on the cards: shown as tiles.
const AIR_OTHER_CLASSES = ["pm1", "pm4", "carbon_monoxide", "nitrogen_dioxide", "nitrogen_monoxide", "nitrous_oxide", "ozone", "sulphur_dioxide", "radon", "aqi"];
const AIR_PLACES = { extract: "Extract air", supply: "Supply air", outdoor: "Outdoors" };
const INDOOR = ["room", "extract"];
// Rooms nobody lives in, by name (some are Polish). They have the place "other" and stay out of the comfort of the home.
const OTHER_ROOMS = (text) => /^ventilation_unit_room$/.test(text) || words("garage|attic|basement|cellar|crawl_?space|shed|barn|greenhouse|garaz|strych|piwnica|ziemianka|szopa|szklarnia").test(text);

// The integrations of these dashboards measure mostly water and machines: only the air sensors listed here count.
// Translation key: kind, place, name of the room.
const AIR_KNOWN = {
  homevap: {
    duct_temperature: ["temperature", "supply"], duct_humidity: ["humidity", "supply"],
    room_temperature: ["temperature", "room", "Humidifier room sensor"], room_humidity: ["humidity", "room", "Humidifier room sensor"],
  },
  thesslagreen: {
    outside_temperature: ["temperature", "outdoor"], exhaust_temperature: ["temperature", "extract"],
    supply_temperature: ["temperature", "supply"], ambient_temperature: ["temperature", "room", "Ventilation unit room"],
    pm_outdoor_pm25: ["pm25", "outdoor"], pm_outdoor_pm10: ["pm10", "outdoor"],
    pm_indoor_pm25: ["pm25", "supply"], pm_indoor_pm10: ["pm10", "supply"],
  },
  rotenso_aquami: { outdoor_temperature: ["temperature", "outdoor"], room_temperature: ["temperature", "room", "Heat pump controller"] },
  ccm18: { outdoor_temperature: ["temperature", "outdoor"] },
  hager_energy_meter: {}, mojdomek: {}, apc_smart_ups: {},
};
const OUTDOOR_PLATFORMS = ["airly", "gios", "waqi", "airnow", "airvisual", "openaq", "luftdaten", "openweathermap", "accuweather", "met"];
const MACHINE_PLATFORMS = ["systemmonitor", "glances", "proxmoxve", "synology_dsm", "mobile_app", "nut", "unifi", "octoprint", "bambu_lab", "battery_notes"];

// Lower case words joined by "_", with accented letters reduced to plain ones.
const plain = (text) => slug(String(text ?? "").toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
const words = (list) => new RegExp(`(?:^|_)(?:${list})(?=_|$)`);
// Temperatures of things, set points and calculated values. Some words are Polish.
const NOT_AIR = words(
  "set_?point|target|threshold|limit|min|max(?!_s_)|minimum|maximum|alarm|offset|calibration|dew|dew_?point|feels|apparent|wet_bulb|rosy" +
  "|cpu|gpu|soc|processor|procesor|chip|board|battery|bateria|disk|dysk|ssd|hdd|nvme|device_temp(?:erature)?|inverter|falownik" +
  "|water|woda|wody|cwu|dhw|tank|zasobnik|buffer|bufor|boiler(?!_room)|kociol|flow|return|powrot|zasilania|heater|floor_temp(?:erature)?|podlogi" +
  "|oven|piekarnik|fridge|refrigerator|freezer|lodowka|lodowki|zamrazarka|zamrazarki|compressor|condenser|evaporator|discharge|suction|soil|pool(?!_room)|aquarium",
);
const OUTDOOR_NAME = words("outdoor|outdoors|outside|exterior|external|zewn|zewnatrz|zewnetrzn[aey]j?");
const OUTDOOR_AREA = /^(?:outdoors?|outside|garden|yard|terrace|balcony|patio|na_zewnatrz|ogrod|podworko|taras|balkon)$/;
const KIND_WORDS = {
  co2: "co2|dwutlenek_wegla|carbon_dioxide", voc: "t?voc", pm25: "pm_?2_?5", pm10: "pm_?10",
  humidity: "relative_humidity|humidity|hum|rh|wilgotnosc|wilg", temperature: "temperature|temp|temperatura",
};
const KIND_UNITS = ["", "°C", "°F", "%", "ppm", "ppb", "µg/m³", "μg/m³"];
const NAME_NOISE = words(`${Object.values(KIND_WORDS).join("|")}|sensor|czujnik|th|grenton`);

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// The room in the name of an entity: what is left without the device name, the quantity and "TH_".
function nameOfRoom(friendly, device) {
  let text = String(friendly ?? "");
  if (device && text.toLowerCase().startsWith(`${device.toLowerCase()} `)) text = text.slice(device.length + 1);
  const rest = text.split(/[\s_]+/).filter((word) => word && !NAME_NOISE.test(plain(word)));
  return capital(rest.join(" "));
}

// All air sensors of the home as { entity, attribute, kind, place, room }, best source first for each room and kind.
// overrides, by entity ID: a room name, "outdoor", "supply" or "extract", { room, place, kind }, or null to leave it out.
// otherRooms, by room name: the good range by kind of a room outside the comfort of the home, or null for a part of the home.
export function airSensors(hass, { overrides = {}, otherRooms, grenton = {} } = {}) {
  const overridden = overrides ?? {};
  const listed = new Map(Object.entries(otherRooms ?? {}).map(([room, ranges]) => [plain(room) || room, ranges]));
  // Without a range of its own such a room gets no grade for temperature and humidity: that of the home would be wrong.
  const other = (room) => {
    const key = plain(room) || room;
    if (listed.has(key) ? listed.get(key) === null : !OTHER_ROOMS(key)) return {};
    const ranges = listed.get(key) ?? {};
    return { place: "other", comfort: Object.fromEntries(Object.keys(COMFORT).map((kind) => [kind, validRange(ranges[kind]) ? ranges[kind] : false])) };
  };
  const areas = hass.areas ?? {};
  const areaNames = new Map(Object.values(areas).map((area) => [plain(area.name), area.name]));
  const preferred = new Set(Object.values(areas).flatMap((area) => [area.temperature_entity_id, area.humidity_entity_id]).filter(Boolean));
  const found = [];

  const list = Object.keys(hass.states).map((id) => {
    const entry = hass.entities?.[id] ?? {};
    const state = hass.states[id];
    const attributes = state.attributes ?? {};
    const [domain, objectId] = id.split(".");
    const name = plain(`${attributes.friendly_name ?? ""}`) || objectId;
    let kind = AIR_CLASSES[attributes.device_class];
    // Grenton readings come over MQTT without a device class or unit: the name tells the quantity.
    if (!kind && !attributes.device_class && entry.platform === "mqtt" && KIND_UNITS.includes(attributes.unit_of_measurement ?? "")) {
      kind = Object.keys(KIND_WORDS).find((key) => words(KIND_WORDS[key]).test(name) || words(KIND_WORDS[key]).test(objectId));
    }
    const counts = kind && !entry.entity_category && !entry.hidden && !NOT_AIR.test(name) && !NOT_AIR.test(objectId) && !/dew_?point/.test(entry.translation_key ?? "");
    return { id, entry, state, attributes, domain, objectId, name, kind, counts, device: entry.device_id };
  });
  const perDevice = {};
  for (const { domain, device, kind, counts } of list) {
    if (domain !== "sensor" || !device || !counts) continue;
    const kinds = (perDevice[device] ??= {});
    kinds[kind] = (kinds[kind] ?? 0) + 1;
  }

  const place = ({ id, entry, attributes, device, kind }) => {
    const deviceName = modelOf(hass, id);
    const shared = Object.values(perDevice[device] ?? {}).some((count) => count > 1);
    const own = areas[entry.area_id]?.name;
    const derived = nameOfRoom(attributes.friendly_name, deviceName);
    // A device with several sensors of a kind (a gateway) stands for several rooms, so its own area says nothing.
    const room = own ?? (shared ? null : areas[hass.devices?.[device]?.area_id]?.name) ?? (derived || deviceName || attributes.friendly_name || id);
    return { room: areaNames.get(plain(room)) ?? room, deviceName: deviceName || derived || id, derived: derived || kind };
  };

  for (const item of list) {
    const { id, entry, attributes, domain, objectId, name, kind, device } = item;
    const isSet = id in overridden;
    const choice = overridden[id];
    if (isSet && !choice) continue;
    if (!isSet && entry.hidden) continue;
    const where = place(item);
    const add = (more) => found.push({ entity: id, place: "room", ...where, ...more });
    if (isSet) {
      const wanted = typeof choice === "string" ? (choice in AIR_PLACES ? { place: choice } : { room: choice }) : choice;
      const isClimate = domain === "climate" || domain === "weather";
      const attribute = { climate: "current_temperature", weather: "temperature" }[domain];
      const known = AIR_KNOWN[entry.platform]?.[entry.translation_key]?.[0];
      const own = wanted.kind ?? (isClimate ? "temperature" : kind ?? known);
      if (!AIR_KINDS[own]) continue;
      add({ kind: own, ...(attribute && own === "temperature" && { attribute }), ...(wanted.room && { room: wanted.room }), place: wanted.place ?? "room", rank: 0 });
      if (isClimate && !wanted.kind) {
        const humidity = domain === "climate" ? "current_humidity" : "humidity";
        if (Number.isFinite(attributes[humidity])) add({ kind: "humidity", attribute: humidity, ...(wanted.room && { room: wanted.room }), place: wanted.place ?? "room", rank: 0 });
      }
      continue;
    }
    if (id === grenton.co2 || id === grenton.voc) {
      add({ kind: id === grenton.co2 ? "co2" : "voc", place: "extract", rank: 1 });
      continue;
    }
    if (domain === "weather") {
      if (Number.isFinite(attributes.temperature)) add({ kind: "temperature", attribute: "temperature", place: "outdoor", rank: 9 });
      if (Number.isFinite(attributes.humidity)) add({ kind: "humidity", attribute: "humidity", place: "outdoor", rank: 9 });
      continue;
    }
    const known = AIR_KNOWN[entry.platform];
    if (domain === "climate") {
      if (known && entry.platform !== "ccm18") continue;
      if (Number.isFinite(attributes.current_temperature)) add({ kind: "temperature", attribute: "current_temperature", rank: 5, spare: true });
      if (Number.isFinite(attributes.current_humidity)) add({ kind: "humidity", attribute: "current_humidity", rank: 5, spare: true });
      continue;
    }
    if (domain !== "sensor") continue;
    if (known) {
      const [knownKind, knownPlace, room] = known[entry.translation_key] ?? [];
      // The purified air of a Particle+ and the humidified air come last in the supply duct.
      if (knownKind) add({ kind: knownKind, place: knownPlace, ...(room && { room: areas[entry.area_id]?.name ?? room }), rank: entry.platform === "homevap" ? 3 : 4 });
      continue;
    }
    if (!item.counts || MACHINE_PLATFORMS.includes(entry.platform)) continue;
    const mates = perDevice[device] ?? {};
    const outdoor = OUTDOOR_PLATFORMS.includes(entry.platform) || OUTDOOR_NAME.test(name) || OUTDOOR_NAME.test(objectId) || OUTDOOR_AREA.test(plain(where.room));
    // A temperature alone may belong to a machine: it needs a room, or a device that measures the air in other ways too.
    if (kind === "temperature" && !outdoor && entry.platform !== "mqtt" && !entry.area_id && !preferred.has(id)) {
      const airDevice = AIR_KEYS.some((key) => key !== "temperature" && mates[key]);
      if (!airDevice && (mates.temperature > 2 || !hass.devices?.[device]?.area_id)) continue;
    }
    add({ kind, place: outdoor ? "outdoor" : "room", rank: preferred.has(id) ? 1 : 2 });
  }

  const taken = new Set();
  return found
    .sort((a, b) => a.rank - b.rank || a.entity.localeCompare(b.entity))
    .flatMap(({ rank, spare, deviceName, derived, ...sensor }) => {
      if (sensor.place in AIR_PLACES) sensor.room = AIR_PLACES[sensor.place];
      else Object.assign(sensor, other(sensor.room));
      const key = () => `${sensor.place}|${plain(sensor.room) || sensor.room}|${sensor.kind}`;
      if (taken.has(key())) {
        // One reference is enough outside the rooms, and a thermostat adds nothing to the sensor of its room.
        if (sensor.place in AIR_PLACES || spare) return [];
        const { room } = sensor;
        sensor.room = `${room} · ${deviceName}`;
        if (taken.has(key())) sensor.room = `${room} · ${derived}`;
        if (taken.has(key())) sensor.room = `${room} · ${sensor.entity}`;
      }
      taken.add(key());
      return [sensor];
    })
    .sort((a, b) => a.room.localeCompare(b.room) || AIR_KEYS.indexOf(a.kind) - AIR_KEYS.indexOf(b.kind));
}

// The factor that brings a concentration to the unit of the cards. VOC by weight as in the UBA guide levels above.
const airFactor = (kind, unit = "") => {
  const milli = unit.startsWith("mg/") ? 1000 : 1;
  if (kind === "voc") return /g\/m/.test(unit) ? 0.22 * milli : unit === "ppm" ? 1000 : 1;
  return kind === "pm25" || kind === "pm10" ? milli : 1;
};

function airConvert(kind, value, unit) {
  const number = value === null || value === "" ? NaN : Number(value);
  if (kind === "temperature") return unit === "°F" ? (number - 32) / 1.8 : number;
  return number * airFactor(kind, unit);
}

const airUnit = (hass, { entity, attribute }) => {
  const attributes = hass.states[entity]?.attributes ?? {};
  if (!attribute) return attributes.unit_of_measurement;
  return attribute.includes("temperature") ? attributes.temperature_unit ?? hass.config?.unit_system?.temperature : "%";
};

export const airValue = (hass, sensor) => {
  const state = hass.states[sensor.entity];
  if (!state || state.state === "unavailable") return NaN;
  return airConvert(sensor.kind, sensor.attribute ? state.attributes?.[sensor.attribute] : state.state, airUnit(hass, sensor));
};

// Good range and the width of the Fair and Poor bands on both sides of it.
const COMFORT = { temperature: [20, 26], humidity: [30, 60] };
const COMFORT_BANDS = { temperature: [0, 2, 4], humidity: [0, 10, 20] };
const AIR_WORDS = ["Good", "Fair", "Poor", "Very poor"];
const EAQI_WORDS = ["Good", "Fair", "Moderate", "Poor", "Very poor", "Extremely poor"];
const NO_GRADE = { level: -1, word: "–", color: "var(--disabled-text-color, #9e9e9e)" };

const validRange = (range) => Array.isArray(range) && finite(...range) && range[0] < range[1];
const comfortRange = (kind, comfort) => (validRange(comfort?.[kind]) ? comfort[kind] : COMFORT[kind]);
// false in place of a range: no grade.
const isGraded = (kind, comfort) => !(kind in COMFORT && comfort?.[kind] === false);

// All grades of a quantity, best first.
export const airScale = (kind) =>
  kind === "pm25" || kind === "pm10"
    ? EAQI_WORDS.map((word, level) => ({ level, word, color: EAQI_COLORS[level] }))
    : AIR_WORDS.map((word, level) => ({ level, word, color: AIR_COLORS[level] }));

export function airGrade(kind, value, comfort) {
  if (!Number.isFinite(value) || !isGraded(kind, comfort)) return NO_GRADE;
  const scale = airScale(kind);
  const pick = (level) => scale[level === -1 ? scale.length - 1 : level];
  if (COMFORT[kind]) {
    const [low, high] = comfortRange(kind, comfort);
    const off = Math.max(low - value, value - high, 0);
    const grade = pick(COMFORT_BANDS[kind].findIndex((width) => off <= width));
    return off > 0 ? { ...grade, side: value < low ? "low" : "high" } : grade;
  }
  const limits = kind === "pm25" ? EAQI_LIMITS["PM2.5"] : kind === "pm10" ? EAQI_LIMITS.PM10 : AIR_LIMITS[kind];
  return pick(limits.findIndex((limit) => value <= limit));
}

const gradeText = ({ word, side }) => `${word}${side ? `, ${side}` : ""}`;

// Vapour pressure in hPa (Magnus formula), from °C and %.
const vapour = (temperature, humidity = 100) => (humidity / 100) * 6.112 * Math.exp((17.62 * temperature) / (243.12 + temperature));

export function dewPoint(temperature, humidity) {
  if (!finite(temperature, humidity) || humidity <= 0) return NaN;
  const g = Math.log(vapour(temperature, humidity) / 6.112);
  return (243.12 * g) / (17.62 - g);
}

// Water in the air, g/m³.
export const absoluteHumidity = (temperature, humidity) =>
  finite(temperature, humidity) ? (216.7 * vapour(temperature, humidity)) / (273.15 + temperature) : NaN;

// Humidity at the coldest inner corner of an outside wall that just meets the usual minimum insulation: its surface
// lies 30 % of the way from the room to the outdoor temperature (temperature factor 0.7). Mould can grow from 80 %.
export function cornerHumidity(temperature, humidity, outdoor) {
  if (!finite(temperature, humidity, outdoor)) return NaN;
  const surface = Math.min(temperature, outdoor + 0.7 * (temperature - outdoor));
  return Math.min(100, (100 * vapour(temperature, humidity)) / vapour(surface));
}

// The present readings by room, rooms first, then the ducts, outdoors and the rooms outside the home.
export function airRooms(hass, sensors) {
  const rooms = new Map();
  for (const sensor of sensors) {
    const key = `${sensor.place}|${sensor.room}`;
    if (!rooms.has(key)) rooms.set(key, { room: sensor.room, place: sensor.place, values: {}, entities: {}, ...(sensor.comfort && { comfort: sensor.comfort }) });
    const row = rooms.get(key);
    row.values[sensor.kind] = airValue(hass, sensor);
    row.entities[sensor.kind] = sensor.entity;
  }
  const order = ["room", "extract", "supply", "outdoor", "other"];
  return [...rooms.values()]
    .map((row) => ({ ...row, dew: dewPoint(row.values.temperature, row.values.humidity), water: absoluteHumidity(row.values.temperature, row.values.humidity) }))
    .sort((a, b) => order.indexOf(a.place) - order.indexOf(b.place));
}

// The rows that stand for the air people breathe: rooms and extract air, or the supply air when nothing else measures a kind.
const indoorFirst = (items, has = () => true) => {
  const indoor = items.filter((item) => INDOOR.includes(item.place) && has(item));
  return indoor.length ? indoor : items.filter((item) => item.place === "supply" && has(item));
};

const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

// Mean, extremes and the worst grade of a quantity in the home now.
export function airSummary(rows, kind, comfort) {
  const items = indoorFirst(rows, (row) => Number.isFinite(row.values[kind])).map((row) => ({
    room: row.room, entity: row.entities[kind], value: row.values[kind], grade: airGrade(kind, row.values[kind], comfort),
  }));
  if (!items.length) return null;
  const [low, high] = COMFORT[kind] ? comfortRange(kind, comfort) : [0, 0];
  const middle = (low + high) / 2;
  // At the same grade the value further from the comfort range, or the higher concentration, is the worse one.
  const harm = (item) => (COMFORT[kind] ? Math.abs(item.value - middle) : item.value);
  const sorted = [...items].sort((a, b) => a.value - b.value);
  return {
    mean: average(items.map((item) => item.value)), low: sorted[0], high: sorted.at(-1), count: items.length,
    good: items.filter((item) => item.grade.level === 0).length,
    worst: items.reduce((a, b) => (b.grade.level > a.grade.level || (b.grade.level === a.grade.level && harm(b) > harm(a)) ? b : a)),
  };
}

const AIR_STYLE = `
  .monitor > .rooms { grid-column: 1 / -1; }
  .table { overflow-x: auto; }
  .check b { text-align: right; }
  td.value { white-space: nowrap; }
  td.value .lamp { display: inline-block; margin-right: 6px; vertical-align: 1px; }
  td .index { display: inline-block; min-width: 1.6em; color: var(--muted); font-size: 11px; }
  tr.apart td { color: var(--muted); }
  .kpi b .lamp { display: inline-block; margin-left: 8px; vertical-align: 3px; }
  .dot { fill: var(--l1); stroke: var(--card-background-color, #fff); stroke-width: 2; }
  .dot.off { fill: var(--l2); }
  text.in-dot { fill: #fff; font-size: 10px; font-weight: 600; pointer-events: none; }
  .comfort { fill: var(--good); opacity: 0.12; }
  .picks { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 10px; }
  .picks > span { font-size: 11px; color: var(--muted); min-width: 52px; }
  .picks button { font: inherit; font-size: 0.85em; border: 1px solid var(--line); border-radius: 4px; padding: 4px 10px; cursor: pointer;
    background: none; color: var(--primary-text-color); }
  .picks button[aria-pressed="true"] { background: var(--l1); border-color: var(--l1); color: #fff; }
  .picks button:focus-visible { outline: 2px solid var(--l1); outline-offset: 2px; }
  .band { fill: var(--muted); opacity: 0.18; }
  .line-mean { fill: none; stroke: var(--primary-text-color); stroke-width: 2; stroke-linejoin: round; }
  .line-room { fill: none; stroke: var(--l1); stroke-width: 2; stroke-linejoin: round; }
  .line-out { fill: none; stroke: var(--l2); stroke-width: 2; stroke-linejoin: round; }
  .box { fill: var(--l1); opacity: 0.45; } .whisker { stroke: var(--l1); stroke-width: 2; } .median { stroke: var(--primary-text-color); stroke-width: 2; }
  .present { fill: var(--l2); stroke: var(--card-background-color, #fff); stroke-width: 2; }
  .classes { display: grid; grid-template-columns: minmax(70px, 30%) minmax(0, 1fr) auto; gap: 8px; align-items: center; font-size: 12px; }
  .classes > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .classes > b { font-weight: 500; text-align: right; font-variant-numeric: tabular-nums; }
  .classes > div { display: flex; gap: 2px; height: 14px; } .classes i { min-width: 2px; border-radius: 2px; }
`;

const kindTerm = (kind) => term(AIR_KINDS[kind].name, `air_${kind}`);

const airEntities = (hass, config) => config.sensors ?? airSensors(hass, { grenton: grentonEntities(hass) });

// The air of the whole home now: key figures, a table of the rooms, the comfort diagram and checks.
export class ComfortAirQualityCard extends MeasuredCard {
  get _style() {
    return ENERGY_STYLE + AIR_STYLE;
  }

  getCardSize() {
    return 10;
  }

  _render() {
    if (!this._hass || !this._config) return;
    const sensors = airEntities(this._hass, this._config);
    const rows = airRooms(this._hass, sensors);
    const signature = JSON.stringify([rows, this._width, this._hass.themes?.darkMode, this._hass.locale]);
    if (signature === this._signature) return;
    this._signature = signature;
    this._paint(this._html(rows));
  }

  _html(all) {
    const fmt = numberFormat(this._hass);
    const { comfort } = this._config;
    const rows = all.filter((row) => row.place !== "other");
    const others = all.filter((row) => row.place === "other");
    const kinds = AIR_KEYS.filter((kind) => rows.some((row) => kind in row.entities));
    const summaries = Object.fromEntries(kinds.map((kind) => [kind, airSummary(rows, kind, comfort)]));
    const present = kinds.filter((kind) => summaries[kind]);
    const shell = (chip, content) => `<ha-card class="${this._hass.themes?.darkMode ? "dark" : ""}">
        <div class="header"><span class="title">${escapeHtml(this._config.title ?? "Air quality")}</span>
          <span class="model">${chip ? `${rows.filter((row) => row.place === "room").length} rooms, ${all.reduce((sum, row) => sum + Object.keys(row.entities).length, 0)} readings` : ""}</span>${chip}</div>${content}</ha-card>`;
    const apart = others.length ? this._others(others, fmt) : "";
    if (!present.length) return shell("", `<div class="note">No air sensor${apart ? " of the home" : ""} reports a value now.</div>${apart && `<div class="panels monitor">${apart}</div>`}`);
    // Each scale has its own number of steps, so they are compared by the share of the way to the worst one.
    const worst = present
      .map((kind) => ({ kind, ...summaries[kind].worst }))
      .reduce((a, b) => (b.grade.level / airScale(b.kind).length > a.grade.level / airScale(a.kind).length ? b : a));
    const chip = `<span class="chip"><i class="lamp" style="background:${worst.grade.color}"></i>${term(
      worst.grade.level === 0 ? "All good" : escapeHtml(`${AIR_KINDS[worst.kind].name}: ${gradeText(worst.grade)}`), "air_status")}</span>`;
    const outdoor = rows.find((row) => row.place === "outdoor");
    const inner = (this._width ?? 1000) - 34;
    const half = inner >= 1000 ? (inner - 12) / 2 - 26 : inner >= 620 ? (inner - 12) / 2 - 26 : Math.max(260, inner - 26);
    const rooms = rows.filter((row) => INDOOR.includes(row.place)).map((row, n) => ({ ...row, index: n + 1 }));
    const points = rooms.filter((row) => finite(row.values.temperature, row.values.humidity));
    return shell(chip, `
        <div class="kpis">${present.map((kind) => this._kpi(kind, summaries[kind], outdoor, fmt)).join("")}</div>
        <div class="panels monitor">
          ${this._table(rows, rooms, kinds, fmt)}
          ${apart}
          ${points.length ? this._comfort(points, half, fmt) : ""}
          ${this._checks(rooms, present, summaries, outdoor, points.length ? "half" : "full", fmt)}
        </div>`);
  }

  _kpi(kind, { mean, low, high, worst, count }, outdoor, fmt) {
    const { unit, digits } = AIR_KINDS[kind];
    const isComfort = kind in COMFORT;
    const figure = isComfort ? mean : worst.value;
    const grade = isComfort ? airGrade(kind, mean, this._config.comfort) : worst.grade;
    const detail = count === 1
      ? low.room
      : isComfort ? `${fmt(low.value, digits)} ${low.room} – ${fmt(high.value, digits)} ${high.room}` : `highest, ${worst.room}`;
    const out = outdoor?.values[kind];
    return `<div class="kpi" data-entity="${escapeHtml(worst.entity)}">
        <span>${kindTerm(kind)}${isComfort && count > 1 ? ", mean" : ""}</span>
        <b>${fmt(figure, digits)}<small>${unit}</small><i class="lamp" style="background:${grade.color}" data-tip="${gradeText(grade)}"></i></b>
        <span>${escapeHtml(detail)}</span>${Number.isFinite(out) ? `<span>outdoors ${fmt(out, digits)} ${unit}</span>` : ""}</div>`;
  }

  // Garage, cellar and the like: shown with their own ranges, without a part in the figures above.
  _others(rows, fmt) {
    const kinds = AIR_KEYS.filter((kind) => rows.some((row) => kind in row.entities));
    const ranges = rows.flatMap((row) => Object.keys(COMFORT)
      .filter((kind) => kind in row.entities && row.comfort?.[kind])
      .map((kind) => `${row.room} ${row.comfort[kind].map((value) => fmt(value)).join(" to ")} ${AIR_KINDS[kind].unit}`));
    return this._table(rows, [], kinds, fmt, term("Other spaces", "air_others"), "not counted in the home",
      ranges.length ? `Good range: ${ranges.join("; ")}.` : "");
  }

  _table(rows, rooms, kinds, fmt, title = term("Rooms", "air_rooms"), about = "present readings", note = "") {
    const dew = rows.some((row) => Number.isFinite(row.dew));
    const cell = (row, kind) => {
      const value = row.values[kind];
      if (!(kind in row.entities)) return "<td></td>";
      // Comfort is a matter of rooms: ducts and outdoors get no grade for temperature and humidity.
      const grade = kind in COMFORT && ["supply", "outdoor"].includes(row.place) || !isGraded(kind, row.comfort) ? null : airGrade(kind, value, row.comfort ?? this._config.comfort);
      return `<td class="value" data-entity="${escapeHtml(row.entities[kind])}"${grade && grade.level >= 0 ? ` data-tip="${gradeText(grade)}"` : ""}>${
        grade ? `<i class="lamp" style="background:${grade.color}"></i>` : ""}${fmt(value, AIR_KINDS[kind].digits)}</td>`;
    };
    const line = (row) => {
      const index = rooms.find((room) => room.room === row.room && room.place === row.place)?.index;
      return `<tr class="${[...INDOOR, "other"].includes(row.place) ? "" : "apart"}"><td>${rooms.length ? `<span class="index">${index ?? ""}</span>` : ""}${escapeHtml(row.room)}</td>
          ${kinds.map((kind) => cell(row, kind)).join("")}${dew ? `<td>${Number.isFinite(row.dew) ? fmt(row.dew, 1) : ""}</td><td>${Number.isFinite(row.water) ? fmt(row.water, 1) : ""}</td>` : ""}</tr>`;
    };
    return `<div class="panel rooms"><h3>${title} <span>${about}</span></h3>
        <div class="table"><table>
          <tr><th>Room</th>${kinds.map((kind) => `<th>${kindTerm(kind)}<br>${AIR_KINDS[kind].unit}</th>`).join("")}${dew ? `<th>${term("Dew point", "dew_point")}<br>°C</th><th>${term("Water", "water")}<br>g/m³</th>` : ""}</tr>
          ${rows.map(line).join("")}
        </table></div>${note && `<div class="note">${escapeHtml(note)}</div>`}</div>`;
  }

  _comfort(points, width, fmt) {
    const { comfort } = this._config;
    const [coldest, warmest] = comfortRange("temperature", comfort);
    const [driest, dampest] = comfortRange("humidity", comfort);
    const [left, right, top, bottom] = [34, width - 8, 12, 322];
    const temperatures = points.map((point) => point.values.temperature);
    const humidities = points.map((point) => point.values.humidity);
    const from = Math.floor(Math.min(coldest - 2, ...temperatures) - 0.5);
    const to = Math.ceil(Math.max(warmest + 2, ...temperatures) + 0.5);
    const low = Math.max(0, Math.min(driest - 10, ...humidities.map((value) => value - 5)));
    const high = Math.min(100, Math.max(dampest + 10, ...humidities.map((value) => value + 5)));
    const x = (value) => left + ((right - left) * (value - from)) / (to - from);
    const y = (value) => bottom - ((bottom - top) * (value - low)) / (high - low);
    const step = Math.max(1, tickStep(to - from, width / 50));
    const ticks = [];
    for (let value = Math.ceil(from / step) * step; value <= to; value += step) ticks.push(value);
    const dots = points.map(({ room, index, values, dew }) => {
      const good = airGrade("temperature", values.temperature, comfort).level === 0 && airGrade("humidity", values.humidity, comfort).level === 0;
      const [cx, cy] = [x(values.temperature).toFixed(1), y(values.humidity).toFixed(1)];
      const tip = `${index}  ${room}\n${fmt(values.temperature, 1)} °C, ${fmt(values.humidity)} %\nDew point ${fmt(dew, 1)} °C`;
      return `<g data-tip="${escapeHtml(tip)}"><circle class="dot${good ? "" : " off"}" cx="${cx}" cy="${cy}" r="10"/>
          <text class="in-dot" x="${cx}" y="${(Number(cy) + 3.5).toFixed(1)}" text-anchor="middle">${index}</text></g>`;
    });
    return `<div class="panel half"><h3>${term("Comfort diagram", "comfort")} <span>humidity in % over temperature in °C</span></h3>
        <div class="legend"><span><i class="key" style="background:var(--l1)"></i>In the comfort range</span><span><i class="key" style="background:var(--l2)"></i>Outside it</span></div>
        <svg viewBox="0 0 ${width.toFixed(0)} 342" role="img" aria-label="Humidity over temperature of each room">
          <rect class="comfort" x="${x(coldest).toFixed(1)}" y="${y(dampest).toFixed(1)}" width="${(x(warmest) - x(coldest)).toFixed(1)}" height="${(y(driest) - y(dampest)).toFixed(1)}"/>
          ${yAxis(low, high, y, left, right, fmt)}
          ${ticks.map((value) => `<text class="small" x="${x(value).toFixed(1)}" y="${bottom + 16}" text-anchor="middle">${fmt(value)}</text>`).join("")}
          ${dots.join("")}
        </svg><div class="note">The numbers are those of the rooms in the table.</div></div>`;
  }

  _checks(rooms, kinds, summaries, outdoor, cls, fmt) {
    const { comfort } = this._config;
    const check = (name, value, detail, color, word) => `<div class="check"><i class="lamp" style="background:${color}"></i><span>${name}</span><b>${value}</b>
        <small>${escapeHtml(detail)}</small><small class="state">${word}</small></div>`;
    const rows = kinds.map((kind) => {
      const { worst, good, count } = summaries[kind];
      const { unit, digits } = AIR_KINDS[kind];
      const range = kind in COMFORT ? `good from ${comfortRange(kind, comfort).map((value) => fmt(value)).join(" to ")} ${unit}` : `good up to ${fmt(kind === "pm25" ? 5 : kind === "pm10" ? 15 : AIR_LIMITS[kind][0])} ${unit}`;
      return check(kindTerm(kind), `${fmt(worst.value, digits)} ${unit}`, `${worst.room}, ${range}${count > 1 ? `; ${good} of ${count} good` : ""}`, worst.grade.color, gradeText(worst.grade));
    });
    const cold = outdoor?.values.temperature;
    const corner = rooms
      .map((row) => ({ room: row.room, value: row.place === "room" ? cornerHumidity(row.values.temperature, row.values.humidity, cold) : NaN }))
      .filter((row) => Number.isFinite(row.value))
      .sort((a, b) => b.value - a.value)[0];
    if (corner) {
      const risk = corner.value >= 80;
      rows.push(check(term("Cold corners", "corner"), `≈ ${fmt(corner.value)} %`, `${corner.room}, mould can grow from 80 %`, risk ? "var(--warn)" : "var(--good)", risk ? "Mould risk if it lasts" : "OK"));
    }
    const inside = rooms.filter((row) => Number.isFinite(row.water)).map((row) => row.water);
    if (inside.length && Number.isFinite(outdoor?.water)) {
      const difference = average(inside) - outdoor.water;
      rows.push(check(term("Water in the air", "airing"), `${fmt(average(inside), 1)} g/m³`, `outdoors ${fmt(outdoor.water, 1)} g/m³`, "var(--l1)",
        Math.abs(difference) < 0.5 ? "Airing changes little" : difference > 0 ? "Airing dries" : "Airing adds moisture"));
    }
    return `<div class="panel ${cls}"><h3>${term("Air checks", "air_checks")} <span>worst room now</span></h3>${rows.join("")}</div>`;
  }
}

const HISTORY_DAYS = 7;

// Time-weighted means on a grid of steps; each value holds until the next sample.
export function stepMeans(samples, from, to, step) {
  const sums = new Map();
  samples.forEach(({ t, value }, n) => {
    if (!Number.isFinite(value)) return;
    const end = Math.min(to, samples[n + 1]?.t ?? to);
    for (let at = Math.max(from, t); at < end;) {
      const start = Math.floor(at / step) * step;
      const until = Math.min(end, start + step);
      const cell = sums.get(start) ?? [0, 0];
      sums.set(start, [cell[0] + value * (until - at), cell[1] + until - at]);
      at = until;
    }
  });
  return new Map([...sums].sort(([a], [b]) => a - b).map(([start, [sum, weight]]) => [start, sum / weight]));
}

// The value below which a share of the sorted values lies.
export const quantile = (sorted, share) => {
  if (!sorted.length) return NaN;
  const at = (sorted.length - 1) * share;
  const below = Math.floor(at);
  return sorted[below] + (sorted[Math.min(below + 1, sorted.length - 1)] - sorted[below]) * (at - below);
};

// Equal bins on round limits over the values, with the share of values in each.
export function histogram(values, count = 14, smallest = 0) {
  if (!values.length) return [];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const step = Math.max(smallest, tickStep(Math.max(high - low, 1e-6), count));
  const first = Math.floor(low / step + 1e-9);
  const last = Math.floor(high / step + 1e-9);
  const bins = Array.from({ length: last - first + 1 }, (_, n) => ({ from: (first + n) * step, to: (first + n + 1) * step, count: 0 }));
  for (const value of values) bins[Math.min(last, Math.floor(value / step + 1e-9)) - first].count += 1;
  return bins.map((bin) => ({ ...bin, share: bin.count / values.length }));
}

// Mean, lowest and highest over several series at each moment that at least half of them have: a mean of few rooms
// next to a mean of all would look like a change of the air.
export function spread(series) {
  const moments = [...new Set(series.flatMap(({ values }) => [...values.keys()]))].sort((a, b) => a - b);
  const enough = series.filter(({ values }) => values.size).length / 2;
  return moments.flatMap((start) => {
    const items = series.filter(({ values }) => values.has(start)).map(({ room, values }) => ({ room, value: values.get(start) }));
    return items.length < enough ? [] : {
      start, mean: average(items.map((item) => item.value)),
      low: items.reduce((a, b) => (b.value < a.value ? b : a)), high: items.reduce((a, b) => (b.value > a.value ? b : a)),
    };
  });
}

const DIVERGING = ["#2166ac", "#67a9cf", "#bcd7e6", "#d9d9d9", "#f4c3a8", "#ef8a62", "#b2182b"];
const DAMP = ["#dbe9f6", "#bcd6ec", "#94c0e0", "#66a4d2", "#3f85bf", "#2166a5", "#0d4580"];

// Colour steps of a heat map: cold to warm, dry to damp, or clean to polluted.
function heatScale(kind, values) {
  const { span, floor } = AIR_KINDS[kind];
  let low = Math.min(...values);
  let high = Math.max(...values);
  if (span) {
    const wider = Math.max(0, span - (high - low)) / 2;
    [low, high] = [low - wider, high + wider];
  } else {
    // Clean air stays green, however little it varies.
    low = Math.min(floor, low);
    high = Math.max(high, kind === "pm25" ? 50 : kind === "pm10" ? 120 : AIR_LIMITS[kind][2]);
  }
  const steps = kind === "temperature" ? DIVERGING : kind === "humidity" ? DAMP : HEAT_COLORS;
  return { low, high, steps, color: (value) => steps[Math.max(0, Math.min(steps.length - 1, Math.floor(((value - low) / (high - low)) * steps.length)))] };
}

// The recorded air: one quantity at a time, for the whole home or one room.
export class ComfortAirAnalysisCard extends RecorderCard {
  get _style() {
    return ENERGY_STYLE + AIR_STYLE;
  }

  getCardSize() {
    return 16;
  }

  setConfig(config) {
    this._samples = {};
    this._samplesTo = null;
    super.setConfig(config);
  }

  _entities() {
    return airEntities(this._hass, this._config);
  }

  get _view() {
    return [this._kind, this._room];
  }

  _listen() {
    super._listen();
    this.shadowRoot.addEventListener("click", (event) => {
      const button = event.target.closest?.("button[data-pick]");
      if (!button) return;
      const { pick, value } = button.dataset;
      if (pick === "kind") this._kind = value;
      else this._room = value || null;
      this._render();
      // The redraw replaced the button that had the focus.
      [...this.shadowRoot.querySelectorAll("button[data-pick]")].find((other) => other.dataset.pick === pick && other.dataset.value === value)?.focus();
    });
  }

  async _load() {
    const sensors = this._entities();
    const now = Date.now();
    const recorded = [...new Set(sensors.filter((sensor) => !sensor.attribute).map((sensor) => sensor.entity))];
    const statistics = (days, period) =>
      recorded.length
        ? this._hass.callWS({
            type: "recorder/statistics_during_period",
            start_time: new Date(now - days * DAY).toISOString(),
            statistic_ids: recorded, period, types: ["mean"], units: { temperature: "°C" },
          })
        : {};
    const [hours, fine] = await Promise.all([statistics(HEATMAP_DAYS, "hour"), statistics(1, "5minute")]);
    // Thermostats, and sensors without a state class, have no statistics: their states are averaged here.
    const others = sensors.filter((sensor) => !hours[sensor.entity]?.length && !fine[sensor.entity]?.length);
    await this._loadHistory(others, now);
    return sensors.map((sensor) => {
      if (others.includes(sensor)) {
        const samples = this._samples[`${sensor.entity}|${sensor.attribute ?? ""}`] ?? [];
        return { ...sensor, hours: stepMeans(samples, now - HISTORY_DAYS * DAY, now, HOUR), quarters: stepMeans(samples, now - DAY, now, QUARTER) };
      }
      const factor = airFactor(sensor.kind, airUnit(this._hass, sensor));
      const means = (rows, step) => {
        const groups = new Map();
        for (const { start, mean } of rows ?? []) {
          if (!Number.isFinite(mean)) continue;
          const key = Math.floor(start / step) * step;
          groups.set(key, [...(groups.get(key) ?? []), mean * factor]);
        }
        return new Map([...groups].map(([start, values]) => [start, average(values)]));
      };
      return { ...sensor, hours: means(hours[sensor.entity], HOUR), quarters: means(fine[sensor.entity], QUARTER) };
    });
  }

  // States since the last refresh, added to those already read.
  async _loadHistory(sensors, now) {
    const oldest = now - HISTORY_DAYS * DAY;
    const config = this._config;
    const read = async (list, withAttributes) => {
      if (!list.length) return {};
      return this._hass.callWS({
        type: "history/history_during_period",
        start_time: new Date(this._samplesTo ?? oldest).toISOString(), end_time: new Date(now).toISOString(),
        entity_ids: [...new Set(list.map((sensor) => sensor.entity))],
        include_start_time_state: true, significant_changes_only: false, minimal_response: !withAttributes, no_attributes: !withAttributes,
      });
    };
    const [states, attributes] = await Promise.all([
      read(sensors.filter((sensor) => !sensor.attribute), false), read(sensors.filter((sensor) => sensor.attribute), true),
    ]);
    if (config !== this._config) return;
    for (const sensor of sensors) {
      const key = `${sensor.entity}|${sensor.attribute ?? ""}`;
      const unit = airUnit(this._hass, sensor);
      const samples = [...(this._samples[key] ?? [])];
      for (const row of (sensor.attribute ? attributes : states)[sensor.entity] ?? []) {
        const raw = sensor.attribute ? row.a?.[sensor.attribute] : row.s;
        const value = row.s === "unavailable" || raw === undefined ? NaN : airConvert(sensor.kind, raw, unit);
        const t = (row.lu ?? row.lc) * 1000;
        if (samples.length && (t <= samples.at(-1).t || Object.is(samples.at(-1).value, value))) continue;
        samples.push({ t, value });
      }
      while (samples.length > 1 && samples[1].t <= oldest) samples.shift();
      this._samples[key] = samples;
    }
    this._samplesTo = now;
  }

  _html() {
    const shell = (content) => `<ha-card class="${this._hass.themes?.darkMode ? "dark" : ""}">
        <div class="header"><span class="title">${escapeHtml(this._config.title ?? "Air analysis")}</span></div>${content}</ha-card>`;
    if (!this._data) return shell('<div class="note">Loading history…</div>');
    if (this._data.error) return shell('<div class="note">The history could not be read. The card needs the Home Assistant recorder and tries again in 5 minutes.</div>');
    const all = this._data.rows.filter((series) => series.hours.size || series.quarters.size);
    const kinds = AIR_KEYS.filter((kind) => indoorFirst(all.filter((series) => series.kind === kind)).length || all.some((series) => series.kind === kind && series.place === "other"));
    if (!kinds.length) return shell('<div class="note">No history yet. Home Assistant records the first values within an hour.</div>');
    const kind = kinds.includes(this._kind) ? this._kind : kinds[0];
    const home = indoorFirst(all.filter((item) => item.kind === kind));
    // A room outside the home is shown alone, on its own scale.
    const others = all.filter((item) => item.kind === kind && item.place === "other");
    const apart = others.find((item) => item.room === this._room) ?? (home.length ? undefined : others[0]);
    const series = apart ? [apart] : home;
    const outdoor = all.find((item) => item.kind === kind && item.place === "outdoor");
    const room = series.find((item) => item.room === this._room);

    const zone = this._hass.locale?.time_zone === "server" ? this._hass.config?.time_zone : undefined;
    const language = this._hass.locale?.language ?? "en";
    const dayName = (date, options) => new Intl.DateTimeFormat(language, { timeZone: "UTC", ...options }).format(Date.parse(`${date}T12:00:00Z`));
    const context = { kind, ...AIR_KINDS[kind], zone, dayName, fmt: numberFormat(this._hass), comfort: apart ? apart.comfort : this._config.comfort, now: this._data.at };
    const button = (pick, value, text, pressed) => `<button data-pick="${pick}" data-value="${escapeHtml(value)}" aria-pressed="${pressed}">${escapeHtml(text)}</button>`;
    const inner = (this._width ?? 1000) - 34;
    const wide = Math.max(260, inner - 26);
    const half = inner >= 1000 ? (inner - 12) / 2 - 26 : wide;
    const subject = room ? [room] : series;
    const name = room?.room ?? (series.length > 1 ? "mean of all rooms" : series[0].room);
    const hourly = spread(subject.map((item) => ({ room: item.room, values: item.hours })));
    const week = (item) => [...item.hours].filter(([start]) => start >= context.now - 7 * DAY).map(([, value]) => value);
    return shell(`
        <div class="picks"><span>Quantity</span>${kinds.map((key) => button("kind", key, AIR_KINDS[key].name, key === kind)).join("")}</div>
        ${home.length + others.length > 1 ? `<div class="picks"><span>Room</span>${home.length > 1 ? button("room", "", "All rooms", !room) : ""}${home.map((item) => button("room", item.room, item.room, item === room || home.length === 1 && !apart)).join("")}</div>` : ""}
        ${others.length && home.length + others.length > 1 ? `<div class="picks"><span>${term("Other", "air_others")}</span>${others.map((item) => button("room", item.room, item.room, item === apart)).join("")}</div>` : ""}
        <div class="panels analysis">
          ${this._trend(series, room, outdoor, wide, context)}
          ${this._distribution(subject.flatMap(week), room?.room ?? (series.length > 1 ? "all rooms" : series[0].room), half, context)}
          ${this._days(hourly, name, half, context)}
          ${series.length > 1 ? this._roomHours(series, wide, context) : ""}
          ${this._ranges(series.map((item) => ({ room: item.room, entity: item.entity, values: week(item).sort((a, b) => a - b), now: airValue(this._hass, item) })), half, context)}
          ${this._classes(series.map((item) => ({ room: item.room, values: week(item) })), context)}
        </div>`);
  }

  _trend(series, room, outdoor, width, { kind, unit, digits, fmt, zone, comfort }) {
    const rows = spread(series.map((item) => ({ room: item.room, values: item.quarters })));
    if (rows.length < 2) return "";
    const [left, right, top, bottom] = [34, width, 12, 210];
    // Outdoor temperature and humidity would flatten the curves of the rooms: they are in the tooltip only.
    const drawOutdoor = outdoor && !(kind in COMFORT);
    const all = [...rows.flatMap((row) => [row.low.value, row.high.value]), ...(drawOutdoor ? outdoor.quarters.values() : [])];
    const lowest = Math.min(...all);
    const highest = Math.max(...all);
    const margin = Math.max((AIR_KINDS[kind].span ?? 10) - (highest - lowest), (highest - lowest) * 0.15) / 2;
    const low = kind === "pm25" || kind === "pm10" ? 0 : Math.max(kind === "temperature" ? -50 : 0, lowest - margin);
    const high = highest + margin;
    const first = rows[0].start;
    const last = rows.at(-1).start + QUARTER;
    const x = (t) => left + ((right - left) * (t - first)) / (last - first);
    const y = (value) => bottom - ((bottom - top) * (value - low)) / (high - low);
    // A gap in the records is a gap in the line.
    const runs = (points) => points.reduce((list, point) => {
      if (!list.length || point[0] - list.at(-1).at(-1)[0] > 2 * QUARTER) list.push([]);
      list.at(-1).push(point);
      return list;
    }, []);
    const at = ([start, value]) => `${x(start + QUARTER / 2).toFixed(1)},${y(value).toFixed(1)}`;
    const line = (points, cls) => runs(points).map((run) => `<path class="${cls}" d="M${run.map(at).join(" L")}"/>`).join("");
    const band = series.length > 1
      ? runs(rows.map((row) => [row.start, row])).map((run) => `<path class="band" d="M${run.map(([start, row]) => at([start, row.high.value])).join(" L")} L${[...run].reverse().map(([start, row]) => at([start, row.low.value])).join(" L")} Z"/>`).join("")
      : "";
    const graded = isGraded(kind, comfort);
    const limits = !graded ? [] : kind in COMFORT ? comfortRange(kind, comfort) : [kind === "pm25" ? 5 : kind === "pm10" ? 15 : AIR_LIMITS[kind][0]];
    const slot = x(first + QUARTER) - x(first);
    const everyHours = width < 500 ? 6 : 3;
    const hits = rows.map((row) => {
      const clock = localTime(row.start, zone);
      const tip = [
        `${clock.clock}`,
        ...(series.length > 1
          ? [`Mean  ${fmt(row.mean, digits)} ${unit}`, `Highest  ${fmt(row.high.value, digits)} ${unit}, ${row.high.room}`, `Lowest  ${fmt(row.low.value, digits)} ${unit}, ${row.low.room}`]
          : [`${fmt(row.mean, digits)} ${unit}`]),
        room?.quarters.has(row.start) && `${room.room}  ${fmt(room.quarters.get(row.start), digits)} ${unit}`,
        outdoor?.quarters.has(row.start) && `Outdoors  ${fmt(outdoor.quarters.get(row.start), digits)} ${unit}`,
      ].filter(Boolean).join("\n");
      return `${clock.minute % (everyHours * 60) === 0 ? `<text class="small" x="${x(row.start).toFixed(1)}" y="${bottom + 16}" text-anchor="${x(row.start) > right - 16 ? "end" : "middle"}">${clock.clock}</text>` : ""}
        <rect class="hit" x="${x(row.start).toFixed(1)}" y="${top}" width="${slot.toFixed(1)}" height="${bottom - top}" data-tip="${escapeHtml(tip)}"/>`;
    });
    const key = (color, text) => `<span><i class="key" style="background:${color}"></i>${text}</span>`;
    return `<div class="panel wide"><h3>${kindTerm(kind)} <span>last 24 h, 15-minute means in ${unit}</span></h3>
        <div class="legend">${series.length > 1 ? key("color-mix(in srgb, var(--muted) 30%, transparent)", "Lowest to highest room") + key("var(--primary-text-color)", "Mean of the rooms") : ""}
          ${room ? key("var(--l1)", escapeHtml(room.room)) : ""}${drawOutdoor ? key("var(--l2)", "Outdoors") : ""}${graded ? `<span>${term("Dashed: limit of Good", "air_limit")}</span>` : ""}</div>
        <svg viewBox="0 0 ${width} 232" role="img" aria-label="${AIR_KINDS[kind].name} in the last 24 hours">
          ${yAxis(low, high, y, left, right, fmt)}${band}
          ${limits.filter((value) => value > low && value < high).map((value) => `<path class="limit guide" d="M${left},${y(value).toFixed(1)} H${right}"/>`).join("")}
          ${drawOutdoor ? line([...outdoor.quarters].filter(([start]) => start >= first), "line-out") : ""}
          ${line(rows.map((row) => [row.start, row.mean]), series.length > 1 ? "line-mean" : "line-room")}
          ${room ? line([...room.quarters], "line-room") : ""}${hits.join("")}
        </svg></div>`;
  }

  _distribution(values, name, width, { kind, unit, digits, fmt, comfort }) {
    if (!values.length) return "";
    const bins = histogram(values, 16, digits ? 0.1 : 1);
    const sorted = [...values].sort((a, b) => a - b);
    const [left, right, top, bottom] = [34, width, 12, 170];
    const high = Math.max(...bins.map((bin) => bin.share)) * 108;
    const y = (value) => bottom - ((bottom - top) * value) / high;
    const slot = (right - left) / bins.length;
    const bar = Math.min(40, slot - 2);
    const every = Math.ceil(44 / slot);
    const places = bins[0].to - bins[0].from < 1 ? 1 : 0;
    const marks = bins.map((bin, n) => {
      const grade = airGrade(kind, (bin.from + bin.to) / 2, comfort);
      const x = left + n * slot + (slot - bar) / 2;
      const tip = `${fmt(bin.from, places)} to ${fmt(bin.to, places)} ${unit}\n${fmt(100 * bin.share, 1)} % of the hours${grade.level >= 0 ? `\n${gradeText(grade)}` : ""}`;
      return `${bin.count ? `<rect x="${x.toFixed(1)}" y="${y(100 * bin.share).toFixed(1)}" width="${bar.toFixed(1)}" height="${(bottom - y(100 * bin.share)).toFixed(1)}" rx="2" fill="${grade.color}"/>` : ""}
        ${n % every === 0 ? `<text class="small" x="${(left + n * slot).toFixed(1)}" y="${bottom + 16}" text-anchor="middle">${fmt(bin.from, places)}</text>` : ""}
        <rect class="hit" x="${(left + n * slot).toFixed(1)}" y="${top}" width="${slot.toFixed(1)}" height="${bottom - top}" data-tip="${escapeHtml(tip)}"/>`;
    });
    const figure = (label, key, value) => `<div><span>${term(label, key)}</span><b>${fmt(value, digits)} <small>${unit}</small></b></div>`;
    return `<div class="panel"><h3>${term("Distribution", "distribution")} <span>${escapeHtml(name)}, % of the hours of 7 days</span></h3>
        ${isGraded(kind, comfort) ? this._gradeLegend(kind) : ""}
        <svg viewBox="0 0 ${width} 192" role="img" aria-label="Histogram of ${AIR_KINDS[kind].name} over 7 days">${yAxis(0, high, y, left, right, fmt)}${marks.join("")}</svg>
        <div class="stats">${figure("Lowest 5 %", "p5", quantile(sorted, 0.05))}${figure("Median", "median", quantile(sorted, 0.5))}${figure("Highest 5 %", "p95", quantile(sorted, 0.95))}</div></div>`;
  }

  _gradeLegend(kind) {
    return `<div class="legend">${airScale(kind).map(({ word, color }) => `<span><i class="key" style="background:${color}"></i>${word}</span>`).join("")}</div>`;
  }

  // rows: [{ label, cells: [{ value, tip }] }], drawn as coloured cells under the given column labels.
  _cells(rows, columns, width, labelWidth, { kind, unit, digits, fmt }, about) {
    const values = rows.flatMap((row) => row.cells.flatMap((cell) => (cell ? [cell.value] : [])));
    const { low, high, steps, color } = heatScale(kind, values);
    const height = 18;
    const cell = (width - labelWidth) / columns.length;
    const gap = cell > 8 ? 2 : 1;
    const longest = Math.floor(labelWidth / 6.2);
    return `<svg viewBox="0 0 ${width} ${rows.length * height + 20}" role="img" aria-label="${about}">
          ${rows.map(({ label, cells }, n) => `<text class="small" x="0" y="${n * height + 13}">${escapeHtml(label.length > longest ? `${label.slice(0, longest - 1)}…` : label)}</text>
            ${cells.map((item, k) => (item ? `<rect class="cell" x="${(labelWidth + k * cell).toFixed(1)}" y="${n * height + 1}" width="${(cell - gap).toFixed(1)}" height="${height - 2}" rx="2" fill="${color(item.value)}" data-tip="${escapeHtml(item.tip)}"/>` : "")).join("")}`).join("")}
          ${columns.map((text, k) => (text && labelWidth + k * cell < width - 28 ? `<text class="small" x="${(labelWidth + k * cell).toFixed(1)}" y="${rows.length * height + 16}">${text}</text>` : "")).join("")}
        </svg>
        <div class="scale">${fmt(low, digits)}${steps.map((step) => `<i style="background:${step}"></i>`).join("")}${fmt(high, digits)} ${unit}</div>`;
  }

  _days(hourly, name, width, context) {
    const { kind, unit, digits, fmt, zone, dayName } = context;
    const days = new Map();
    for (const { start, mean } of hourly) {
      const at = localTime(start, zone);
      if (!days.has(at.date)) days.set(at.date, Array(24).fill(null));
      const hour = Math.floor(at.minute / 60);
      days.get(at.date)[hour] = { value: mean, tip: `${dayName(at.date, { weekday: "short", day: "numeric", month: "short" })}, ${hour}–${hour + 1} h  ${fmt(mean, digits)} ${unit}` };
    }
    if (!days.size) return "";
    const rows = [...days].slice(-HEATMAP_DAYS).map(([date, cells]) => ({ label: dayName(date, { weekday: "short", day: "numeric" }), cells }));
    return `<div class="panel"><h3>${term("Hours and days", "air_days")} <span>${escapeHtml(name)}</span></h3>
        ${this._cells(rows, Array.from({ length: 24 }, (_, hour) => (hour % 6 ? "" : `${hour}:00`)), width, 56, context, `${AIR_KINDS[kind].name} of each hour by day`)}</div>`;
  }

  _roomHours(series, width, context) {
    const { kind, unit, digits, fmt, zone, now } = context;
    const end = Math.floor(now / HOUR) * HOUR;
    const starts = Array.from({ length: 24 }, (_, n) => end - (23 - n) * HOUR);
    const rows = series.map(({ room, quarters }) => ({
      label: room,
      cells: starts.map((start) => {
        const values = [0, 1, 2, 3].map((n) => quarters.get(start + n * QUARTER)).filter(Number.isFinite);
        if (!values.length) return null;
        const value = average(values);
        return { value, tip: `${room}, ${localTime(start, zone).clock}\n${fmt(value, digits)} ${unit}` };
      }),
    }));
    if (!rows.some((row) => row.cells.some(Boolean))) return "";
    const every = width < 500 ? 6 : 3;
    const columns = starts.map((start) => localTime(start, zone)).map(({ minute, clock }) => (Math.floor(minute / 60) % every ? "" : clock));
    return `<div class="panel wide"><h3>${term("Rooms by hour", "air_room_hours")} <span>last 24 h, hourly means</span></h3>
        ${this._cells(rows, columns, width, width < 500 ? 90 : 170, context, `${AIR_KINDS[kind].name} of each room by hour`)}</div>`;
  }

  _ranges(rooms, width, { kind, unit, digits, fmt, comfort }) {
    const shown = rooms.filter((room) => room.values.length);
    if (!shown.length) return "";
    const labelWidth = width < 420 ? 90 : 150;
    const [left, right, row] = [labelWidth, width - 10, 26];
    const figures = shown.map((room) => ({ ...room, marks: [0.05, 0.25, 0.5, 0.75, 0.95].map((share) => quantile(room.values, share)) }));
    const all = figures.flatMap((room) => [...room.marks, ...(Number.isFinite(room.now) ? [room.now] : [])]);
    const margin = Math.max((AIR_KINDS[kind].span ?? 10) - (Math.max(...all) - Math.min(...all)), (Math.max(...all) - Math.min(...all)) * 0.1) / 2;
    const low = Math.min(...all) - margin;
    const high = Math.max(...all) + margin;
    const x = (value) => left + ((right - left) * (value - low)) / (high - low);
    const clamp = (value) => Math.max(left, Math.min(right, x(value)));
    const bottom = shown.length * row;
    const step = tickStep(high - low, Math.max(2, (right - left) / 60));
    const ticks = [];
    for (let n = Math.ceil(low / step); n * step <= high; n += 1) ticks.push(n * step);
    const graded = isGraded(kind, comfort);
    const range = !graded ? [0, 0] : kind in COMFORT ? comfortRange(kind, comfort) : [-Infinity, kind === "pm25" ? 5 : kind === "pm10" ? 15 : AIR_LIMITS[kind][0]];
    const longest = Math.floor(labelWidth / 6.4);
    const rows = figures.map(({ room, entity, marks, now }, n) => {
      const y = n * row + row / 2;
      const tip = `${room}\nMedian  ${fmt(marks[2], digits)} ${unit}\nMiddle half  ${fmt(marks[1], digits)} to ${fmt(marks[3], digits)}\n90 % of the time  ${fmt(marks[0], digits)} to ${fmt(marks[4], digits)}\nNow  ${fmt(now, digits)}`;
      const [p5, p25, p50, p75, p95] = marks.map((value) => x(value).toFixed(1));
      return `<text class="small" x="0" y="${y + 4}">${escapeHtml(room.length > longest ? `${room.slice(0, longest - 1)}…` : room)}</text>
        <path class="whisker" d="M${p5},${y} H${p95}"/><rect class="box" x="${p25}" y="${y - 7}" width="${Math.max(1, p75 - p25).toFixed(1)}" height="14" rx="2"/>
        <path class="median" d="M${p50},${y - 7} V${y + 7}"/>${Number.isFinite(now) ? `<circle class="present" cx="${x(now).toFixed(1)}" cy="${y}" r="5"/>` : ""}
        <rect class="hit" x="0" y="${n * row}" width="${width}" height="${row}" data-entity="${escapeHtml(entity)}" data-tip="${escapeHtml(tip)}"/>`;
    });
    return `<div class="panel"><h3>${term("Range by room", "air_range")} <span>7 days, in ${unit}</span></h3>
        <div class="legend"><span><i class="key" style="background:color-mix(in srgb, var(--l1) 45%, transparent)"></i>${term("Middle half", "air_half")}</span><span>${term("Line: 90 % of the time", "air_most")}</span><span><i class="key" style="background:var(--l2);border-radius:50%"></i>Now</span>${graded ? '<span><i class="key" style="background:color-mix(in srgb, var(--good) 15%, transparent)"></i>Good</span>' : ""}</div>
        <svg viewBox="0 0 ${width} ${bottom + 20}" role="img" aria-label="Range of ${AIR_KINDS[kind].name} in each room over 7 days">
          ${clamp(range[1]) > clamp(range[0]) ? `<rect class="comfort" x="${clamp(range[0]).toFixed(1)}" y="0" width="${(clamp(range[1]) - clamp(range[0])).toFixed(1)}" height="${bottom}"/>` : ""}
          ${ticks.map((tick) => `<path class="axis" d="M${x(tick).toFixed(1)},0 V${bottom}"/><text class="small" x="${x(tick).toFixed(1)}" y="${bottom + 16}" text-anchor="middle">${fmt(tick, step < 1 ? 1 : 0)}</text>`).join("")}
          ${rows.join("")}
        </svg></div>`;
  }

  _classes(rooms, { kind, fmt, comfort }) {
    if (!isGraded(kind, comfort)) return "";
    const rows = rooms.filter((room) => room.values.length).map(({ room, values }) => {
      const counts = airScale(kind).map((grade) => ({ ...grade, share: (100 * values.filter((value) => airGrade(kind, value, comfort).level === grade.level).length) / values.length }));
      return { room, counts };
    });
    if (!rows.length) return "";
    return `<div class="panel"><h3>${term("Time in each class", "air_classes")} <span>7 days, good share on the right</span></h3>
        ${this._gradeLegend(kind)}
        ${rows.map(({ room, counts }) => `<div class="classes" style="margin-top:8px"><span>${escapeHtml(room)}</span>
          <div>${counts.filter(({ share }) => share > 0).map(({ word, color, share }) => `<i style="flex:${share.toFixed(2)};background:${color}" data-tip="${escapeHtml(`${room}\n${word}  ${fmt(share, 1)} % of the time`)}"></i>`).join("")}</div>
          <b>${fmt(counts[0].share)} %</b></div>`).join("")}</div>`;
  }
}

// --- Sun and blinds --------------------------------------------------------------------------------------

export const SUN_CARD = "comfort-sun-card";

const SIDES = ["north", "east", "south", "west"];
const SIDE_NAMES = { north: "North", east: "East", south: "South", west: "West" };
const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const RAD = Math.PI / 180;
const turn = (degrees) => ((degrees % 360) + 360) % 360;
export const compassPoint = (azimuth) => COMPASS[Math.round(turn(azimuth) / 22.5) % 16];

// Azimuth (clockwise from north) and elevation of the sun in degrees, good to about 0.1°, without refraction.
export function sunPosition(t, latitude, longitude) {
  const d = t / DAY - 10957.5;
  const g = (357.529 + 0.98560028 * d) * RAD;
  const ecliptic = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const tilt = (23.439 - 0.00000036 * d) * RAD;
  const declination = Math.asin(Math.sin(tilt) * Math.sin(ecliptic));
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(ecliptic), Math.cos(ecliptic));
  const hour = (280.46062 + 360.98564737 * d + longitude) * RAD - ascension;
  const lat = latitude * RAD;
  const elevation = Math.asin(Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(hour));
  const azimuth = Math.atan2(-Math.sin(hour), Math.tan(declination) * Math.cos(lat) - Math.sin(lat) * Math.cos(hour));
  return { azimuth: turn(azimuth / RAD), elevation: elevation / RAD };
}

// The sun stands on the horizon when its centre is this low: its radius and the refraction of the air.
const HORIZON = -0.833;
const SUN_STEP = 5 * 60000;

// The side of a wall that faces an azimuth gets sun while the sun is up and less than 90° away from it.
export const sunOnWall = ({ azimuth, elevation }, facing) => elevation > HORIZON && Math.cos((azimuth - facing) * RAD) > 0;

// The sun from midnight to midnight: its path, sunrise, noon and sunset, and the hours in which each wall gets sun.
export function sunDay(midnight, latitude, longitude, walls = {}) {
  const path = Array.from({ length: DAY / SUN_STEP + 1 }, (_, n) => ({ t: midnight + n * SUN_STEP, ...sunPosition(midnight + n * SUN_STEP, latitude, longitude) }));
  const crossing = (rising) => {
    const n = path.findIndex(({ elevation }, k) => k > 0 && (rising ? path[k - 1].elevation < HORIZON && elevation >= HORIZON : path[k - 1].elevation >= HORIZON && elevation < HORIZON));
    if (n < 0) return NaN;
    const [a, b] = [path[n - 1], path[n]];
    return a.t + (SUN_STEP * (HORIZON - a.elevation)) / (b.elevation - a.elevation);
  };
  const spans = Object.fromEntries(Object.entries(walls).map(([side, facing]) => {
    const list = [];
    path.forEach((sun) => {
      if (!sunOnWall(sun, facing)) return;
      if (list.length && sun.t - list.at(-1)[1] <= SUN_STEP) list.at(-1)[1] = sun.t;
      else list.push([sun.t, sun.t]);
    });
    return [side, list.filter(([from, to]) => to > from)];
  }));
  return { path, sunrise: crossing(true), sunset: crossing(false), noon: path.reduce((a, b) => (b.elevation > a.elevation ? b : a)), spans };
}

const SIDE_WORDS = {
  north: words("north(?:ern)?|polnoc|polnocn[aey]"), east: words("east(?:ern)?|wschod|wschodni[aey]?"),
  south: words("south(?:ern)?|poludnie|poludniow[aey]"), west: words("west(?:ern)?|zachod|zachodni[aey]?"),
};
const NOT_BLIND = words("gate|garage|door|brama|bramy|garaz|garazowa|furtka|drzwi|damper|valve");
// Covers in the garden: a roof of slats, or a fabric that comes down from a pergola. Some words are Polish.
const PERGOLA_NAME = words("pergola|pergoli|pergole|louv(?:er|re)d_roof");
const SCREEN_NAME = words("awning|markiza|markizy");
const COVER_TYPES = ["blind", "pergola", "screen"];
const NOT_BLIND_CLASSES = ["garage", "gate", "door", "damper"];

// The facing of each side of the house, whose north side is turned by some degrees clockwise.
export const houseWalls = (rotation = 0) => Object.fromEntries(SIDES.map((side, n) => [side, turn(n * 90 + (Number(rotation) || 0))]));

// The blinds as { entity, name, side }, those in the garden with a type. overrides, by entity ID: a side, a compass direction in degrees,
// { side, name, type, position, tilt } (the last two are entities for covers that do not report them), or null to leave one out.
export function houseBlinds(hass, { overrides, rotation } = {}) {
  const set = overrides ?? {};
  const walls = houseWalls(rotation);
  const nearest = (facing) => SIDES.reduce((a, b) => (Math.cos((facing - walls[b]) * RAD) > Math.cos((facing - walls[a]) * RAD) ? b : a));
  const ids = new Set([...Object.keys(hass.states).filter((id) => id.startsWith("cover.")), ...Object.keys(set)]);
  const blinds = [];
  for (const id of ids) {
    const attributes = hass.states[id]?.attributes ?? {};
    const friendly = attributes.friendly_name ?? id;
    const text = `${plain(friendly)}_${id.split(".")[1]}`;
    if (id in set) {
      if (set[id] === null) continue;
    } else if (!hass.states[id] || hass.entities?.[id]?.hidden || NOT_BLIND_CLASSES.includes(attributes.device_class) || NOT_BLIND.test(text) || Array.isArray(attributes.entity_id)) {
      // A group of covers would show its blinds twice.
      continue;
    }
    const wanted = typeof set[id] === "object" ? set[id] : { side: set[id] };
    const named = SIDES.filter((side) => SIDE_WORDS[side].test(text));
    const direction = wanted.side ?? (named.length === 1 ? named[0] : undefined);
    const side = SIDES.includes(direction) ? direction : Number.isFinite(direction) ? nearest(direction) : undefined;
    const area = hass.areas?.[hass.entities?.[id]?.area_id ?? hass.devices?.[hass.entities?.[id]?.device_id]?.area_id]?.name;
    const guess = PERGOLA_NAME.test(text) ? "pergola" : attributes.device_class === "awning" || SCREEN_NAME.test(text) || OUTDOOR_AREA.test(plain(area)) ? "screen" : "blind";
    const type = COVER_TYPES.includes(wanted.type) ? wanted.type : guess;
    blinds.push({ entity: id, name: wanted.name ?? friendly, ...(side && { side }), ...(type !== "blind" && { type }), ...(wanted.position && { position: wanted.position }), ...(wanted.tilt && { tilt: wanted.tilt }) });
  }
  return blinds.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

const share = (value) => {
  const number = value === null || value === undefined || value === "" ? NaN : Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : NaN;
};

// Position and tilt in %, as in Home Assistant: 0 is closed, 100 is open. angle is that of the slats from flat.
export function blindReading(hass, { entity, position, tilt }, [closedAngle, openAngle] = [90, 0]) {
  const state = hass.states[entity];
  const known = state && !["unavailable", "unknown"].includes(state.state);
  const other = (id) => share(hass.states[id]?.state);
  const reported = position ? other(position) : known ? share(state.attributes?.current_position) : NaN;
  const open = Number.isFinite(reported) ? reported : known ? { open: 100, closed: 0 }[state.state] ?? NaN : NaN;
  const slats = tilt ? other(tilt) : known ? share(state.attributes?.current_tilt_position) : NaN;
  return {
    position: open, exact: Number.isFinite(reported), tilt: slats, angle: closedAngle + ((openAngle - closedAngle) * slats) / 100,
    moving: ["opening", "closing"].includes(state?.state) ? state.state : "",
  };
}

const WIND_UNITS = { "m/s": 1, "km/h": 1 / 3.6, mph: 0.44704, kn: 0.514444, "ft/s": 0.3048 };
// Below this (m/s) the air is calm and its direction means little.
const CALM = 0.3;

// The wind as { speed, gust, unit, from, calm, limits, entity }; from is where it blows from, in degrees. config: a weather entity, or
// { entity } or { speed, direction } (sensors), with unit and limits ({ speed: what happens above it }); null hides it.
export function windReading(hass, config) {
  if (config === null) return null;
  const { entity, speed: speedId, direction: directionId, unit, limits } = typeof config === "string" ? { entity: config } : config ?? {};
  const known = (id) => (hass.states[id] && !["unavailable", "unknown"].includes(hass.states[id].state) ? hass.states[id] : undefined);
  const number = (value) => (value === null || value === undefined || value === "" ? NaN : Number(value));
  const degrees = (value) => {
    const point = COMPASS.indexOf(String(value).trim().toUpperCase());
    return point < 0 ? turn(number(value)) : point * 22.5;
  };
  const found = entity ?? (speedId ? undefined : Object.keys(hass.states).filter((id) => id.startsWith("weather.") && !hass.entities?.[id]?.hidden && Number.isFinite(number(known(id)?.attributes?.wind_speed)))
    .sort((a, b) => Number(hass.states[b].attributes.wind_bearing != null) - Number(hass.states[a].attributes.wind_bearing != null) || a.localeCompare(b))[0]);
  const weather = known(found)?.attributes;
  const sensor = known(speedId);
  const own = (sensor ? sensor.attributes?.unit_of_measurement : weather?.wind_speed_unit) ?? "m/s";
  const shown = unit in WIND_UNITS && own in WIND_UNITS ? unit : own;
  const convert = (value) => (shown === own ? value : (value * WIND_UNITS[own]) / WIND_UNITS[shown]);
  const speed = convert(number(sensor ? sensor.state : speedId ? undefined : weather?.wind_speed));
  if (!Number.isFinite(speed)) return null;
  const from = degrees(directionId ? known(directionId)?.state : weather?.wind_bearing);
  const list = Object.entries(limits ?? {}).map(([above, text]) => ({ above: Number(above), text: String(text) })).filter(({ above }) => Number.isFinite(above));
  return {
    entity: sensor ? speedId : found, speed, gust: convert(number(speedId ? undefined : weather?.wind_gust_speed)), unit: shown, from,
    calm: speed * (WIND_UNITS[own in WIND_UNITS ? shown : "m/s"]) < CALM, limits: list.sort((a, b) => a.above - b.above).map((limit) => ({ ...limit, reached: speed > limit.above })),
  };
}

// The wind is on a wall that faces it within 67.5°: on one side, or on two when it comes over a corner.
export const windOnWall = (wind, facing) => Boolean(wind) && !wind.calm && Math.cos((wind.from - facing) * RAD) > Math.cos(67.5 * RAD);

const SUN_STYLE = `
  .wind line { stroke: var(--wind); stroke-width: 4; stroke-linecap: round; } .wind path { fill: var(--wind); } .wind .touch { stroke: transparent; stroke-width: 28; }
  text.wind-speed { font-weight: 600; fill: var(--wind); font-size: 13px; }
  .side-head .windy { color: var(--wind); font-weight: 500; }
  .wind-lines { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 270px), 1fr)); gap: 0 28px; }
  .wind-lines .check:first-of-type { border-top: 1px solid var(--line); padding-top: 7px; }
  ha-card { --wind: #007f67; } ha-card.dark { --wind: #2cc7a5; }
  .compass svg { max-width: 460px; margin: 0 auto; } .compass svg.height { max-width: none; margin-top: 12px; }
  .check b { text-align: right; }
  .daylight { fill: var(--sun); opacity: 0.15; }
  .sky { fill: var(--secondary-background-color); opacity: 0.5; }
  .ring { fill: none; stroke: var(--line); stroke-width: 1; }
  .point { font-weight: 600; font-size: 15px; } .point.north { fill: var(--bad); }
  .house-body { fill: var(--card-background-color, #fff); stroke: var(--muted); stroke-width: 1; }
  .roof { stroke: var(--line); stroke-width: 1; }
  .wall { stroke: var(--muted); stroke-width: 5; stroke-linecap: round; } .wall.lit { stroke: var(--sun); }
  .path { fill: none; stroke: var(--sun); stroke-width: 2; stroke-linejoin: round; }
  .path-dot { fill: var(--sun); }
  .ray { stroke: var(--sun); stroke-width: 2; stroke-dasharray: 4 4; }
  .sun { fill: var(--sun); stroke: var(--card-background-color, #fff); stroke-width: 2; } .sun.down { fill: var(--muted); }
  ha-card { --sun: #f2a600; }
  .side-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); margin-bottom: 10px; }
  .side-head b { color: var(--primary-text-color); font-weight: 500; }
  .side-head .lamp.lit { background: var(--sun); }
  .blinds { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 12px; }
  .blind { font-size: 12px; min-width: 0; } .blind svg { max-width: 110px; }
  .blind > span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 4px; }
  .blind b { font-weight: 500; } .blind small { display: block; color: var(--muted); }
  .pane { fill: #9cc9e8; opacity: 0.45; } .pane.lit { fill: var(--sun); opacity: 0.35; }
  .frame { fill: none; stroke: var(--muted); stroke-width: 2; } .cover { fill: var(--muted); opacity: 0.35; }
  .slat { stroke: var(--primary-text-color); stroke-width: 2; stroke-linecap: round; opacity: 0.75; }
  .profile { fill: none; stroke: var(--line); }
  .post { fill: none; stroke: var(--muted); stroke-width: 3; stroke-linecap: round; } .cover.screen { opacity: 0.6; }
  .pergola { fill: var(--muted); fill-opacity: 0.25; stroke: var(--muted); stroke-dasharray: 3 2; } .pergola.lit { fill: var(--sun); stroke: var(--sun); }
  .screen-line { stroke: var(--primary-text-color); stroke-width: 3; }
  .monitor > .compass { grid-column: 1 / -1; }
  @container (min-width: 1000px) { .monitor > .compass { grid-column: span 6; } }
`;

// The sun over the house on a compass, and the blinds of each side with the sun on it.
export class ComfortSunCard extends MeasuredCard {
  get _style() {
    return ENERGY_STYLE + SUN_STYLE;
  }

  getCardSize() {
    return 10;
  }

  _blinds() {
    return this._config.blinds ?? houseBlinds(this._hass, { rotation: this._config.house_rotation });
  }

  _render() {
    if (!this._hass || !this._config) return;
    const angles = this._config.tilt_angles;
    const range = Array.isArray(angles) && angles.length === 2 && finite(...angles) ? angles : undefined;
    const blinds = this._blinds().map((blind) => ({ ...blind, ...blindReading(this._hass, blind, range) }));
    // The sun moves a quarter of a degree a minute.
    const now = Math.floor(Date.now() / 60000) * 60000;
    const wind = windReading(this._hass, this._config.wind);
    const signature = JSON.stringify([now, blinds, wind, this._width, this._hass.themes?.darkMode, this._hass.locale, this._hass.config?.latitude, this._hass.config?.longitude]);
    if (signature === this._signature) return;
    this._signature = signature;
    this._paint(this._html(blinds, now, wind));
  }

  _html(all, now, wind = null) {
    const blinds = all.filter((cover) => !cover.type);
    const { latitude, longitude, time_zone: home } = this._hass.config ?? {};
    const shell = (chip, content) => `<ha-card class="${this._hass.themes?.darkMode ? "dark" : ""}">
        <div class="header"><span class="title">${escapeHtml(this._config.title ?? "Sun and blinds")}</span><span class="model"></span>${chip}</div>${content}</ha-card>`;
    if (!finite(latitude, longitude)) return shell("", '<div class="note">Set the location of your home in Home Assistant to see the sun.</div>');
    const fmt = numberFormat(this._hass);
    // The sun belongs to the home, so its day and its times are those of the home, wherever the browser is.
    const clock = (t) => (Number.isFinite(t) ? localTime(t, home).clock : "–");
    const walls = houseWalls(this._config.house_rotation);
    const sun = sunPosition(now, latitude, longitude);
    const day = sunDay(now - localTime(now, home).minute * 60000, latitude, longitude, walls);
    const up = sun.elevation > HORIZON;
    const lit = Object.fromEntries(SIDES.map((side) => [side, sunOnWall(sun, walls[side])]));
    const sunny = SIDES.filter((side) => lit[side]).map((side) => SIDE_NAMES[side].toLowerCase());
    const entity = this._hass.states["sun.sun"] ? ' data-entity="sun.sun"' : "";
    const length = (day.sunset - day.sunrise) / 60000;
    const check = (name, value, detail = "", state = "") => `<div class="check"><i class="lamp" style="visibility:hidden"></i><span>${name}</span><b>${value}</b><small>${detail}</small><small class="state">${state}</small></div>`;
    const inner = (this._width ?? 1000) - 34;
    const half = inner >= 620 && inner < 1000 ? inner - 26 : inner >= 1000 ? (inner - 12) / 2 - 26 : Math.max(260, inner - 26);
    const garden = all.filter((cover) => cover.type);
    const loose = blinds.filter((blind) => !blind.side);
    return shell(`<span class="chip"${entity}><i class="lamp" style="background:${up ? "var(--sun)" : "var(--muted)"}"></i>${up ? `Sun on the ${sunny.join(" and ")} ${sunny.length > 1 ? "sides" : "side"}` : "Sun is down"}</span>`, `
        <div class="panels monitor">
          <div class="panel compass"><h3>${term(wind ? "Sun, wind and house" : "Sun and house", "sun_compass")} <span>north is up</span></h3>${this._compass(sun, day, walls, lit, up, garden, clock, fmt, wind)}</div>
          <div class="panel compass"><h3>${term("Sun today", "sun_today")} <span>${clock(now)}</span></h3>
            ${check(term("Direction", "azimuth"), `${fmt(sun.azimuth)}° ${compassPoint(sun.azimuth)}`)}
            ${check(term("Height", "elevation"), `${fmt(sun.elevation, 1)}°`, up ? "above the horizon" : "below the horizon", `highest today ${fmt(day.noon.elevation, 1)}°`)}
            ${check("Sunrise", clock(day.sunrise))}${check("Highest", clock(day.noon.t))}${check("Sunset", clock(day.sunset))}
            ${Number.isFinite(length) && length > 0 ? check("Day length", `${Math.floor(length / 60)} h ${Math.round(length % 60)} min`) : ""}
            ${this._height(sun, day, now, up, half, clock, fmt)}
          </div>
          ${wind ? this._wind(wind, walls, fmt) : ""}
          ${SIDES.map((side) => this._side(side, walls[side], lit[side], sun, day.spans[side], blinds.filter((blind) => blind.side === side), clock, fmt, windOnWall(wind, walls[side]) ? wind : null)).join("")}
          ${garden.length ? `<div class="panel full"><h3>${term("Garden", "garden")} <span>pergolas and screens</span></h3><div class="blinds">${garden.map((cover) => this._gardenCover(cover, lit[cover.side], up, fmt)).join("")}</div></div>` : ""}
          ${loose.length ? `<div class="panel full"><h3>${term("Blinds without a side", "blind_side")}</h3><div class="blinds">${loose.map((blind) => this._blind(blind, false, fmt)).join("")}</div></div>` : ""}
        </div>`);
  }

  // Speed, direction and the limits at which the home reacts.
  _wind({ entity, speed, gust, unit, from, calm, limits }, walls, fmt) {
    const sides = SIDES.filter((side) => windOnWall({ from, calm }, walls[side])).map((side) => SIDE_NAMES[side].toLowerCase());
    const line = (name, value, detail = "", lamp = "") => `<div class="check"><i class="lamp ${lamp}"${lamp ? "" : ' style="visibility:hidden"'}></i><span>${name}</span><b>${value}</b><small>${detail}</small></div>`;
    return `<div class="panel full" data-entity="${escapeHtml(entity)}"><h3>${term("Wind", "wind")} <span>${sides.length ? `on the ${sides.join(" and ")} ${sides.length > 1 ? "sides" : "side"}` : ""}</span></h3><div class="wind-lines">
        ${line("Speed", `${fmt(speed, 1)} ${escapeHtml(unit)}`, Number.isFinite(gust) ? `gusts ${fmt(gust, 1)} ${escapeHtml(unit)}` : "")}
        ${line("Blows from", calm ? "Calm" : Number.isFinite(from) ? `${fmt(from)}° ${compassPoint(from)}` : "–")}
        ${limits.map(({ above, text, reached }) => line(escapeHtml(text), reached ? "Reached" : "Below", `above ${fmt(above, above % 1 ? 1 : 0)} ${escapeHtml(unit)}`, reached ? "warn" : "ok")).join("")}</div></div>`;
  }

  // A pergola from the side with its slats, or a screen from the front; the side of the house decides on sun or shade.
  _gardenCover({ entity, name, side, type, position, exact, moving }, lit, up, fmt) {
    const known = Number.isFinite(position);
    const share = known ? position / 100 : 0;
    const turned = share * 90 * RAD;
    const slats = Array.from({ length: 7 }, (_, n) => {
      const [x, dx, dy] = [14 + n * 12.7, 6 * Math.cos(turned), 6 * Math.sin(turned)];
      return `<path class="slat" d="M${(x - dx).toFixed(1)},${(12 + dy).toFixed(1)} L${(x + dx).toFixed(1)},${(12 - dy).toFixed(1)}"/>`;
    }).join("");
    const drawing = type === "pergola"
      ? `<rect class="pane${lit ? " lit" : ""}" x="6" y="21" width="92" height="56"/><path class="post" d="M6,21 H98 M8,21 V77 M96,21 V77"/>${known ? slats : ""}`
      : `<rect class="pane${lit ? " lit" : ""}" x="6" y="8" width="92" height="69"/>${known && share < 1 ? `<rect class="cover screen" x="8" y="8" width="88" height="${(69 * (1 - share)).toFixed(1)}"/>` : ""}<path class="post" d="M6,6 H98 M8,6 V77 M96,6 V77"/>`;
    const state = !known ? "–" : exact ? `${fmt(position)} % open` : position ? "Open" : "Closed";
    const place = side ? `${SIDE_NAMES[side]}, ${up ? (lit ? "in the sun" : "in the shade") : "sun is down"}` : "Side not set";
    return `<div class="blind" data-entity="${escapeHtml(entity)}" data-tip="${escapeHtml([name, state, place, moving && `Now ${moving}`].filter(Boolean).join("\n"))}">
        <svg viewBox="0 0 104 78" aria-hidden="true">${drawing}</svg>
        <span>${escapeHtml(name)}</span><b>${state}</b><small>${place}</small>${moving ? `<small>${moving}</small>` : ""}</div>`;
  }

  // The height of the sun over the day.
  _height(sun, day, now, up, width, clock, fmt) {
    const [left, right, top, bottom] = [34, width, 10, 130];
    const high = Math.max(10, day.noon.elevation * 1.15);
    const x = (t) => left + ((right - left) * (t - day.path[0].t)) / DAY;
    const y = (height) => bottom - ((bottom - top) * Math.max(0, Math.min(high, height))) / high;
    const curve = day.path.map((step) => `${x(step.t).toFixed(1)},${y(step.elevation).toFixed(1)}`).join(" L");
    const hits = day.path.filter((_, n) => n % 6 === 0 && n < day.path.length - 1).map((step) =>
      `<rect class="hit" x="${x(step.t).toFixed(1)}" y="${top}" width="${((right - left) / 48).toFixed(1)}" height="${bottom - top}" data-tip="${clock(step.t)}\n${fmt(step.elevation, 1)}°, ${fmt(step.azimuth)}° ${compassPoint(step.azimuth)}"/>`);
    return `<svg class="height" viewBox="0 0 ${width.toFixed(0)} 150" role="img" aria-label="Height of the sun today in degrees">
        ${yAxis(0, high, y, left, right, fmt)}<path class="daylight" d="M${left},${bottom} L${curve} Z"/><path class="path" d="M${curve}"/>
        ${[0, 6, 12, 18].map((hour) => `<text class="small" x="${x(day.path[0].t + hour * HOUR).toFixed(1)}" y="${bottom + 16}" text-anchor="middle">${hour}:00</text>`).join("")}
        <path class="now" d="M${x(now).toFixed(1)},${top} V${bottom}"/>${up ? `<circle class="sun" cx="${x(now).toFixed(1)}" cy="${y(sun.elevation).toFixed(1)}" r="6"/>` : ""}${hits.join("")}</svg>`;
  }

  // Sky seen from above: the horizon is the outer ring, straight up is the middle.
  _compass(sun, day, walls, lit, up, garden, clock, fmt, wind) {
    const [c, radius] = [200, 150];
    const at = (azimuth, r) => [c + r * Math.sin(azimuth * RAD), c - r * Math.cos(azimuth * RAD)];
    const text = (values) => values.map((value) => value.toFixed(1)).join(",");
    const sky = ({ azimuth, elevation }) => at(azimuth, (radius * (90 - Math.max(0, elevation))) / 90);
    const ticks = Array.from({ length: 36 }, (_, n) => `<path class="tick" d="M${text(at(n * 10, radius))} L${text(at(n * 10, radius + (n % 3 ? 4 : 8)))}"/>`).join("");
    const points = COMPASS.filter((_, n) => n % 2 === 0).map((name, n) => {
      const [x, y] = at(n * 45, radius + 25);
      return `<text class="${n % 2 ? "small" : `point${n ? "" : " north"}`}" x="${x.toFixed(1)}" y="${(y + 5).toFixed(1)}" text-anchor="middle">${name}</text>`;
    }).join("");
    const shown = day.path.filter(({ elevation }) => elevation > HORIZON);
    // A day that ends after midnight, in the far north, is drawn in parts.
    const runs = shown.reduce((list, step) => {
      if (!list.length || step.t - list.at(-1).at(-1).t > SUN_STEP) list.push([]);
      list.at(-1).push(step);
      return list;
    }, []);
    const hours = shown.filter(({ t }) => (t - day.path[0].t) % (2 * HOUR) === 0).map((step) => {
      const [x, y] = sky(step);
      return `<circle class="path-dot" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" data-tip="${clock(step.t)}\n${fmt(step.azimuth)}° ${compassPoint(step.azimuth)}, ${fmt(step.elevation)}° high"/>`;
    }).join("");
    const half = 30;
    const corners = { north: [-half, -half, half, -half], east: [half, -half, half, half], south: [half, half, -half, half], west: [-half, half, -half, -half] };
    // Pergolas stand against their side of the house, screens as a line at the outer edge.
    const outside = SIDES.map((side, n) => {
      const here = garden.filter((cover) => cover.side === side);
      const pergolas = here.filter((cover) => cover.type === "pergola");
      const width = (2 * half) / Math.max(1, pergolas.length);
      const tip = (cover) => escapeHtml(`${cover.name}\n${SIDE_NAMES[side]} side`);
      const roofs = pergolas.map((cover, k) => `<rect class="pergola${lit[side] ? " lit" : ""}" x="${(-half + k * width + 2).toFixed(1)}" y="${-half - 19}" width="${(width - 4).toFixed(1)}" height="15" data-tip="${tip(cover)}"/>`);
      const screens = here.filter((cover) => cover.type === "screen").map((cover) => `<path class="screen-line" d="M${-half},${-half - 23} H${half}" data-tip="${tip(cover)}"/>`);
      return here.length ? `<g transform="rotate(${n * 90})">${roofs.join("")}${screens.join("")}</g>` : "";
    }).join("");
    const house = `<g transform="translate(${c} ${c}) rotate(${walls.north.toFixed(1)})"><rect class="house-body" x="${-half}" y="${-half}" width="${2 * half}" height="${2 * half}"/>
        <path class="roof" d="M${-half},${-half} L${half},${half} M${half},${-half} L${-half},${half}"/>
        ${SIDES.map((side) => `<path class="wall${lit[side] ? " lit" : ""}" d="M${corners[side].slice(0, 2)} L${corners[side].slice(2)}" data-tip="${SIDE_NAMES[side]} side, faces ${fmt(walls[side])}°\n${lit[side] ? "In the sun" : "In the shade"}"/>`).join("")}${outside}</g>`;
    const [x, y] = up ? sky(sun) : at(sun.azimuth, radius);
    const distance = Math.hypot(x - c, y - c);
    const reach = garden.some((cover) => cover.side) ? 58 : 50;
    const ray = up && distance > reach + 20 ? `<path class="ray" d="M${text([x, y])} L${text([c + ((x - c) * reach) / distance, c + ((y - c) * reach) / distance])}"/>` : "";
    // An arrow from the horizon towards the house, where the wind comes from.
    const blows = wind && !wind.calm && Number.isFinite(wind.from);
    const said = wind ? `${fmt(wind.speed, 1)} ${wind.unit}` : "";
    const [wx, wy] = blows ? at(wind.from + 15, 116) : [0, 0];
    const arrow = blows
      ? `<g class="wind" data-entity="${escapeHtml(wind.entity)}" data-tip="${escapeHtml(`Wind ${said}\nfrom ${fmt(wind.from)}° ${compassPoint(wind.from)}`)}"><g transform="rotate(${wind.from.toFixed(1)} ${c} ${c})"><line x1="${c}" y1="${c - 146}" x2="${c}" y2="${c - 96}"/><path d="M${c},${c - 78} l-10,-20 h20 Z"/><line class="touch" x1="${c}" y1="${c - 146}" x2="${c}" y2="${c - 80}"/></g>
        <text class="wind-speed halo" x="${wx.toFixed(1)}" y="${(wy + 4).toFixed(1)}" text-anchor="middle">${escapeHtml(said)}</text></g>`
      : "";
    const spoken = blows ? `, wind ${said} from ${compassPoint(wind.from)}` : "";
    return `<svg viewBox="0 0 400 400" role="img" aria-label="Sun at ${fmt(sun.azimuth)} degrees, ${fmt(sun.elevation)} degrees high, over the house on a compass${escapeHtml(spoken)}">
        <circle class="sky" cx="${c}" cy="${c}" r="${radius}"/>${[0, 30, 60].map((height) => `<circle class="ring" cx="${c}" cy="${c}" r="${(radius * (90 - height)) / 90}"/>`).join("")}
        ${[30, 60].map((height) => `<text class="small" x="${c + 3}" y="${(c - (radius * (90 - height)) / 90 - 3).toFixed(1)}">${height}°</text>`).join("")}
        ${ticks}${points}${runs.filter((run) => run.length > 1).map((run) => `<path class="path" d="M${run.map((step) => text(sky(step))).join(" L")}"/>`).join("")}${ray}${house}${hours}${arrow}
        <circle class="sun${up ? "" : " down"}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="11" data-tip="Sun ${fmt(sun.azimuth)}° ${compassPoint(sun.azimuth)}\n${fmt(Math.abs(sun.elevation), 1)}° ${up ? "above" : "below"} the horizon"/>
      </svg>`;
  }

  _side(side, facing, lit, sun, spans, blinds, clock, fmt, wind) {
    const hours = spans.length ? `sun today ${spans.map(([from, to]) => `${clock(from)}–${clock(to)}`).join(", ")}` : "no sun today";
    const off = Math.abs(((sun.azimuth - facing + 540) % 360) - 180);
    return `<div class="panel half"><h3>${SIDE_NAMES[side]} <span>faces ${fmt(facing)}° ${compassPoint(facing)}</span></h3>
        <div class="side-head"><i class="lamp${lit ? " lit" : ""}"></i><b>${lit ? "In the sun" : sun.elevation > HORIZON ? "In the shade" : "Sun is down"}</b><span>${lit ? `${fmt(off)}° from straight on, ` : ""}${term(hours, "sun_hours")}</span>${wind ? `<span class="windy">Wind ${fmt(wind.speed, 1)} ${escapeHtml(wind.unit)}</span>` : ""}</div>
        ${blinds.length ? `<div class="blinds">${blinds.map((blind) => this._blind(blind, lit, fmt)).join("")}</div>` : '<div class="note">No blinds on this side.</div>'}</div>`;
  }

  // The window from inside with the blind over it, and beside it the slats seen from the side.
  _blind({ entity, name, position, exact, tilt, angle, moving }, lit, fmt) {
    const [width, height] = [70, 76];
    const covered = Number.isFinite(position) ? ((100 - position) / 100) * height : 0;
    const hasTilt = Number.isFinite(tilt);
    // Slats look as high from the front as they are tilted.
    const slats = [];
    for (let y = 7; y <= covered - 1; y += 7) {
      const tall = hasTilt ? Math.max(1.2, 6 * Math.abs(Math.sin(angle * RAD))) : 5;
      slats.push(`<rect class="cover" style="opacity:0.7" x="3" y="${(y - tall / 2 - 1).toFixed(1)}" width="${width - 4}" height="${tall.toFixed(1)}"/>`);
    }
    const [dx, dy] = [7 * Math.cos(angle * RAD), 7 * Math.sin(angle * RAD)];
    const profile = hasTilt
      ? `<rect class="profile" x="80" y="1" width="22" height="${height}" rx="2"/>${[14, 31, 48, 65].map((y) => `<path class="slat" d="M${(91 - dx).toFixed(1)},${(y + dy).toFixed(1)} L${(91 + dx).toFixed(1)},${(y - dy).toFixed(1)}"/>`).join("")}`
      : "";
    const state = !Number.isFinite(position) ? "–" : exact ? `${fmt(position)} % open` : position ? "Open" : "Closed";
    const tip = [name, state, hasTilt && `Slats ${fmt(angle)}° from flat, tilt ${fmt(tilt)} %`, moving && `Now ${moving}`].filter(Boolean).join("\n");
    return `<div class="blind" data-entity="${escapeHtml(entity)}" data-tip="${escapeHtml(tip)}">
        <svg viewBox="0 0 104 ${height + 2}" aria-hidden="true"><rect class="pane${lit ? " lit" : ""}" x="1" y="1" width="${width}" height="${height}"/>
          ${covered > 0 ? `<rect class="cover" x="1" y="1" width="${width}" height="${covered.toFixed(1)}"/>` : ""}${slats.join("")}
          <rect class="frame" x="1" y="1" width="${width}" height="${height}" rx="2"/>${profile}</svg>
        <span>${escapeHtml(name)}</span><b>${state}</b>${hasTilt ? `<small>slats ${fmt(angle)}°</small>` : ""}${moving ? `<small>${moving}</small>` : ""}</div>`;
  }
}

const BUFFER_TARGET_LABEL = "sensor.comfort_buffer_target_label";

// The Hydraulic Card writes the state of `buffer_mode` below the buffer tank, where the hot water tank has its target.
// This adds a made-up entity holding the target, worded like the hot water one, to what that card sees of Home Assistant.
export function bufferTargetHass(hass, entity, word = "Target", previous = undefined) {
  const source = hass.states[entity];
  const value = Number.parseFloat(source?.state);
  const unit = source?.attributes?.unit_of_measurement ?? "°C";
  const digits = { maximumFractionDigits: 0 };
  // A blank, because the card shows a dash for an empty state.
  const state = Number.isFinite(value) ? `${word} ${value.toLocaleString(hass.locale?.language, digits)} ${unit}` : " ";
  const label =
    previous?.state === state ? previous : { entity_id: BUFFER_TARGET_LABEL, state, attributes: {} };
  return { hass: { ...hass, states: { ...hass.states, [BUFFER_TARGET_LABEL]: label } }, label };
}

// The Hydraulic Card writes each tank's target below the tank, inside the tap area of the tank's top temperature, so a click on
// the target opened the temperature. Each target line gets its own entity: the card opens the innermost one under the pointer.
// The hot water line also holds the hot water mode when there is one; then it stays with the tank.
export function targetLabelEntities(entities, bufferTarget) {
  return defined({ "t-dhw-mode": !entities.dhw_mode && entities.dhw_target, "t-buf-mode": bufferTarget });
}

// The Hydraulic Card keeps a line free between the pump of circuit 1 and its name for a flow temperature or volume.
// Without them the name looks lost: move it up to the pump and centre it there, in the size of the other labels.
const PUMP_NAME_STYLE = `text.pump-name[x="688"][y="416"] {
  text-anchor: middle; transform: translate(32px, -20px); font-size: calc(14px * var(--k2, 1)); }`;

export class ComfortHeatPumpCard extends ElementBase {
  setConfig(config) {
    if (!config?.entities?.buffer_target) throw new Error("entities.buffer_target is required");
    const { buffer_target, ...entities } = config.entities;
    this._target = buffer_target;
    this._labels = targetLabelEntities(entities, buffer_target);
    this._cardConfig = {
      ...config,
      type: `custom:${HYDRAULIC_CARD}`,
      entities: { ...entities, buffer_mode: BUFFER_TARGET_LABEL },
    };
    if (this._card) this._card.setConfig(this._cardConfig);
    else customElements.whenDefined(HYDRAULIC_CARD).then(() => this._create());
    this._update();
  }

  set hass(hass) {
    this._hass = hass;
    this._update();
  }

  getCardSize() {
    return this._card?.getCardSize?.() ?? 9;
  }

  getGridOptions() {
    return this._card?.getGridOptions?.() ?? { columns: "full", min_columns: 6, rows: "auto" };
  }

  _create() {
    if (this._card) return;
    this._card = document.createElement(HYDRAULIC_CARD);
    this._card.setConfig(this._cardConfig);
    this.style.display = "block";
    this.replaceChildren(this._card);
    // Before the card's own handlers see a press, in case it has drawn the tanks again since the last update.
    for (const type of ["pointerdown", "click", "keydown"]) this.addEventListener(type, () => this._linkTargets(), true);
    this._update();
  }

  _update() {
    if (!this._card || !this._hass) return;
    // The card's own translation of "Target", known once it has seen Home Assistant.
    const word = () => this._card._i?.target;
    const used = word();
    this._show(used);
    if (word() !== used) this._show(word());
  }

  _show(word) {
    const { hass, label } = bufferTargetHass(this._hass, this._target, word, this._label);
    this._label = label;
    this._card.hass = hass;
    this._linkTargets();
    this._movePumpName();
  }

  _linkTargets() {
    const root = this._card?.shadowRoot;
    if (!root) return;
    for (const [id, entity] of Object.entries(this._labels ?? {})) {
      const text = root.getElementById(id);
      if (text && text.dataset.entity !== entity) text.dataset.entity = entity;
    }
  }

  _movePumpName() {
    const root = this._card.shadowRoot;
    if (!root) return;
    if (!this._pumpStyle) this._pumpStyle = document.createElement("style");
    const { hc_flow, hc_volume } = this._cardConfig.entities;
    this._pumpStyle.textContent = hc_flow || hc_volume ? "" : PUMP_NAME_STYLE;
    if (this._pumpStyle.parentNode !== root) root.append(this._pumpStyle);
  }
}

if (typeof customElements !== "undefined") {
  if (!customElements.get(HEAT_PUMP_CARD)) customElements.define(HEAT_PUMP_CARD, ComfortHeatPumpCard);
  if (!customElements.get(HEATING_CURVE_CARD)) {
    customElements.define(HEATING_CURVE_CARD, ComfortHeatingCurveCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: HEATING_CURVE_CARD,
      name: "Heating curve (Rotenso Aquami)",
      description: "Heating curve of a Rotenso Aquami heat pump with the water temperature in use now.",
    });
  }
  if (!customElements.get(PARTICLE_CARD)) {
    customElements.define(PARTICLE_CARD, ComfortParticleCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: PARTICLE_CARD,
      name: "Air purifier (Particle+)",
      description: "Particulate matter before and after a Thessla Green Particle+ with its filters and fan.",
    });
  }
  if (!customElements.get(VENTILATION_CARD)) {
    customElements.define(VENTILATION_CARD, ComfortVentilationCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: VENTILATION_CARD,
      name: "Mechanical Heat Recovery Ventilation",
      description: "Air flows of a Thessla Green AirPack4 with the HomEvap humidifier in the supply duct.",
    });
  }
  if (!customElements.get(AIR_CARD)) {
    customElements.define(AIR_CARD, ComfortAirQualityCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: AIR_CARD,
      name: "Air quality (whole home)",
      description: "Temperature, humidity, CO₂, VOC and dust of all rooms now, with a comfort diagram and checks.",
    });
  }
  if (!customElements.get(AIR_ANALYSIS_CARD)) {
    customElements.define(AIR_ANALYSIS_CARD, ComfortAirAnalysisCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: AIR_ANALYSIS_CARD,
      name: "Air analysis (whole home)",
      description: "Trends, histogram, heat maps and ranges of the air in all rooms from the recorded history.",
    });
  }
  if (!customElements.get(SUN_CARD)) {
    customElements.define(SUN_CARD, ComfortSunCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: SUN_CARD,
      name: "Sun and blinds",
      description: "The sun over the house on a compass, and the position and slat angle of the blinds on each side.",
    });
  }
  if (!customElements.get("ll-strategy-dashboard-comfort")) {
    customElements.define(
      "ll-strategy-dashboard-comfort",
      class extends HTMLElement {
        static async generate(config, hass) {
          return generateDashboard(config, hass);
        }
      },
    );
  }
  console.info(`%c DASHBOARD-COMFORT %c ${VERSION} `, "background:#03a9f4;color:#fff", "");
}
