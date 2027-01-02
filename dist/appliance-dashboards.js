// Dashboard strategy "custom:appliances": a heat pump page (Rotenso Aquami, drawn by the Heat Pump Hydraulic
// Card, with the heating curve drawn by appliances-heating-curve-card) and a ventilation page (Thessla Green AirPack4 and HomEvap, drawn by appliances-ventilation-card, and an
// optional Particle+, drawn by appliances-particle-card), an air quality page from all air sensors of the home
// (appliances-air-quality-card, appliances-sun-card, appliances-air-analysis-card), and with a Hager energy meter an electrical energy page
// (appliances-power-monitor-card, appliances-load-analysis-card), built from the entities of their integrations.

export const VERSION = "0.8.0";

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
export const HEAT_PUMP_CARD = "appliances-heat-pump-card";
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

export function energyView(hass, { energyCard = {}, priceCard = {} } = {}) {
  const h = findAppliance(hass, APPLIANCES.hager);
  if (!h) return null;
  const { entities = {}, title, ...options } = energyCard ?? {};
  const monitor = powerCardEntities(h);
  // An entity set to null is left out; the load analysis uses the overrides of its own keys.
  const override = (generated) => defined(Object.fromEntries(Object.keys(generated).map((key) => [key, key in entities ? entities[key] : generated[key]])));
  // Prices come from another integration or from the entities set for the card.
  const { entities: priceOverrides = {}, ...priceOptions } = priceCard ?? {};
  const prices = { ...priceEntities(hass), ...priceOverrides };
  const wide = (card) => ({ type: "grid", column_span: 3, cards: [{ ...card, grid_options: FULL }] });
  const phases = (key) => ["l1", "l2", "l3"].map((phase) => [h[`sensor.${key}_${phase}`], phase.toUpperCase()]);
  const register = (key, name) => tile(h[`sensor.${key}`], { name });
  // Tariff registers the meter never used stay at zero.
  const tariffs = (direction, name) =>
    [1, 2, 3, 4, 5, 6, 7, 8]
      .filter((n) => Number.parseFloat(hass.states[h[`sensor.energy_${direction}_t${n}`]]?.state) > 0)
      .map((n) => register(`energy_${direction}_t${n}`, `${name} T${n}`));
  const page = view(
    "Electrical Energy",
    "energy",
    "mdi:transmission-tower",
    badges([h["sensor.power"], h["sensor.energy_import"]]),
    [
      wide({ type: `custom:${POWER_CARD}`, ...(title && { title }), ...options, entities: override(monitor) }),
      prices.buy && wide({
        type: `custom:${PRICE_CARD}`, ...priceOptions,
        entities: defined({ power: h["sensor.power"], energy_import: h["sensor.energy_import"], ...prices }),
      }),
      wide({ type: `custom:${LOAD_CARD}`, ...options, entities: override(loadCardEntities(h)) }),
      section("Trends, 24 h", "mdi:chart-line", [
        history("Power per phase", phases("power")),
        history("Current", [...phases("current"), [h["sensor.current_n"], "N"]]),
        history("Reactive power per phase", phases("reactive_power")),
        history("Apparent power per phase", phases("apparent_power")),
      ]),
      section("Supply, 24 h", "mdi:sine-wave", [
        history("Voltage", phases("voltage")),
        history("Frequency", [[h["sensor.frequency"], "Frequency"]]),
        history("Power factor", [[h["sensor.power_factor"], "Total"], ...phases("power_factor")]),
        history("Voltage between phases", [[h["sensor.voltage_l1_l2"], "L1-L2"], [h["sensor.voltage_l2_l3"], "L2-L3"], [h["sensor.voltage_l3_l1"], "L3-L1"]]),
      ]),
      section("Meter registers", "mdi:counter", [
        register("energy_import", "Import"),
        register("energy_export", "Export"),
        register("reactive_energy_import", "Reactive import"),
        register("reactive_energy_export", "Reactive export"),
        ...["l1", "l2", "l3"].map((phase) => register(`energy_import_${phase}`, `Import ${phase.toUpperCase()}`)),
        ...["l1", "l2", "l3"]
          .filter((phase) => Number.parseFloat(hass.states[h[`sensor.energy_export_${phase}`]]?.state) > 0)
          .map((phase) => register(`energy_export_${phase}`, `Export ${phase.toUpperCase()}`)),
        register("active_tariff", "Active tariff"),
        ...tariffs("import", "Import"),
        ...tariffs("export", "Export"),
        h["sensor.energy_import"] && {
          type: "statistics-graph",
          title: "Daily energy (30 days)",
          chart_type: "bar",
          period: "day",
          days_to_show: 30,
          stat_types: ["change"],
          entities: named([
            [h["sensor.energy_import"], "Import"],
            [Number.parseFloat(hass.states[h["sensor.energy_export"]]?.state) > 0 && h["sensor.energy_export"], "Export"],
          ]),
          grid_options: FULL,
        },
      ]),
    ],
  );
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
    title: config.title ?? "Appliances",
    views: [
      heatPumpView(hass, { hydraulicCard, heatPumpCard: config.heat_pump_card, heatingCurveCard: config.heating_curve_card, grenton, grid, floorHeating, thermostats }),
      ventilationView(hass, { ventilationCard: config.ventilation_card, grenton }),
      purifierView(hass, { particleCard: config.particle_card }),
      airView(hass, { airCard: config.air_card, sunCard: config.sun_card, grenton }),
      energyView(hass, { energyCard: config.energy_card, priceCard: config.price_card }),
      ...floorPlanViews(config.floor_plan),
    ].filter(Boolean),
  };
}

// --- Ventilation drawing -------------------------------------------------------------------------------

export const VENTILATION_CARD = "appliances-ventilation-card";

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

export const PARTICLE_CARD = "appliances-particle-card";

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

export const HEATING_CURVE_CARD = "appliances-heating-curve-card";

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

export class AppliancesVentilationCard extends DrawingCard {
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

export class AppliancesParticleCard extends DrawingCard {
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
export class AppliancesHeatingCurveCard extends DrawingCard {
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

// --- Electrical energy drawings ------------------------------------------------------------------------

export const POWER_CARD = "appliances-power-monitor-card";
export const LOAD_CARD = "appliances-load-analysis-card";

const PHASES = ["l1", "l2", "l3"];
const PHASE_KEYS = ["voltage", "current", "power", "apparent_power", "reactive_power", "power_factor"];

export function powerCardEntities(h) {
  return defined({
    ...Object.fromEntries(PHASE_KEYS.flatMap((key) => PHASES.map((phase) => [`${key}_${phase}`, h?.[`sensor.${key}_${phase}`]]))),
    ...Object.fromEntries(
      ["voltage_l1_l2", "voltage_l2_l3", "voltage_l3_l1", "current_n", "power", "apparent_power", "reactive_power",
        "power_factor", "frequency", "active_tariff"].map((key) => [key, h?.[`sensor.${key}`]]),
    ),
  });
}

// Registers of which the load analysis draws the daily use; all of them are disabled by default.
const TARIFFS = ["t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8"];
const DAILY_KEYS = [
  ...["import", "export"].flatMap((direction) => [...PHASES, ...TARIFFS].map((part) => `energy_${direction}_${part}`)),
  "reactive_energy_import", "reactive_energy_export",
];

export const loadCardEntities = (h) =>
  defined({
    power: h?.["sensor.power"],
    energy_import: h?.["sensor.energy_import"],
    energy_export: h?.["sensor.energy_export"],
    reactive_power: h?.["sensor.reactive_power"],
    power_factor: h?.["sensor.power_factor"],
    ...Object.fromEntries(DAILY_KEYS.map((key) => [key, h?.[`sensor.${key}`]])),
  });

// The numbers of the energy cards' options: main_fuse (A), contracted_power (kW) and nominal_voltage (V).
const supplyOptions = (config) => {
  const number = (key) => (Number(config[key]) > 0 ? Number(config[key]) : undefined);
  return { main_fuse: number("main_fuse"), contracted_power: number("contracted_power"), nominal_voltage: number("nominal_voltage") };
};

const finite = (...values) => values.every(Number.isFinite);

// From the unit of a state to kW, kVA or kvar.
const kiloFactor = (state) => {
  const unit = state?.attributes?.unit_of_measurement ?? "";
  return unit.startsWith("M") ? 1000 : unit.startsWith("k") ? 1 : 0.001;
};

// Readings of the meter in V, A, kW, kVA and kvar. What the meter measures but Home Assistant does not have (the
// apparent and reactive power sensors are disabled by default) is calculated and listed in `calculated`. A reactive
// power calculated that way has no sign: whether the current lags or leads the voltage is then unknown.
export function meterReadings(entities, states) {
  const num = (key) => (key in entities ? Number.parseFloat(states[key]?.state) : NaN);
  const kilo = (key) => num(key) * kiloFactor(states[key]);
  const calculated = new Set();
  const complete = (suffix, p, fallbackApparent) => {
    let s = kilo(`apparent_power${suffix}`);
    if (!finite(s)) {
      s = fallbackApparent;
      if (finite(s)) calculated.add(`apparent_power${suffix}`);
    }
    let q = kilo(`reactive_power${suffix}`);
    const signed = finite(q);
    if (!signed && finite(s, p)) {
      q = Math.sqrt(Math.max(0, s * s - p * p));
      calculated.add(`reactive_power${suffix}`);
    }
    let pf = Math.abs(num(`power_factor${suffix}`));
    if (!finite(pf) && finite(s, p) && s > 0) {
      pf = Math.min(1, Math.abs(p) / s);
      calculated.add(`power_factor${suffix}`);
    }
    return { p, s, q, pf, signed };
  };
  const phases = PHASES.filter((phase) => `voltage_${phase}` in entities || `power_${phase}` in entities).map((phase) => {
    const u = num(`voltage_${phase}`);
    const i = num(`current_${phase}`);
    return { phase, u, i, ...complete(`_${phase}`, kilo(`power_${phase}`), (u * i) / 1000) };
  });
  const sum = phases.reduce((total, phase) => total + phase.s, 0);
  const p = kilo("power");
  const factor = Math.abs(num("power_factor"));
  const total = complete("", p, factor > 0 ? Math.abs(p) / factor : sum);

  // Phase-to-phase voltages; calculated ones take the phases as exactly 120 degrees apart.
  const pairs = ["l1_l2", "l2_l3", "l3_l1"].map((pair, n) => {
    const measured = num(`voltage_${pair}`);
    if (finite(measured)) return measured;
    const [a, b] = [phases[n]?.u, phases[(n + 1) % 3]?.u];
    if (finite(a, b)) calculated.add("line_voltage");
    return Math.sqrt(a * a + b * b + a * b);
  });
  return {
    phases, total, calculated,
    neutral: num("current_n"),
    frequency: num("frequency"),
    lineVoltages: phases.length === 3 ? pairs : [],
  };
}

// Negative over positive sequence voltage in percent, from the three phase-to-phase voltages (IEC 61000-4-30).
export function voltageUnbalance(lineVoltages) {
  if (lineVoltages.length !== 3 || !finite(...lineVoltages) || lineVoltages.some((u) => u <= 0)) return NaN;
  const squares = lineVoltages.map((u) => u * u);
  const beta = squares.reduce((total, x) => total + x * x, 0) / squares.reduce((total, x) => total + x, 0) ** 2;
  const root = Math.sqrt(Math.max(0, 3 - 6 * beta));
  return 100 * Math.sqrt(Math.max(0, (1 - root) / (1 + root)));
}

// The real angles between the phase voltages (L1-L2, L2-L3, L3-L1) in degrees, by the law of cosines from each pair of
// phase voltages and the measured voltage between them. The three must make a full turn; what the rounding of the
// readings leaves over is shared out. Null when they do not fit, as on a single-phase supply.
export function phaseShifts(phases, lineVoltages) {
  if (phases.length !== 3 || lineVoltages.length !== 3) return null;
  const shifts = lineVoltages.map((line, n) => {
    const [a, b] = [phases[n].u, phases[(n + 1) % 3].u];
    return (Math.acos((a * a + b * b - line * line) / (2 * a * b)) * 180) / Math.PI;
  });
  const rest = 360 - shifts.reduce((total, shift) => total + shift, 0);
  return Math.abs(rest) <= 3 ? shifts.map((shift) => shift + rest / 3) : null;
}

// Loads turn amber at 80 % of their limit and red above it; the load meters reach to 120 %.
const LOAD_WARN = 0.8;
const LOAD_SCALE = 1.2;

const grade = (ratio, warnAt) => (!Number.isFinite(ratio) ? "unknown" : ratio > 1 ? "alarm" : ratio >= warnAt ? "warn" : "ok");

// The load meters that the set limits allow: the total against the contracted power, and each phase against the main
// fuse or, without one, against a third of the contracted power. Exported power is no load.
export function loadMeters({ phases, total }, { main_fuse: fuse, contracted_power: contracted } = {}) {
  const meter = (key, name, value, limit, unit, digits) => {
    const load = Math.max(0, value);
    return { key, name, value: load, limit, unit, digits, ratio: load / limit, state: grade(load / limit, LOAD_WARN) };
  };
  const phaseLimit = fuse ?? contracted / phases.length;
  return [
    ...(phases.length > 1 || fuse ? phases : []).map(({ phase, i, p }) =>
      finite(phaseLimit) &&
        (fuse ? meter(`current_${phase}`, phase.toUpperCase(), i, fuse, "A", 1) : meter(`power_${phase}`, phase.toUpperCase(), p, phaseLimit, "kW", 2))),
    contracted && meter("power", "Total", total.p, contracted, "kW", 2),
  ].filter(Boolean);
}

// How evenly three phase currents load the supply: the share of each and the unbalance, which is the largest
// deviation from their mean in percent of the mean.
export function phaseBalance(currents) {
  const mean = currents.reduce((total, i) => total + i, 0) / currents.length;
  if (currents.length !== 3 || !(mean > 0)) return null;
  const deviations = currents.map((i) => i - mean);
  const worst = deviations.reduce((best, value, n) => (Math.abs(value) > Math.abs(deviations[best]) + 1e-9 ? n : best), 0);
  return {
    mean, worst, deviation: deviations[worst],
    shares: currents.map((i) => (100 * i) / (3 * mean)),
    unbalance: (100 * Math.abs(deviations[worst])) / mean,
  };
}

// Below this active power tan phi says more about standby electronics than about the installation.
const TAN_PHI_MIN_KW = 0.5;
const TAN_PHI_LIMIT = 0.4;

// The present readings against the limits of EN 50160 (voltage, frequency, unbalance), the usual tan phi value of
// 0.4 and, when set, the main fuse and the contracted power. "warn" starts at 90 % of a limit, for loads at 80 %.
export function supplyChecks(readings, { nominal_voltage: nominal = 230, main_fuse: fuse, contracted_power: contracted } = {}) {
  const worst = (items, of) =>
    items.filter((item) => finite(of(item))).sort((a, b) => Math.abs(of(b)) - Math.abs(of(a)))[0];
  const check = (id, name, value, digits, unit, limit, ratio, detail = "", warnAt = 0.9) =>
    ({ id, name, value, digits, unit, limit, ratio, detail, state: grade(ratio, warnAt) });
  const { phases, total, frequency } = readings;
  const voltage = worst(phases, (phase) => phase.u - nominal);
  const deviation = voltage ? (100 * (voltage.u - nominal)) / nominal : NaN;
  const nominalHz = frequency > 55 ? 60 : 50;
  const unbalance = voltageUnbalance(readings.lineVoltages);
  const tan = total.q / Math.abs(total.p);
  const current = worst(phases, (phase) => phase.i);
  const loaded = Math.abs(total.p) >= TAN_PHI_MIN_KW;
  // Tan phi is billed to larger customers and hardly ever in homes: above its usual limit it warns, never more.
  const tanPhi = check("tan_phi", "tan φ", loaded ? tan : NaN, 2, "", "≤ 0.4", loaded ? Math.abs(tan) / TAN_PHI_LIMIT : NaN,
    !finite(total.p) ? "" : !loaded ? "low load" : total.signed ? (total.q < 0 ? "capacitive" : "inductive") : "");
  if (tanPhi.state !== "unknown") tanPhi.state = tanPhi.ratio > 1 ? "warn" : "ok";
  return [
    check("voltage", "Voltage deviation", deviation, 1, "%", "±10 %", Math.abs(deviation) / 10, voltage?.phase.toUpperCase()),
    check("frequency", "Frequency", frequency, 2, "Hz", `${nominalHz} ±1 %`, Math.abs(frequency - nominalHz) / (nominalHz / 100)),
    phases.length === 3 && check("unbalance", "Voltage unbalance", unbalance, 2, "%", "≤ 2 %", unbalance / 2),
    tanPhi,
    fuse && check("fuse", "Main fuse load", (100 * current?.i) / fuse, 0, "%", `${fuse} A`, current?.i / fuse, current?.phase.toUpperCase(), LOAD_WARN),
    contracted && check("contract", "Contracted power", (100 * total.p) / contracted, 0, "%", `${contracted} kW`,
      Math.max(0, total.p) / contracted, "", LOAD_WARN),
  ].filter(Boolean);
}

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
  apparent: "Volts × amps: what cables and fuses must carry.",
  reactive: "Power that swings to and fro without doing work.",
  power_factor: "Active ÷ apparent power. 1 is ideal.",
  frequency: "How often the grid voltage alternates each second.",
  neutral: "Current flowing back in the neutral. Grows when the phases are uneven.",
  line_voltage: "Mean voltage between two phases.",
  voltage: "Voltage between the phase and neutral.",
  current: "Current in the phase. Heats cables and trips fuses.",
  deviation: "How far the worst phase is from the nominal voltage.",
  unbalance: "How unequal the voltages of the three phases are.",
  tan_phi: "Reactive ÷ active power. Rarely matters in homes, so it only warns.",
  fuse: "Current of the busiest phase against the main fuse.",
  contract: "Present power against the power agreed with the grid operator.",
  phasors: "Arrows show how far each current is shifted from its voltage. Aligned is ideal.",
  load: "How much of the allowed load is in use.",
  balance: "How evenly the load is spread over the phases.",
  current_unbalance: "Largest deviation of a phase from the mean. 0 % is even.",
  demand: "Mean power of each quarter of an hour.",
  peak: "Highest 15-minute mean power.",
  base: "Lowest 15-minute mean: what always runs.",
  load_factor: "Mean ÷ peak power. Higher means steadier use.",
  duration: "How much of the time the power was at or above a level.",
  import: "Power comes in from the grid.",
  export: "Your own surplus power goes out to the grid.",
  status: "Worst result of the supply quality checks below.",
  tariff: "The meter counts energy in this tariff now.",
  live: "Total active power, as the meter reported it.",
  lowest: "Lowest power in the last 60 minutes.",
  mean: "Average power over the last 60 minutes.",
  highest: "Highest power in the last 60 minutes.",
  angle: "Shift between voltage and current. 0° is ideal.",
  inductive: "Current lags the voltage, as with motors.",
  capacitive: "Current leads the voltage, as with many power supplies.",
  waves: "Calculated from the voltages between the phases. Even phases are 120° apart.",
  load_total: "Total power against the contracted power.",
  load_phase_fuse: "Current of this phase against the main fuse.",
  load_phase_contract: "Power of this phase against a third of the contracted power.",
  balance_now: "Share of each phase in the present current.",
  balance_day: "Share of each phase in the mean current of 24 hours.",
  table: "Present readings of each phase.",
  phase: "One of the live wires of the supply.",
  total: "All phases together.",
  quality: "Present values against the usual limits for a public supply.",
  energy_today: "Energy taken from the grid since midnight.",
  energy_month: "Energy taken from the grid since the 1st.",
  exported: "Energy sent to the grid since the 1st.",
  month_peak: "Highest momentary power since the 1st.",
  heat: "Energy used in each hour. Red hours use the most.",
  contracted: "The power agreed with the grid operator.",
  tan_low: "Little reactive power for the load.",
  tan_high: "Much reactive power for the load. Only a hint.",
  phase_energy: "Energy each phase used per day. Even phases have equal parts.",
  tariff_energy: "Energy counted in each tariff per day.",
  price_now: "Price of a kWh bought in this hour.",
  price_level: "Cheapest, middle or dearest third of today's hours.",
  price_mean: "Plain mean of all hours of today.",
  cost_rate: "What the present power costs per hour at this price.",
  price_sell: "What you get for a kWh fed into the grid.",
  price_window: "Three hours in a row, from now to the last known price.",
  price_hours: "Price of each hour. Past hours are pale.",
  price_color: "From the lowest to the highest price shown.",
  cost_hours: "Energy of each hour from your meter times its price.",
  cost_today: "From your meter. Fixed monthly fees are not included.",
  price_paid: "Cost over energy: your mean price, weighted by use.",
  price_gain: "Your mean price against using the same power all the time.",
  supplier: "Sums that the supplier reports. They can lag by an hour or more.",
  supplier_cost: "Cost of the energy bought in this period.",
  supplier_mean: "Cost over energy of this period.",
  supplier_sold: "Value of the energy fed into the grid.",
  bill: "This month's bill so far, as the integration works it out.",
  bill_forecast: "Expected bill for the whole month.",
  lifetime: "What the meter has counted since it was installed.",
  life_phase: "Lasting difference between the phases. Marks show even thirds.",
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
  use_hours: "An average day of the last week: each bar is one hour.",
  plan_on: "With the time since each was switched on.",
  plan_changes: "Since the last start of Home Assistant.",
  garden: "Sun or shade is that of the house side each stands on.",
  blind_side: "Set the side of these blinds in the dashboard configuration.",
  life_tariff: "Share of each tariff in all energy.",
  life_reactive: "All reactive energy, from coils and from capacitors.",
  life_tan: "All reactive over all active energy. Below 0 is mostly capacitive.",
  reactive_energy: "Reactive energy counted per day. Hardly ever billed in homes.",
  reactive_in: "Mostly from coils, such as motors and pumps.",
  reactive_out: "Mostly from capacitors, such as power supplies and LED lamps.",
  tan_period: "All reactive energy over all active energy of the period.",
};

const term = (name, key) => `<u class="term" data-tip="${escapeHtml(TERMS[key])}">${name}</u>`;

const svgTerm = (name, key, place) => `<text ${place}><tspan class="term" data-tip="${escapeHtml(TERMS[key])}">${name}</tspan></text>`;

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

const CHECK_TERMS = { voltage: "deviation" };
const CHECK_WORDS = { ok: "OK", warn: "Near limit", alarm: "Over limit", unknown: "–" };

// Tan phi of each hour and over whole periods, from hourly means of active power (kW) and of reactive power (kvar) or,
// without that, of the power factor; the sign (inductive or capacitive) is then unknown. A period counts as on a
// bill, all reactive over all active energy; single hours with hardly any load are left out.
export function tanHistory({ hourPower = [], hourReactive = [], hourFactor = [] }, now) {
  const signed = hourReactive.some((row) => Number.isFinite(row.mean));
  const other = new Map((signed ? hourReactive : hourFactor).map((row) => [row.start, row.mean]));
  const hours = hourPower.flatMap(({ start, mean: p }) => {
    const value = other.get(start);
    const factor = Math.min(1, Math.abs(value));
    const q = signed ? value : factor > 0 ? Math.abs(p) * Math.sqrt(1 / factor ** 2 - 1) : NaN;
    return finite(p, q) ? [{ start, p: Math.abs(p), q }] : [];
  });
  const over = (days) => {
    const rows = hours.filter((row) => row.start >= now - days * DAY);
    const active = rows.reduce((total, row) => total + row.p, 0);
    return active > 0 ? rows.reduce((total, row) => total + row.q, 0) / active : NaN;
  };
  return {
    signed, day: over(1), week: over(7), month: over(30),
    hours: hours.filter((row) => row.start >= now - 7 * DAY && row.p >= TAN_PHI_MIN_KW).map((row) => ({ ...row, tan: row.q / row.p })),
  };
}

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
const TREND_MS = 60 * 60000;
const DAY = 24 * 3600000;

// The live page of a power analyser: totals, trend of the last hour, phasors, phase table and supply checks.
export class AppliancesPowerMonitorCard extends EnergyCard {
  getCardSize() {
    return 12;
  }

  _entities() {
    if (this._config.entities) return this._config.entities;
    return powerCardEntities(findAppliance(this._hass, APPLIANCES.hager));
  }

  _html(entities, states) {
    const { ref } = this._tools(entities, states);
    const fmt = numberFormat(this._hass);
    const readings = meterReadings(entities, states);
    const { phases, total, calculated } = readings;
    const options = supplyOptions(this._config);
    const checks = supplyChecks(readings, options);
    const meters = loadMeters(readings, options);
    const online = finite(total.p);
    const exporting = total.p < 0;
    const approx = (key) => (calculated.has(key) ? "≈ " : "");
    const { nominal_voltage: nominal = 230, main_fuse: fuse, contracted_power: contracted } = options;
    const currents = [...phases.map((phase) => phase.i), readings.neutral].filter(Number.isFinite);
    const currentScale = fuse ?? [6, 10, 16, 25, 40, 63, 80, 125, 250, 630].find((step) => step >= Math.max(0, ...currents)) ?? Math.max(...currents);

    const alarms = checks.filter((check) => check.state === "alarm").length;
    // Tan phi is a hint on its own row and not about the supply.
    const warnings = checks.filter((check) => check.state === "warn" && check.id !== "tan_phi").length;
    const overall = !online ? "unknown" : alarms ? "alarm" : warnings ? "warn" : "ok";
    const status = !online ? "No data from the meter"
      : alarms ? `${alarms} over limit` : warnings ? `${warnings} near limit` : "Supply within limits";
    const tariff = Number.parseInt(states.active_tariff?.state, 10);

    const stat = (key, name, value, unit) =>
      `<div${ref(key)}><span>${name}</span><b>${approx(key)}${value}${unit ? ` <small>${unit}</small>` : ""}</b></div>`;
    const totals = `
      <div class="panel">
        <h3>${term("Active power", "active")}</h3>
        <div class="hero"${ref("power")}>${fmt(Math.abs(total.p), 2)}<small>kW</small></div>
        <div class="direction">${!online ? "No data" : exporting ? term("Exporting to the grid", "export") : term("Importing from the grid", "import")}</div>
        <div class="stats">
          ${stat("apparent_power", term("Apparent S", "apparent"), fmt(total.s, 2), "kVA")}
          ${stat("reactive_power", term("Reactive Q", "reactive"), fmt(total.q, 2), "kvar")}
          ${stat("power_factor", term("Power factor", "power_factor"), fmt(total.pf, 2), "")}
          ${stat("frequency", term("Frequency", "frequency"), fmt(readings.frequency, 2), "Hz")}
          ${entities.current_n ? stat("current_n", term("Neutral I", "neutral"), fmt(readings.neutral, 1), "A") : ""}
          ${readings.lineVoltages.length ? stat("line_voltage", term("Mean U L-L", "line_voltage"), fmt(readings.lineVoltages.reduce((a, b) => a + b, 0) / 3, 0), "V") : ""}
        </div>
      </div>`;

    const voltageBar = (u) => {
      const offset = Math.max(-50, Math.min(50, ((u - nominal) / nominal) * 500));
      const color = Math.abs(offset) >= 50 ? "bad" : Math.abs(offset) >= 45 ? "warn" : "good";
      return finite(u) ? `<div class="meter mid"><i style="left:${50 + Math.min(0, offset)}%;width:${Math.abs(offset)}%;background:var(--${color})"></i></div>` : "";
    };
    const currentBar = (i, color) =>
      finite(i) ? `<div class="meter"><i style="left:0;width:${Math.min(100, (100 * i) / currentScale)}%;background:${fuse && i > fuse ? "var(--bad)" : color}"></i></div>` : "";
    const row = ({ phase, u, i, p, s, q, pf }) => `<tr>
        <td><i class="key" style="background:var(--${phase})"></i>${phase.toUpperCase()}</td>
        <td${ref(`voltage_${phase}`)}>${fmt(u, 1)}${voltageBar(u)}</td>
        <td${ref(`current_${phase}`)}>${fmt(i, 2)}${currentBar(i, `var(--${phase})`)}</td>
        <td${ref(`power_${phase}`)}>${fmt(p, 2)}</td>
        <td${ref(`apparent_power_${phase}`)}>${fmt(s, 2)}</td>
        <td${ref(`reactive_power_${phase}`)}>${fmt(q, 2)}</td>
        <td${ref(`power_factor_${phase}`)}>${fmt(pf, 2)}</td></tr>`;
    const table = phases.length
      ? `<div class="panel wide">
        <h3>${term("Phase measurements", "table")} <span>U bar ±10 % of ${nominal} V · I bar 0–${fmt(currentScale)} A</span></h3>
        <table><thead><tr><th>${term("Phase", "phase")}</th><th>${term("U", "voltage")} (V)</th><th>${term("I", "current")} (A)</th><th>${term("P", "active")} (kW)</th><th>${term("S", "apparent")} (kVA)</th><th>${term("Q", "reactive")} (kvar)</th><th>${term("PF", "power_factor")}</th></tr></thead>
        <tbody>${phases.map(row).join("")}
          ${entities.current_n ? `<tr><td><i class="key" style="background:var(--muted)"></i>${term("N", "neutral")}</td><td></td><td${ref("current_n")}>${fmt(readings.neutral, 2)}${currentBar(readings.neutral, "var(--muted)")}</td><td></td><td></td><td></td><td></td></tr>` : ""}
          <tr class="total"><td>${term("Total", "total")}</td><td></td><td></td><td${ref("power")}>${fmt(total.p, 2)}</td><td${ref("apparent_power")}>${fmt(total.s, 2)}</td><td${ref("reactive_power")}>${fmt(total.q, 2)}</td><td${ref("power_factor")}>${fmt(total.pf, 2)}</td></tr>
        </tbody></table>
        ${calculated.has("reactive_power") || calculated.has("apparent_power") ? `<div class="note">S and Q are calculated from U, I and P. Enable the meter's apparent and reactive power sensors for measured values and to tell inductive from capacitive load.</div>` : ""}
      </div>`
      : "";

    const checksPanel = `<div class="panel">
        <h3>${term("Supply quality", "quality")} <span>present values</span></h3>
        ${checks.map((check) => `<div class="check"><i class="lamp ${check.state}"></i><span>${term(escapeHtml(check.name), CHECK_TERMS[check.id] ?? check.id)}</span>
            <b>${check.id === "unbalance" ? approx("line_voltage") : ""}${check.id === "voltage" && check.value > 0 ? "+" : ""}${fmt(check.value, check.digits)}${finite(check.value) && check.unit ? ` ${check.unit}` : ""}</b>
            <small>${check.id === "tan_phi" ? "Guide value" : "Limit"} ${escapeHtml(check.limit)}${check.detail ? ` · ${escapeHtml(check.detail)}` : ""}</small>
            <small class="state">${check.id === "tan_phi" && check.state === "warn" ? "High" : CHECK_WORDS[check.state]}</small></div>`).join("")}
      </div>`;

    return `
      <ha-card class="${this._hass.themes?.darkMode ? "dark" : ""}">
        <div class="header">
          <span class="title">${escapeHtml(this._config.title ?? "Power monitor")}</span>
          <span class="model">${escapeHtml(modelOf(this._hass, entities.power))}</span>
          ${Number.isFinite(tariff) && tariff > 0 ? `<span class="chip"${ref("active_tariff")}>${term(`Tariff T${tariff}`, "tariff")}</span>` : ""}
          <span class="chip"><i class="lamp ${overall}"></i>${term(status, "status")}</span>
        </div>
        <div class="panels monitor">
          ${totals}
          ${this._strip(entities, states, fmt, ref)}
          ${phases.length === 3 ? this._phasors(phases, nominal, calculated.has("line_voltage") ? undefined : phaseShifts(phases, readings.lineVoltages), fmt) : ""}
          ${this._loadMeters(meters, options, fmt, ref)}
          ${phases.length === 3 ? this._balance(phases, meters.length ? "" : "full", fmt) : ""}
          ${table}
          ${checksPanel}
        </div>
      </ha-card>`;
  }

  setConfig(config) {
    this._trend = null;
    this._means = null;
    this._trendAt = 0;
    super.setConfig(config);
  }

  _render() {
    if (this._hass && this._config) this._record();
    super._render();
  }

  // Keeps the last hour of the total power: read from the recorder's history every 5 minutes, live in between.
  _record() {
    const id = this._entities().power;
    if (!id) return;
    const now = Date.now();
    const state = this._hass.states[id];
    const value = Number.parseFloat(state?.state);
    const samples = (this._trend ??= []);
    if (!samples.length || !Object.is(samples.at(-1).value, value)) samples.push({ t: now, value });
    while (samples.length > 1 && samples[1].t <= now - TREND_MS) samples.shift();
    if (now - (this._trendAt ?? 0) < REFRESH_MS || !this._hass.callWS) return;
    this._trendAt = now;
    const config = this._config;
    this._loadMeans(config, now);
    this._hass
      .callWS({
        type: "history/history_during_period", start_time: new Date(now - TREND_MS).toISOString(),
        entity_ids: [id], minimal_response: true, no_attributes: true, significant_changes_only: false,
      })
      .then(
        (history) => {
          if (config !== this._config) return;
          const past = (history[id] ?? []).map((row) => ({ t: (row.lu ?? row.lc) * 1000, value: Number.parseFloat(row.s) }));
          const end = past.at(-1)?.t ?? 0;
          this._trend = [...past, ...this._trend.filter((sample) => sample.t > end)];
          this._signature = null;
          super._render();
        },
        // Without history the trend fills up from the live values.
        (error) => console.warn("appliance-dashboards: power history not loaded", error),
      );
  }

  // Shares of the phase currents now and as the mean of the last 24 hours, against an even third each.
  _balance(phases, cls, fmt) {
    const now = phaseBalance(phases.map((phase) => phase.i));
    const day = phaseBalance(phases.map(({ phase }) => this._means?.[phase] ?? NaN));
    const row = (name, key, balance) => `<div class="balance">
        <div><span>${term(name, key)}</span><span>${balance ? `${term("unbalance", "current_unbalance")} <b>${fmt(balance.unbalance)} %</b>` : "no data"}</span></div>
        ${balance ? `<div class="shares">${balance.shares.map((share, n) => `<i style="flex:${share.toFixed(2)};background:var(--l${n + 1})"></i>`).join("")}</div>
        <div>${balance.shares.map((share, n) => `<span><i class="key" style="background:var(--l${n + 1})"></i>L${n + 1} <b>${fmt(share)} %</b></span>`).join("")}</div>` : ""}</div>`;
    const basis = day ?? now;
    const hint = basis
      ? `<div class="note">${day ? "Over 24 hours" : "Now"} L${basis.worst + 1} carries ${fmt(Math.abs(basis.deviation), 1)} A ${basis.deviation < 0 ? "less" : "more"} than the mean of ${fmt(basis.mean, 1)} A per phase.</div>`
      : "";
    return `<div class="panel ${cls}"><h3>${term("Phase load balance", "balance")} <span>share of current, marks at ⅓</span></h3>
        ${row("Now", "balance_now", now)}${row("Mean of 24 h", "balance_day", day)}${hint}</div>`;
  }

  _loadMeters(meters, { main_fuse: fuse }, fmt, ref) {
    if (!meters.length) return "";
    const [cx, cy, radius] = [100, 96, 74];
    const at = (ratio, length) => {
      const angle = Math.PI * (1 - Math.min(LOAD_SCALE, ratio) / LOAD_SCALE);
      return [cx + length * Math.cos(angle), cy - length * Math.sin(angle)].map((v) => v.toFixed(1)).join();
    };
    const zone = (from, to, color) => `<path class="zone" stroke="var(--${color})" d="M${at(from, radius)} A${radius},${radius} 0 0 1 ${at(to, radius)}"/>`;
    const face = `${zone(0, LOAD_WARN - 0.012, "good")}${zone(LOAD_WARN, 0.988, "warn")}${zone(1, LOAD_SCALE, "bad")}
        ${[0, 0.2, 0.4, 0.6, 0.8, 1, 1.2].map((tick) => `<path class="tick" d="M${at(tick, radius - 11)} L${at(tick, radius - 16)}"/>`).join("")}`;
    const gauges = meters.map(({ key, name, value, limit, unit, digits, ratio, state }) => {
      const mark = (share) => {
        const [x, y] = at(share, radius + 10).split(",").map(Number);
        return `<text class="small" x="${x}" y="${y + 3}" text-anchor="${x < cx - 5 ? "end" : x > cx + 5 ? "start" : "middle"}">${fmt(limit * share, Number.isInteger(limit * share) ? 0 : 1)}</text>`;
      };
      return `<div class="gauge"${ref(key)}>
          <svg viewBox="0 0 200 104" role="img" aria-label="Load ${name}: ${fmt(ratio * 100)} % of ${fmt(limit, 1)} ${unit}">
            ${face}${mark(0.4)}${mark(0.8)}${mark(1)}
            ${finite(ratio) ? `<path class="needle" d="M${at(ratio, radius - 6)} L${cx},${cy}"/>` : ""}<circle class="hub" cx="${cx}" cy="${cy}" r="5"/>
          </svg>
          <b>${fmt(value, digits)} <small>${unit}</small></b>
          <span><i class="lamp ${state}"></i>${term(name, key === "power" ? "load_total" : fuse ? "load_phase_fuse" : "load_phase_contract")} · ${fmt(ratio * 100)} % of ${fmt(limit, 1)} ${unit}</span>
        </div>`;
    });
    const basis = fuse ? "phases against the main fuse" : meters.length > 1 ? "phases against a third of the contract" : "";
    return `<div class="panel gauges-panel"><h3>${term("Load meters", "load")} <span>${basis}</span></h3><div class="gauges">${gauges.join("")}</div></div>`;
  }

  // Mean current of each phase over the last 24 hours.
  async _loadMeans(config, now) {
    const entities = this._entities();
    const ids = Object.fromEntries(PHASES.map((phase) => [phase, entities[`current_${phase}`]]));
    if (!Object.values(ids).every(Boolean)) return;
    try {
      const rows = await this._hass.callWS({
        type: "recorder/statistics_during_period", start_time: new Date(now - DAY).toISOString(),
        statistic_ids: Object.values(ids), period: "5minute", types: ["mean"], units: { electric_current: "A" },
      });
      if (config !== this._config) return;
      this._means = Object.fromEntries(PHASES.map((phase) => {
        const means = (rows[ids[phase]] ?? []).map((row) => row.mean).filter(Number.isFinite);
        return [phase, means.reduce((total, value) => total + value, 0) / means.length];
      }));
      this._signature = null;
      super._render();
    } catch (error) {
      console.warn("appliance-dashboards: phase statistics not loaded", error);
    }
  }

  // Strip chart of the total power; every value holds until the next one.
  _strip(entities, states, fmt, ref) {
    const now = Date.now();
    const scale = kiloFactor(states.power);
    const from = now - TREND_MS;
    const samples = (this._trend ?? []).map(({ t, value }) => ({ t: Math.max(t, from), value: value * scale }));
    const values = samples.map((sample) => sample.value).filter(Number.isFinite);
    const [left, right, top, bottom] = [34, 372, 12, 176];
    let plot = '<text x="190" y="100" text-anchor="middle" class="small">No data yet</text>';
    if (values.length) {
      const high = Math.max(0.1, ...values) * 1.1;
      const low = Math.min(0, ...values) * 1.1;
      const x = (t) => left + ((right - left) * (t - from)) / TREND_MS;
      const y = (kw) => bottom - ((bottom - top) * (kw - low)) / (high - low);
      // A gap in the data (the meter was offline) splits the line.
      const runs = [];
      let run = null;
      samples.forEach(({ t, value }, n) => {
        if (!Number.isFinite(value)) {
          run = null;
          return;
        }
        if (!run) runs.push((run = []));
        const end = samples[n + 1]?.t ?? now;
        run.push(`${x(t).toFixed(1)},${y(value).toFixed(1)}`, `${x(end).toFixed(1)},${y(value).toFixed(1)}`);
      });
      const last = samples.at(-1);
      plot = `${yAxis(low, high, y, left, right, fmt)}
          ${runs.map((points) => `<path class="area" d="M${points[0].split(",")[0]},${y(0).toFixed(1)} L${points.join(" L")} L${points.at(-1).split(",")[0]},${y(0).toFixed(1)} Z"/>
            <polyline class="duration" points="${points.join(" ")}"/>`).join("")}
          ${Number.isFinite(last.value) ? `<circle cx="${right}" cy="${y(last.value).toFixed(1)}" r="4" fill="var(--l1)"/>` : ""}
          ${[60, 45, 30, 15, 0].map((ago) => `<text class="small" x="${x(now - ago * 60000).toFixed(1)}" y="${bottom + 16}" text-anchor="${ago === 0 ? "end" : ago === 60 ? "start" : "middle"}">${ago ? `−${ago} min` : "now"}</text>`).join("")}`;
    }
    const figure = (name, value) => `<div><span>${term(name, name.toLowerCase())}</span><b>${fmt(value, 2)} <small>kW</small></b></div>`;
    return `<div class="panel fixed"${ref("power")}>
        <h3>${term("Live power", "live")} <span>last 60 min, kW</span></h3>
        <svg viewBox="0 0 380 198" role="img" aria-label="Total active power in the last 60 minutes">${plot}</svg>
        <div class="stats">
          ${figure("Lowest", values.length ? Math.min(...values) : NaN)}
          ${figure("Mean", windowMean(samples, now, TREND_MS))}
          ${figure("Highest", values.length ? Math.max(...values) : NaN)}
        </div>
      </div>`;
  }

  // Phase voltages at their measured angles, without the phase-to-phase voltages 120 degrees apart; each current turned from its
  // voltage by phi = atan2(Q, P), behind it when inductive.
  _phasors(phases, nominal, shifts, fmt) {
    const turned = shifts ? [0, shifts[0], shifts[0] + shifts[1]] : [0, 120, 240];
    const centre = [150, 128];
    const longest = Math.max(...phases.map((phase) => phase.i).filter(Number.isFinite), 0.001);
    const at = (length, degrees) => {
      const rad = (degrees * Math.PI) / 180;
      return [centre[0] + length * Math.cos(rad), centre[1] - length * Math.sin(rad)];
    };
    const arrow = (length, degrees, color, width) => {
      if (!finite(length, degrees) || length < 3) return "";
      const head = Math.min(9, length);
      const tip = at(length, degrees);
      const wing = (side) => {
        const rad = ((degrees + 180 + side * 24) * Math.PI) / 180;
        return [tip[0] + head * Math.cos(rad), tip[1] - head * Math.sin(rad)].map((v) => v.toFixed(1)).join();
      };
      const [bx, by] = at(length - head * 0.8, degrees);
      return `<path d="M${centre} L${bx.toFixed(1)},${by.toFixed(1)}" stroke="${color}" stroke-width="${width}"/>
        <path d="M${tip.map((v) => v.toFixed(1)).join()} L${wing(1)} L${wing(-1)} Z" fill="${color}"/>`;
    };
    const signed = phases.every((phase) => phase.signed);
    const body = phases.map(({ phase, u, i, p, q }, n) => {
      const angle = 90 - turned[n];
      const phi = (Math.atan2(q, p) * 180) / Math.PI;
      const [lx, ly] = at(104, angle);
      return `${arrow((88 * Math.min(u, nominal * 1.15)) / nominal, angle, `var(--${phase})`, 1.5)}
        ${arrow((62 * i) / longest, angle - phi, `var(--${phase})`, 4)}
        <text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="middle">U${n + 1}</text>`;
    });
    const angles = phases.map(({ phase, p, q }, n) => {
      const phi = (Math.atan2(q, p) * 180) / Math.PI;
      const kind = Math.abs(phi) > 90 ? "export" : phi < 0 ? "capacitive" : "inductive";
      return `<rect x="282" y="${78 + n * 40}" width="10" height="10" rx="2" fill="var(--${phase})"/>
        ${svgTerm(`φ${n + 1}  ${finite(phi) ? `${signed ? "" : "±"}${Math.round(phi)}°` : "–"}`, "angle", `x="298" y="${87 + n * 40}"`)}
        ${finite(phi) && signed ? svgTerm(kind, kind, `x="298" y="${102 + n * 40}" class="small"`) : ""}`;
    });
    return `<div class="panel fixed">
        <h3>${term("Phasor diagram", "phasors")} <span>thin U · thick I</span></h3>
        <svg viewBox="0 14 380 222" role="img" aria-label="Phasor diagram of voltages and currents">
          <circle class="axis" cx="${centre[0]}" cy="${centre[1]}" r="88"/><circle class="axis" cx="${centre[0]}" cy="${centre[1]}" r="44"/>
          <path class="axis" d="M50,128 H250 M150,28 V228"/>
          ${body.join("")}${angles.join("")}
        </svg>
        ${this._waves(phases, nominal, shifts, fmt)}
      </div>`;
  }

  // The three phase voltages over each other, as ideal curves with the measured shift between their peaks.
  _waves(phases, nominal, shifts, fmt) {
    if (!shifts) {
      return `<div class="note">${shifts === null
        ? "No phase shift to show: the phase and phase-to-phase voltages do not fit together."
        : "To see the real shift between the phases, enable the meter's sensors Voltage L1-L2, L2-L3 and L3-L1."}</div>`;
    }
    const [left, right, top, middle, height] = [4, 376, 46, 88, 36];
    const x = (degrees) => left + ((right - left) * (degrees - 60)) / 420;
    const peaks = [90, 90 + shifts[0], 90 + shifts[0] + shifts[1], 450];
    const curves = phases.map(({ phase, u }, n) => {
      const size = (height * Math.min(u, nominal * 1.15)) / nominal;
      return `<polyline class="wave" stroke="var(--${phase})" points="${
        Array.from({ length: 85 }, (_, step) => 60 + step * 5)
          .map((degrees) => `${x(degrees).toFixed(1)},${(middle - size * Math.cos(((degrees - peaks[n]) * Math.PI) / 180)).toFixed(1)}`).join(" ")}"/>`;
    });
    const marks = peaks.map((peak, n) => `<path class="guide-line" d="M${x(peak).toFixed(1)},${top - 12} V${middle}"/>
        <text x="${x(peak).toFixed(1)}" y="${top - 16}" text-anchor="middle">U${(n % 3) + 1}</text>`);
    const gaps = shifts.map((shift, n) => {
      const [from, to] = [x(peaks[n]) + 12, x(peaks[n + 1]) - 12];
      const centre = ((from + to) / 2).toFixed(1);
      const offset = Number((shift - 120).toFixed(1));
      return `<path class="shift" d="M${from.toFixed(1)},${top - 20} h17 m-12,-3 l-5,3 l5,3 M${to.toFixed(1)},${top - 20} h-17 m12,-3 l5,3 l-5,3"/>
        <text x="${centre}" y="${top - 16}" text-anchor="middle">${fmt(shift, 1)}°</text>
        <text class="small" x="${centre}" y="142" text-anchor="middle">${offset > 0 ? "+" : offset < 0 ? "−" : "±"}${fmt(Math.abs(offset), 1)}°</text>`;
    });
    return `<svg viewBox="0 0 380 146" role="img" aria-label="Phase voltages over each other, ${shifts.map((shift) => fmt(shift, 1)).join(", ")} degrees apart">
          ${svgTerm("Measured phase shift, below it the deviation from 120°", "waves", 'class="small" x="0" y="10"')}
          <path class="axis" d="M${left},${middle} H${right}"/>
          ${curves.join("")}${marks.join("")}${gaps.join("")}
        </svg>`;
  }
}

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
const MONTH_HISTORY_DAYS = 62;
const HEATMAP_DAYS = 14;
const DURATION_DAYS = 7;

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

const previousMonth = (month) => {
  const [year, number] = month.split("-").map(Number);
  return number === 1 ? `${year - 1}-12` : `${year}-${String(number - 1).padStart(2, "0")}`;
};
const previousDate = (date) => new Date(Date.parse(`${date}T12:00:00Z`) - DAY).toISOString().slice(0, 10);

// Mean power of each quarter of an hour on the clock, from 5-minute means.
export function quarterDemand(rows) {
  const quarters = new Map();
  for (const { start, mean } of rows) {
    if (!Number.isFinite(mean)) continue;
    const key = Math.floor(start / QUARTER) * QUARTER;
    const quarter = quarters.get(key) ?? { start: key, sum: 0, count: 0 };
    quarter.sum += mean;
    quarter.count += 1;
    quarters.set(key, quarter);
  }
  return [...quarters.values()]
    .sort((a, b) => a.start - b.start)
    .map(({ start, sum, count }) => ({ start, kw: sum / count, complete: count === 3 }));
}

// Everything on the load analysis card, from recorder statistics: hourly energy (kWh) and power maximum, 5-minute
// power means (kW), and the 5-minute energy sums after the last full hour.
export function loadAnalysis({ hourImport = [], hourExport = [], hourPower = [], finePower = [], fineImport = [], fineExport = [] }, now, zone) {
  const withTail = (hours, fine) => {
    // Both tables carry on one running sum, so the tail is counted from the last full hour.
    const end = hours.at(-1)?.end ?? 0;
    let sum = hours.at(-1)?.sum;
    const tail = fine
      .filter((row) => row.start >= end && Number.isFinite(row.sum))
      .map((row) => {
        const change = Number.isFinite(sum) ? row.sum - sum : 0;
        sum = row.sum;
        return { ...row, change };
      });
    return [...hours, ...tail]
      .filter((row) => Number.isFinite(row.change) && row.change >= 0)
      .map((row) => ({ ...row, at: localTime(row.start, zone), minutes: (row.end - row.start) / 60000 }));
  };
  const imports = withTail(hourImport, fineImport);
  const exports = withTail(hourExport, fineExport);
  const today = localTime(now, zone);
  const yesterday = previousDate(today.date);
  const lastMonth = previousMonth(today.month);
  const sum = (rows, share) => rows.reduce((total, row) => total + row.change * share(row), 0);
  // The part of a row that lies before the present time of day.
  const before = ({ at, minutes }) => Math.max(0, Math.min(1, (today.minute - at.minute) / minutes));
  const compare = (value, reference) => (reference > 0 ? (100 * (value - reference)) / reference : NaN);

  const todayKwh = sum(imports, ({ at }) => (at.date === today.date ? 1 : 0));
  const monthKwh = sum(imports, ({ at }) => (at.month === today.month ? 1 : 0));
  const hasYesterday = imports.some(({ at }) => at.date === yesterday && at.minute === 0);
  const hasLastMonth = imports.some(({ at }) => at.month === lastMonth && at.day === 1 && at.minute === 0);
  const yesterdayKwh = hasYesterday ? sum(imports, (row) => (row.at.date === yesterday ? before(row) : 0)) : NaN;
  const lastMonthKwh = hasLastMonth
    ? sum(imports, (row) => (row.at.month !== lastMonth || row.at.day > today.day ? 0 : row.at.day < today.day ? 1 : before(row)))
    : NaN;

  const quarters = quarterDemand(finePower);
  const day = quarters.filter((quarter) => quarter.start > now - DAY - QUARTER);
  const full = day.filter((quarter) => quarter.complete);
  const peak = full.reduce((best, quarter) => (!best || quarter.kw > best.kw ? quarter : best), null);
  const mean = full.reduce((total, quarter) => total + quarter.kw, 0) / full.length;
  const monthPeak = hourPower
    .filter((row) => Number.isFinite(row.max) && localTime(row.start, zone).month === today.month)
    .reduce((best, row) => (!best || row.max > best.max ? row : best), null);

  const heat = [];
  for (let date = today.date, n = 0; n < HEATMAP_DAYS; n += 1, date = previousDate(date)) {
    const rows = imports.filter(({ at }) => at.date === date);
    const hours = Array(24).fill(null);
    for (const row of rows) {
      const hour = Math.floor(row.at.minute / 60);
      hours[hour] = (hours[hour] ?? 0) + row.change;
    }
    if (rows.length) heat.unshift({ date, hours, total: rows.reduce((total, row) => total + row.change, 0) });
  }

  return {
    today: todayKwh, todayChange: compare(todayKwh, yesterdayKwh),
    month: monthKwh, monthChange: compare(monthKwh, lastMonthKwh),
    exportMonth: sum(exports, ({ at }) => (at.month === today.month ? 1 : 0)),
    hasEnergy: imports.length > 0,
    quarters: day, peak, monthPeak,
    base: full.length ? Math.min(...full.map((quarter) => quarter.kw)) : NaN,
    loadFactor: peak?.kw > 0 && mean >= 0 ? (100 * mean) / peak.kw : NaN,
    heat,
    duration: quarters.filter((quarter) => quarter.complete).map((quarter) => quarter.kw).sort((a, b) => b - a),
  };
}

// What registers counted on each of the last days, from hourly statistics by register; days before the first record
// are left out. Hours with a meter reset do not count.
export function dailyEnergy(registers, now, zone) {
  const days = new Map();
  for (const [key, rows] of Object.entries(registers)) {
    for (const { start, change } of rows ?? []) {
      if (!(change >= 0)) continue;
      const { date } = localTime(start, zone);
      if (!days.has(date)) days.set(date, {});
      days.get(date)[key] = (days.get(date)[key] ?? 0) + change;
    }
  }
  const dates = [];
  for (let date = localTime(now, zone).date, n = 0; n < HEATMAP_DAYS; n += 1, date = previousDate(date)) dates.unshift(date);
  const first = dates.findIndex((date) => days.has(date));
  return first < 0 ? [] : dates.slice(first).map((date) => ({ date, values: days.get(date) ?? {} }));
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
          console.warn("appliance-dashboards: statistics not loaded", error);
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

// Energy management figures from the recorder's statistics, refreshed every 5 minutes.
export class AppliancesLoadAnalysisCard extends RecorderCard {
  getCardSize() {
    return 14;
  }

  _entities() {
    if (this._config.entities) return this._config.entities;
    return loadCardEntities(findAppliance(this._hass, APPLIANCES.hager));
  }

  async _load() {
    const entities = this._entities();
    const { power, energy_import: energyImport, energy_export: energyExport, reactive_power: reactive, power_factor: factor } = entities;
    // A register still at zero (an unused tariff) has no history worth reading.
    const daily = DAILY_KEYS.filter((key) => entities[key] && Number.parseFloat(this._hass.states[entities[key]]?.state) !== 0);
    const now = Date.now();
    const energy = [energyImport, energyExport].filter(Boolean);
    const query = async (days, ids, period, types) =>
      ids.length
        ? this._hass.callWS({
            type: "recorder/statistics_during_period",
            start_time: new Date(now - days * DAY).toISOString(),
            statistic_ids: ids, period, types, units: { energy: "kWh", power: "kW" },
          })
        : {};
    const [hourEnergy, hourPower, finePower, fineEnergy, hourOther, hourDaily] = await Promise.all([
      query(MONTH_HISTORY_DAYS, energy, "hour", ["change", "sum"]),
      query(31, [power].filter(Boolean), "hour", ["max", "mean"]),
      query(DURATION_DAYS, [power].filter(Boolean), "5minute", ["mean"]),
      query(0.125, energy, "5minute", ["sum"]),
      query(31, [reactive, factor].filter(Boolean), "hour", ["mean"]),
      query(HEATMAP_DAYS, daily.map((key) => entities[key]), "hour", ["change"]),
    ]);
    // Older Home Assistant versions do not convert reactive power, so it comes in the unit of the sensor.
    const scale = kiloFactor(this._hass.states[reactive]);
    return {
      hourImport: hourEnergy[energyImport], hourExport: hourEnergy[energyExport], hourPower: hourPower[power],
      finePower: finePower[power], fineImport: fineEnergy[energyImport], fineExport: fineEnergy[energyExport],
      hourReactive: hourOther[reactive]?.map((row) => ({ ...row, mean: row.mean === null ? NaN : row.mean * scale })),
      hourFactor: hourOther[factor],
      daily: Object.fromEntries(daily.map((key) => [key, hourDaily[entities[key]]])),
    };
  }

  _html(entities) {
    const dark = this._hass.themes?.darkMode;
    const shell = (content) => `<ha-card class="${dark ? "dark" : ""}">
        <div class="header"><span class="title">${escapeHtml(this._config.title ?? "Load analysis")}</span></div>${content}</ha-card>`;
    if (!this._data) return shell('<div class="note">Loading statistics…</div>');
    if (this._data.error) return shell('<div class="note">The statistics could not be read. The card needs the Home Assistant recorder and tries again in 5 minutes.</div>');

    const zone = this._hass.locale?.time_zone === "server" ? this._hass.config?.time_zone : undefined;
    const fmt = numberFormat(this._hass);
    const data = loadAnalysis(this._data.rows, this._data.at, zone);
    if (!data.hasEnergy && !data.quarters.length) {
      return shell('<div class="note">No statistics yet. Home Assistant records the first ones within an hour of adding the meter.</div>');
    }
    const { contracted_power: contracted } = supplyOptions(this._config);
    const language = this._hass.locale?.language ?? "en";
    const dayName = (date, options) => new Intl.DateTimeFormat(language, { timeZone: "UTC", ...options }).format(Date.parse(`${date}T12:00:00Z`));
    const moment = (t) => {
      const at = localTime(t, zone);
      return `${dayName(at.date, { day: "numeric", month: "short" })}, ${at.clock}`;
    };
    const change = (value, reference) =>
      Number.isFinite(value) ? `${value >= 0 ? "▲" : "▼"} ${fmt(Math.abs(value))} % vs ${reference} by now` : `no ${reference} to compare`;
    const kpi = (name, value, unit, detail, entity) => `<div class="kpi"${entity ? ` data-entity="${escapeHtml(entity)}"` : ""}>
        <span>${name}</span><b>${value}<small>${unit}</small></b><span>${escapeHtml(detail)}</span></div>`;
    const kpis = [
      kpi(term("Energy today", "energy_today"), fmt(data.today, 1), "kWh", change(data.todayChange, "yesterday"), entities.energy_import),
      kpi(term("Energy this month", "energy_month"), fmt(data.month, data.month < 100 ? 1 : 0), "kWh", change(data.monthChange, "last month"), entities.energy_import),
      data.exportMonth > 0 && kpi(term("Exported this month", "exported"), fmt(data.exportMonth, 1), "kWh", "to the grid", entities.energy_export),
      kpi(term("Peak demand, 24 h", "peak"), fmt(data.peak?.kw, 2), "kW",
        data.peak ? `15 min from ${localTime(data.peak.start, zone).clock}${contracted ? `, ${fmt((100 * data.peak.kw) / contracted)} % of contract` : ""}` : "–", entities.power),
      kpi(term("Highest power this month", "month_peak"), fmt(data.monthPeak?.max, 2), "kW",
        data.monthPeak ? `${moment(data.monthPeak.start)}–${localTime(data.monthPeak.end, zone).clock}` : "–", entities.power),
      kpi(term("Base load, 24 h", "base"), fmt(data.base, 2), "kW", data.base >= 0 ? `${fmt(data.base * 24, 1)} kWh a day` : "lowest 15 min", entities.power),
      kpi(term("Load factor, 24 h", "load_factor"), fmt(data.loadFactor), "%", "mean over peak demand", entities.power),
    ].filter(Boolean);

    // Panel width inside the card and panel padding; the two lower panels share a row from 1000 px on.
    const inner = (this._width ?? 1000) - 34;
    const wide = Math.max(260, inner - 26);
    const half = inner >= 1000 ? (inner - 12) / 2 - 26 : wide;
    return shell(`
        <div class="kpis">${kpis.join("")}</div>
        <div class="panels analysis">
          ${data.quarters.length ? this._demand(data, wide, zone, fmt, contracted) : ""}
          ${data.heat.length ? this._heatmap(data.heat, half, fmt, dayName) : ""}
          ${data.duration.length > 3 ? this._duration(data.duration, half, fmt, contracted) : ""}
          ${this._daily(wide, half, zone, fmt, dayName)}
          ${this._tanPhi(tanHistory(this._data.rows, this._data.at), wide, zone, fmt, dayName)}
        </div>`);
  }

  _demand({ quarters, peak }, width, zone, fmt, contracted) {
    const [left, right, top, bottom] = [34, width, 18, 190];
    const first = quarters[0].start;
    const last = quarters.at(-1).start + QUARTER;
    const high = Math.max(0.1, contracted ?? 0, ...quarters.map((quarter) => quarter.kw)) * 1.08;
    const low = Math.min(0, ...quarters.map((quarter) => quarter.kw)) * 1.08;
    const x = (t) => left + ((right - left) * (t - first)) / (last - first);
    const y = (kw) => bottom - ((bottom - top) * (kw - low)) / (high - low);
    const slot = x(first + QUARTER) - x(first);
    const gap = slot > 7 ? 2 : slot > 3 ? 1 : 0.5;
    const everyHours = width < 500 ? 6 : 3;
    const marks = quarters.map(({ start, kw, complete }) => {
      const at = localTime(start, zone);
      const until = localTime(start + QUARTER, zone).clock;
      const height = Math.max(0.5, Math.abs(y(kw) - y(0)));
      return `<rect class="bar ${kw < 0 ? "export" : "import"}" x="${x(start).toFixed(1)}" y="${Math.min(y(kw), y(0)).toFixed(1)}"
          width="${Math.max(0.8, slot - gap).toFixed(1)}" height="${height.toFixed(1)}" rx="${Math.min(2, slot / 4).toFixed(1)}"${complete ? "" : ' opacity="0.5"'}/>
        ${at.minute % (everyHours * 60) === 0 ? `<text class="small" x="${x(start).toFixed(1)}" y="${bottom + 16}" text-anchor="${x(start) > right - 16 ? "end" : "middle"}">${at.clock}</text>` : ""}
        <rect class="hit" x="${x(start).toFixed(1)}" y="${top}" width="${slot.toFixed(1)}" height="${bottom - top}"
          data-tip="${at.clock}–${until}  ${fmt(kw, 2)} kW${complete ? "" : " (incomplete)"}"/>`;
    });
    const px = peak && x(peak.start) + slot / 2;
    return `<div class="panel wide">
        <h3>${term("15-minute demand", "demand")} <span>last 24 h, mean power in kW</span></h3>
        ${low < 0 ? `<div class="legend"><span><i class="key" style="background:var(--l1)"></i>${term("Import", "import")}</span><span><i class="key" style="background:var(--l2)"></i>${term("Export", "export")}</span></div>` : ""}
        <svg viewBox="0 0 ${width} 212" role="img" aria-label="Mean power of each quarter of an hour in the last 24 hours">
          ${yAxis(low, high, y, left, right, fmt)}
          ${marks.join("")}
          ${contracted ? `<path class="limit" d="M${left},${y(contracted).toFixed(1)} H${right}"/><text class="small halo" x="${right}" y="${(y(contracted) - 8).toFixed(1)}" text-anchor="end"><tspan class="term" data-tip="${TERMS.contracted}">Contracted ${fmt(contracted, 1)} kW</tspan></text>` : ""}
          ${peak?.kw > 0 ? `<text class="halo" x="${px.toFixed(1)}" y="${(y(peak.kw) - 5).toFixed(1)}" text-anchor="${px > right - 60 ? "end" : px < left + 60 ? "start" : "middle"}">Peak ${fmt(peak.kw, 2)}</text>` : ""}
        </svg>
      </div>`;
  }

  // Daily energy by phase and tariff, daily reactive energy and the totals, for the registers that are enabled and used.
  _daily(wide, half, zone, fmt, dayName) {
    const days = dailyEnergy(this._data.rows.daily ?? {}, this._data.at, zone);
    const used = (series) => series.filter(({ key }) => days.some(({ values }) => values[key] > 0));
    const parts = (names) => used(["import", "export"].flatMap((direction) => names.map((part) => ({
      key: `energy_${direction}_${part}`, name: `${part.toUpperCase()}${direction === "export" ? " export" : ""}`, color: part, down: direction === "export",
    }))));
    const phases = parts(PHASES);
    const tariffs = parts(TARIFFS);
    const reactive = used([
      { key: "reactive_energy_import", name: "Imported", color: "l1", about: "reactive_in" },
      { key: "reactive_energy_export", name: "Exported", color: "l2", about: "reactive_out", down: true },
    ]);
    const bars = (title, unit, series) => series.length && ((width, cls) => this._dayBars(title, unit, series, days, width, cls, fmt, dayName));
    const panels = [
      bars(term("Energy by phase", "phase_energy"), "kWh", phases),
      bars(term("Energy by tariff", "tariff_energy"), "kWh", tariffs),
      bars(term("Reactive energy", "reactive_energy"), "kvarh", reactive),
      this._lifetime(fmt),
    ].filter(Boolean);
    // The last one of an odd number takes the whole row.
    return panels.map((panel, n) => (n === panels.length - 1 && n % 2 === 0 ? panel(wide, "wide") : panel(half, ""))).join("");
  }

  // The present values of the meter's registers: shares of the phases and tariffs and the reactive energy.
  _lifetime(fmt) {
    const entities = this._entities();
    const count = (key) => {
      const state = this._hass.states[entities[key]];
      return Number.parseFloat(state?.state) * kiloFactor(state);
    };
    const row = (name, key, unit, items, marks) => {
      const shown = items.map((item) => ({ ...item, value: count(item.key) })).filter(({ value }) => value > 0);
      if (!shown.length) return "";
      const all = shown.reduce((sum, { value }) => sum + value, 0);
      return `<div class="balance">
          <div><span>${term(name, key)}</span><span><b>${fmt(all)}</b> ${unit}</span></div>
          <div class="shares ${marks && shown.length === 3 ? "" : "plain"}">${shown.map(({ value, color }) => `<i style="flex:${((100 * value) / all).toFixed(2)};background:var(--${color})"></i>`).join("")}</div>
          <div class="parts">${shown.map((item) => `<span data-entity="${escapeHtml(entities[item.key])}"><i class="key" style="background:var(--${item.color})"></i>${item.name} <b>${fmt(item.value)}</b> ${unit} · ${fmt((100 * item.value) / all)} %</span>`).join("")}</div></div>`;
    };
    const parts = (direction, names) => names.map((part) => ({ key: `energy_${direction}_${part}`, name: part.toUpperCase(), color: part }));
    const rows = [
      row("Import by phase", "life_phase", "kWh", parts("import", PHASES), true),
      row("Export by phase", "life_phase", "kWh", parts("export", PHASES), true),
      row("Import by tariff", "life_tariff", "kWh", parts("import", TARIFFS)),
      row("Export by tariff", "life_tariff", "kWh", parts("export", TARIFFS)),
      row("Reactive energy", "life_reactive", "kvarh", [
        { key: "reactive_energy_import", name: "Imported", color: "l1" }, { key: "reactive_energy_export", name: "Exported", color: "l2" },
      ]),
    ].filter(Boolean);
    if (!rows.length) return null;
    const active = count("energy_import") + (count("energy_export") || 0);
    const tan = (count("reactive_energy_import") - count("reactive_energy_export")) / active;
    const note = finite(tan) ? `<div class="note">${term("tan φ", "life_tan")} over all this time: ${fmt(tan, 2)}</div>` : "";
    return (width, cls) => `<div class="panel ${cls}"><h3>${term("Meter totals", "lifetime")} <span>since installation</span></h3>${rows.join("")}${note}</div>`;
  }

  _dayBars(title, unit, series, days, width, cls, fmt, dayName) {
    const [left, right, top, bottom] = [34, width, 12, 170];
    const total = (values, down) => series.filter((item) => Boolean(item.down) === down).reduce((sum, { key }) => sum + (values[key] ?? 0), 0);
    const high = Math.max(0.1, ...days.map(({ values }) => total(values, false))) * 1.08;
    const low = -Math.max(0, ...days.map(({ values }) => total(values, true))) * 1.08;
    const y = (value) => bottom - ((bottom - top) * (value - low)) / (high - low);
    const slot = (right - left) / days.length;
    const bar = Math.min(28, slot * 0.7);
    const everyDays = Math.ceil(44 / slot);
    const bars = days.map(({ date, values }, n) => {
      const x = left + n * slot + (slot - bar) / 2;
      const ends = { up: 0, down: 0 };
      const parts = series.map(({ key, color, down }) => {
        const value = values[key] ?? 0;
        const side = down ? "down" : "up";
        const from = ends[side];
        ends[side] += down ? -value : value;
        const height = Math.abs(y(ends[side]) - y(from));
        // A thin gap between the parts.
        return height < 0.5 ? "" : `<rect x="${x.toFixed(1)}" y="${Math.min(y(from), y(ends[side])).toFixed(1)}" width="${bar.toFixed(1)}" height="${Math.max(0.5, height - 1).toFixed(1)}" fill="var(--${color})"/>`;
      });
      const tip = [dayName(date, { weekday: "short", day: "numeric", month: "short" }), ...series.map(({ key, name }) => `${name}  ${fmt(values[key] ?? 0, 1)} ${unit}`)].join("\n");
      return `${parts.join("")}
        ${(days.length - 1 - n) % everyDays === 0 ? `<text class="small" x="${(x + bar / 2).toFixed(1)}" y="${bottom + 16}" text-anchor="middle">${escapeHtml(dayName(date, { weekday: "short", day: "numeric" }))}</text>` : ""}
        <rect class="hit" x="${(left + n * slot).toFixed(1)}" y="${top}" width="${slot.toFixed(1)}" height="${bottom - top}" data-tip="${escapeHtml(tip)}"/>`;
    });
    const sums = series.map(({ key }) => days.reduce((sum, { values }) => sum + (values[key] ?? 0), 0));
    const figures = series.map(({ name, color, about, down }, n) => {
      const all = series.reduce((sum, item, k) => sum + (Boolean(item.down) === Boolean(down) ? sums[k] : 0), 0);
      const share = about ? "" : ` · ${fmt((100 * sums[n]) / all)} %`;
      return `<div><span><i class="key" style="background:var(--${color})"></i>${about ? term(name, about) : name}</span><b>${fmt(sums[n], sums[n] < 100 ? 1 : 0)} <small>${unit}${share}</small></b></div>`;
    });
    return `<div class="panel ${cls}">
        <h3>${title} <span>${unit} per day, last ${days.length} ${days.length === 1 ? "day" : "days"}</span></h3>
        <svg viewBox="0 0 ${width} 192" role="img" aria-label="${unit} of each day">
          ${yAxis(low, high, y, left, right, fmt)}
          ${bars.join("")}
        </svg>
        <div class="stats">${figures.join("")}</div>
      </div>`;
  }

  _tanPhi({ signed, hours, day, week, month }, width, zone, fmt, dayName) {
    if (!hours.length) return "";
    const [left, right, top, bottom] = [34, width, 14, 170];
    const first = hours[0].start;
    const last = hours.at(-1).start + 3600000;
    const values = hours.map((hour) => hour.tan);
    const high = Math.max(0.5, ...values) * 1.08;
    const low = Math.min(0, ...values) < 0 ? Math.min(-0.5, ...values) * 1.08 : 0;
    const x = (t) => left + ((right - left) * (t - first)) / (last - first);
    const y = (tan) => bottom - ((bottom - top) * (tan - low)) / (high - low);
    const slot = x(first + 3600000) - left;
    const bar = Math.min(24, Math.max(0.8, slot - (slot > 4 ? 2 : 0.5)));
    const bars = hours.map(({ start, p, q, tan }) => {
      const at = localTime(start, zone);
      return `<rect class="bar ${Math.abs(tan) > TAN_PHI_LIMIT ? "over" : "import"}" x="${x(start).toFixed(1)}" y="${Math.min(y(tan), y(0)).toFixed(1)}"
          width="${bar.toFixed(1)}" height="${Math.max(0.5, Math.abs(y(tan) - y(0))).toFixed(1)}"/>
        <rect class="hit" x="${x(start).toFixed(1)}" y="${top}" width="${slot.toFixed(1)}" height="${bottom - top}"
          data-tip="${escapeHtml(dayName(at.date, { weekday: "short", day: "numeric" }))}, ${at.clock}  tan φ ${fmt(tan, 2)}  (P ${fmt(p, 2)} kW, Q ${fmt(q, 2)} kvar)"/>`;
    });
    // The days at their midnights, also where the hour itself has hardly any load.
    const days = [];
    for (let t = first; t < last; t += 3600000) {
      const at = localTime(t, zone);
      if (at.minute < 60) days.push(`<path class="axis" d="M${x(t).toFixed(1)},${bottom} v5"/><text class="small" x="${(x(t) + 4).toFixed(1)}" y="${bottom + 16}">${escapeHtml(x(t) < right - 44 ? dayName(at.date, width < 500 ? { weekday: "short" } : { weekday: "short", day: "numeric" }) : "")}</text>`);
    }
    const limit = (value) => `<path class="limit guide" d="M${left},${y(value).toFixed(1)} H${right}"/>`;
    const figure = (name, value) => `<div><span>${term(name, "tan_period")}</span><b>${signed || !finite(value) ? "" : "≈ "}${fmt(value, 2)}</b></div>`;
    return `<div class="panel wide">
        <h3><i class="plain">${term("tan φ history", "tan_phi")}</i><span>last 7 days by hour, guide value ${low < 0 ? "±" : ""}${fmt(TAN_PHI_LIMIT, 1)}</span></h3>
        <div class="legend"><span><i class="key" style="background:var(--l1)"></i>${term(`Up to ${fmt(TAN_PHI_LIMIT, 1)}`, "tan_low")}</span><span><i class="key" style="background:var(--warn)"></i>${term(`Over ${fmt(TAN_PHI_LIMIT, 1)}`, "tan_high")}</span>${signed ? "<span>above 0 inductive, below 0 capacitive</span>" : ""}</div>
        <svg viewBox="0 0 ${width} 192" role="img" aria-label="Tan phi of each hour in the last 7 days">
          ${yAxis(low, high, y, left, right, fmt)}
          ${bars.join("")}${limit(TAN_PHI_LIMIT)}${low < 0 ? limit(-TAN_PHI_LIMIT) : ""}${days.join("")}
        </svg>
        <div class="stats">${figure("Last 24 h", day)}${figure("Last 7 days", week)}${figure("Last 30 days", month)}</div>
        <div class="note">Hours under ${fmt(TAN_PHI_MIN_KW, 1)} kW are not drawn; the three figures are all reactive over all active energy.${signed ? "" : " Calculated from the power factor, so without telling inductive from capacitive: enable the meter's reactive power sensor for that."}</div>
      </div>`;
  }

  _heatmap(days, width, fmt, dayName) {
    const steps = HEAT_COLORS;
    const [left, right, row] = [56, width - 46, 18];
    const cell = (right - left) / 24;
    const most = Math.max(0.1, ...days.flatMap((day) => day.hours.filter((value) => value !== null)));
    const height = days.length * row + 20;
    const color = (value) => steps[Math.min(steps.length - 1, Math.floor((value / most) * steps.length))];
    const rows = days.map(({ date, hours, total }, n) => `
        <text class="small" x="0" y="${n * row + 13}">${escapeHtml(dayName(date, { weekday: "short", day: "numeric" }))}</text>
        ${hours.map((value, hour) => value === null ? "" : `<rect class="cell" x="${(left + hour * cell).toFixed(1)}" y="${n * row + 1}" width="${(cell - 2).toFixed(1)}" height="${row - 2}" rx="2"
            fill="${color(value)}" data-tip="${escapeHtml(dayName(date, { weekday: "short", day: "numeric", month: "short" }))}, ${hour}–${hour + 1} h  ${fmt(value, 2)} kWh"/>`).join("")}
        <text class="small" x="${width}" y="${n * row + 13}" text-anchor="end">${fmt(total, 1)}</text>`);
    return `<div class="panel">
        <h3>${term("Load heat map", "heat")} <span>kWh per hour, day total on the right</span></h3>
        <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Energy of each hour over the last ${days.length} days">
          ${rows.join("")}
          ${[0, 6, 12, 18].map((hour) => `<text class="small" x="${(left + hour * cell).toFixed(1)}" y="${height - 4}">${hour}:00</text>`).join("")}
        </svg>
        <div class="scale">0${steps.map((step) => `<i style="background:${step}"></i>`).join("")}${fmt(most, 1)} kWh</div>
      </div>`;
  }

  _duration(demand, width, fmt, contracted) {
    const [left, right, top, bottom] = [34, width - 4, 18, 250];
    const high = Math.max(0.1, demand[0], contracted ?? 0) * 1.08;
    const low = Math.min(0, demand.at(-1)) * 1.08;
    const x = (share) => left + (right - left) * share;
    const y = (kw) => bottom - ((bottom - top) * (kw - low)) / (high - low);
    const points = demand.map((kw, n) => `${x(n / (demand.length - 1)).toFixed(1)},${y(kw).toFixed(1)}`);
    const columns = 50;
    const hits = Array.from({ length: columns }, (_, n) => {
      const kw = demand[Math.round(((n + 0.5) / columns) * (demand.length - 1))];
      return `<rect class="hit" x="${x(n / columns).toFixed(1)}" y="${top}" width="${((right - left) / columns).toFixed(1)}" height="${bottom - top}"
        data-tip="${fmt(kw, 2)} kW or more for ${n * 2 + 1} % of the time"/>`;
    });
    const days = Math.max(1, Math.round(demand.length / 96));
    return `<div class="panel">
        <h3>${term("Load duration curve", "duration")} <span>last ${days} ${days === 1 ? "day" : "days"}, kW over share of time</span></h3>
        <svg viewBox="0 0 ${width} 274" role="img" aria-label="Quarter-hour demand sorted from highest to lowest">
          ${yAxis(low, high, y, left, right, fmt)}
          <path class="area" d="M${x(0)},${y(0).toFixed(1)} L${points.join(" L")} L${x(1)},${y(0).toFixed(1)} Z"/>
          <polyline class="duration" points="${points.join(" ")}"/>
          ${contracted ? `<path class="limit" d="M${left},${y(contracted).toFixed(1)} H${right}"/><text class="small halo" x="${right}" y="${(y(contracted) - 8).toFixed(1)}" text-anchor="end"><tspan class="term" data-tip="${TERMS.contracted}">Contracted ${fmt(contracted, 1)} kW</tspan></text>` : ""}
          ${[0, 25, 50, 75, 100].map((share) => `<text class="small" x="${x(share / 100).toFixed(1)}" y="${bottom + 16}" text-anchor="${share === 0 ? "start" : share === 100 ? "end" : "middle"}">${share} %</text>`).join("")}
          ${hits.join("")}
        </svg>
      </div>`;
  }
}

export const PRICE_CARD = "appliances-energy-price-card";

// The Home Assistant integrations for the energy supplier Pstryk. Their entities have no common keys, so each role is
// found by the end of the entity ID; the first match of a role counts.
const PRICE_PLATFORMS = ["pstryk", "pstryk_aio", "pstryk_energy"];
const PRICE_ROLES = {
  buy: ["current_buy_price", "current_price", "obecna_cena_zakupu_pradu", "buy_price"],
  sell: ["current_sell_price", "obecna_cena_sprzedazy_pradu", "sell_price"],
  // The same prices with those of tomorrow.
  buy_list: ["json_buy"],
  sell_list: ["json_sell"],
  cost_day: ["daily_buy_cost", "cost_today", "dzienne_koszty_zuzycia_energii"],
  cost_month: ["monthly_buy_cost", "cost_month", "miesieczne_koszty_zuzycia_energii_pln"],
  cost_year: ["yearly_buy_cost"],
  energy_day: ["daily_energy_bought", "consumption_today", "dzienne_zuzycie_energii_kwh"],
  energy_month: ["monthly_energy_bought", "consumption_month", "miesieczne_zuzycie_energii_kwh"],
  energy_year: ["yearly_energy_bought"],
  revenue_day: ["daily_sell_revenue", "dzienna_wartosc_produkcji_energii"],
  revenue_month: ["monthly_sell_revenue", "miesieczna_wartosc_produkcji_energii_pln"],
  revenue_year: ["yearly_sell_revenue"],
  balance_day: ["daily_financial_balance"],
  balance_month: ["monthly_financial_balance"],
  balance_year: ["yearly_financial_balance"],
  bill: ["rachunek_z_tarcza"],
  bill_forecast: ["prognoza_rachunku"],
};

export function priceEntities(hass) {
  const ids = Object.values(hass.entities ?? {})
    .filter((entry) => PRICE_PLATFORMS.includes(entry.platform) && !entry.hidden && entry.entity_id.startsWith("sensor."))
    .map((entry) => entry.entity_id);
  return defined(Object.fromEntries(Object.entries(PRICE_ROLES).map(([role, names]) => [
    role, names.map((name) => ids.find((id) => id.endsWith(`.${name}`) || id.endsWith(`_${name}`))).find(Boolean),
  ])));
}

const HOUR = 3600000;

// A time from an attribute; without an offset it is the wall clock of Home Assistant's time zone.
function attributeTime(text, zone) {
  if (/(Z|[+-]\d\d:?\d\d)$/.test(text)) return Date.parse(text);
  const wall = Date.parse(`${text}Z`);
  if (!Number.isFinite(wall)) return NaN;
  const at = localTime(wall, zone);
  return wall - (Date.parse(`${at.date}T${at.clock}:00Z`) - Math.floor(wall / 60000) * 60000);
}

// The hourly prices in the attributes of price sensors, as the different integrations write them, in order of time.
export function hourlyPrices(states, zone) {
  const prices = new Map();
  for (const attributes of states.map((state) => state?.attributes ?? {})) {
    const lists = [attributes["All prices"], attributes.prices, attributes.prices_today, attributes.prices_tomorrow, attributes.today_prices, attributes.tomorrow_prices];
    for (const row of lists.filter(Array.isArray).flat()) {
      const start = attributeTime(String(row?.start ?? row?.time ?? ""), zone);
      const price = row?.price ?? row?.[attributes.basis] ?? row?.gross;
      if (finite(start) && typeof price === "number" && finite(price) && !prices.has(start)) prices.set(start, price);
    }
  }
  return [...prices].map(([start, price]) => ({ start, price })).sort((a, b) => a.start - b.start);
}

// Where the present price stands: this and the next hour, the day's mean, the third of the day it falls in, and the
// cheapest and dearest three hours in a row that are still to come.
export function priceOutlook(prices, now, zone) {
  const index = prices.findIndex(({ start }) => start <= now && now < start + HOUR);
  const today = localTime(now, zone).date;
  const day = prices.filter(({ start }) => localTime(start, zone).date === today);
  const mean = day.reduce((sum, { price }) => sum + price, 0) / day.length;
  const current = prices[index];
  let level = "unknown";
  if (current && day.length > 2) {
    const sorted = day.map(({ price }) => price).sort((a, b) => a - b);
    const third = (n) => sorted[Math.floor((n * (sorted.length - 1)) / 3)];
    if (sorted[0] !== sorted.at(-1)) level = current.price <= third(1) ? "low" : current.price > third(2) ? "high" : "middle";
  }
  const ahead = prices.filter(({ start }) => start + HOUR > now);
  const windows = ahead.slice(0, -2).flatMap((first, n) => {
    const hours = ahead.slice(n, n + 3);
    return hours[2].start - first.start === 2 * HOUR ? [{ start: first.start, end: first.start + 3 * HOUR, price: hours.reduce((sum, { price }) => sum + price, 0) / 3 }] : [];
  });
  const best = (sign) => windows.reduce((found, window) => (!found || sign * window.price < sign * found.price ? window : found), null);
  return { current, next: prices.find(({ start }) => current && start === current.start + HOUR), day, mean, level, cheapest: best(1), dearest: best(-1) };
}

// Cost of each hour: its energy (kWh) at its price; and the mean price paid against the plain mean of the same hours.
export function hourlyCost(energy, prices) {
  const price = new Map(prices.map((row) => [row.start, row.price]));
  const hours = energy.filter(({ start, change }) => change >= 0 && price.has(start)).map(({ start, change }) => ({ start, kwh: change, price: price.get(start), cost: change * price.get(start) }));
  const sum = (key) => hours.reduce((total, hour) => total + hour[key], 0);
  return { hours, kwh: sum("kwh"), cost: sum("cost"), paid: sum("cost") / sum("kwh"), plain: sum("price") / hours.length };
}

const PRICE_LEVELS = { low: ["ok", "Cheap hour"], middle: ["warn", "Average hour"], high: ["alarm", "Expensive hour"], unknown: ["", "No hourly prices"] };

// Hourly energy prices, what the meter's energy costs at them, and the supplier's own sums.
export class AppliancesEnergyPriceCard extends MeasuredCard {
  getCardSize() {
    return 10;
  }

  setConfig(config) {
    this._loadedAt = 0;
    this._energy = null;
    super.setConfig(config);
  }

  _entities() {
    if (this._config.entities) return this._config.entities;
    const meter = loadCardEntities(findAppliance(this._hass, APPLIANCES.hager));
    return defined({ ...priceEntities(this._hass), power: meter.power, energy_import: meter.energy_import });
  }

  _render() {
    if (!this._hass || !this._config) return;
    const entities = this._entities();
    const now = Date.now();
    if (now - (this._loadedAt ?? 0) >= REFRESH_MS && entities.energy_import && this._hass.callWS) {
      this._loadedAt = now;
      const config = this._config;
      const id = entities.energy_import;
      this._hass.callWS({
        type: "recorder/statistics_during_period", start_time: new Date(now - DAY - HOUR).toISOString(),
        statistic_ids: [id], period: "hour", types: ["change"], units: { energy: "kWh" },
      }).then(
        (rows) => {
          if (config !== this._config) return;
          this._energy = rows[id] ?? [];
          this._signature = null;
          this._render();
        },
        (error) => console.warn("appliance-dashboards: hourly energy not loaded", error),
      );
    }
    const states = Object.fromEntries(Object.entries(entities).map(([key, id]) => [key, this._hass.states[id]]));
    const signature = JSON.stringify([
      Math.floor(now / 60000), this._width, this._hass.themes?.darkMode, this._hass.locale,
      // The prices of tomorrow arrive in the attributes only.
      ...Object.values(states).map((state) => state && [state.state, state.last_updated]),
    ]);
    if (signature === this._signature) return;
    this._signature = signature;
    this._paint(this._html(entities, states, now));
  }

  _html(entities, states, now) {
    const { ref } = this._tools(entities, states);
    const fmt = numberFormat(this._hass);
    const zone = this._hass.config?.time_zone;
    const number = (key) => Number.parseFloat(states[key]?.state);
    const unit = states.buy?.attributes?.unit_of_measurement ?? "PLN/kWh";
    const money = unit.split("/")[0];
    const prices = hourlyPrices([states.buy, states.buy_list], zone);
    const sales = hourlyPrices([states.sell, states.sell_list], zone);
    const outlook = priceOutlook(prices, now, zone);
    const price = finite(number("buy")) ? number("buy") : outlook.current?.price;
    const [lamp, word] = PRICE_LEVELS[outlook.level];
    const clock = (t) => localTime(t, zone).clock;
    const day = (t) => (localTime(t, zone).date === localTime(now, zone).date ? "" : "tomorrow ");
    const rate = Math.max(0, number("power") * kiloFactor(states.power)) * price;
    const stat = (key, name, about, value, small) => `<div${key ? ref(key) : ""}><span>${term(name, about)}</span><b>${value} <small>${small}</small></b></div>`;
    const window = (found) => `${day(found.start)}${clock(found.start)}–${clock(found.end)}`;
    const nowPanel = `<div class="panel">
        <h3>${term("Price now", "price_now")} <span>${outlook.current ? `${clock(outlook.current.start)}–${clock(outlook.current.start + HOUR)}` : ""}</span></h3>
        <div class="hero"${ref("buy")}>${fmt(price, 2)}<small>${escapeHtml(unit)}</small></div>
        <div class="direction">${outlook.next ? `${outlook.next.price > price ? "▲" : outlook.next.price < price ? "▼" : "="} ${fmt(outlook.next.price, 2)} in the next hour` : "&nbsp;"}</div>
        <div class="stats">
          ${stat("", "Mean today", "price_mean", fmt(outlook.mean, 2), escapeHtml(unit))}
          ${entities.power ? stat("power", "Cost rate", "cost_rate", fmt(rate, 2), `${escapeHtml(money)}/h`) : ""}
          ${entities.sell ? stat("sell", "Sale price", "price_sell", fmt(number("sell"), 2), escapeHtml(unit)) : ""}
        </div>
        ${outlook.cheapest ? `<div class="windows">
          <div><i class="lamp ok"></i>${term("Cheapest 3 h ahead", "price_window")}<b>${window(outlook.cheapest)}</b><span>${fmt(outlook.cheapest.price, 2)}</span></div>
          <div><i class="lamp alarm"></i>${term("Dearest 3 h ahead", "price_window")}<b>${window(outlook.dearest)}</b><span>${fmt(outlook.dearest.price, 2)}</span></div></div>` : ""}
      </div>`;

    const inner = (this._width ?? 1000) - 34;
    const wide = Math.max(260, (inner >= 1000 ? (8 * (inner - 132)) / 12 + 84 : inner) - 26);
    const midnight = outlook.day[0]?.start;
    const cost = this._energy && hourlyCost(this._energy.filter(({ start }) => start >= midnight), prices);
    return `<ha-card class="${this._hass.themes?.darkMode ? "dark" : ""}">
        <div class="header"><span class="title">${escapeHtml(this._config.title ?? "Energy price")}</span><span class="model">${escapeHtml(modelOf(this._hass, entities.buy))}</span>
          <span class="chip"><i class="lamp ${lamp}"></i>${term(word, "price_level")}</span></div>
        <div class="panels monitor dense">
          ${nowPanel}
          ${prices.length ? this._priceBars(prices, sales, outlook, now, wide, unit, zone, fmt) : `<div class="panel wide"><div class="note">The price sensor has no list of hourly prices.</div></div>`}
          ${this._sums(states, entities, money, fmt, ref)}
          ${cost?.hours.length ? this._costBars(cost, outlook.day, now, wide, money, unit, zone, fmt) : ""}
        </div>
      </ha-card>`;
  }

  _hourMarks(hours, x, bottom, width, zone) {
    const every = (width < 500 ? 6 : 3) * (hours.length > 30 && width < 700 ? 2 : 1);
    return hours.map(({ start }) => {
      const at = localTime(start, zone);
      return at.minute % (every * 60) ? "" : `<text class="small" x="${x(start).toFixed(1)}" y="${bottom + 16}">${at.clock}</text>`;
    }).join("");
  }

  _priceBars(prices, sales, { current, mean, day }, now, width, unit, zone, fmt) {
    const today = localTime(now, zone).date;
    const hours = prices.filter(({ start }) => localTime(start, zone).date >= today);
    const sell = new Map(sales.map((row) => [row.start, row.price]));
    if (!hours.length) return "";
    const [left, right, top, bottom] = [38, width, 20, 200];
    const values = [...hours.map(({ price }) => price), ...hours.map(({ start }) => sell.get(start)).filter(Number.isFinite)];
    const [lowest, highest] = [Math.min(...hours.map(({ price }) => price)), Math.max(...hours.map(({ price }) => price))];
    const high = Math.max(0.1, ...values) * 1.1;
    const low = Math.min(0, ...values) * 1.1;
    const first = hours[0].start;
    const last = hours.at(-1).start + HOUR;
    const x = (t) => left + ((right - left) * (t - first)) / (last - first);
    const y = (value) => bottom - ((bottom - top) * (value - low)) / (high - low);
    const slot = x(first + HOUR) - left;
    const color = (price) => HEAT_COLORS[Math.min(HEAT_COLORS.length - 1, Math.floor(((price - lowest) / (highest - lowest || 1)) * HEAT_COLORS.length))];
    const bars = hours.map(({ start, price }) => {
      const sold = sell.get(start);
      const date = localTime(start, zone).date === today ? "Today" : "Tomorrow";
      const tip = `${date}, ${localTime(start, zone).clock}–${localTime(start + HOUR, zone).clock}\n${fmt(price, 2)} ${unit}${finite(sold) ? `\nSale ${fmt(sold, 2)}` : ""}`;
      return `<rect x="${(x(start) + 1).toFixed(1)}" y="${Math.min(y(price), y(0)).toFixed(1)}" width="${Math.max(1, slot - 2).toFixed(1)}" height="${Math.max(0.5, Math.abs(y(price) - y(0))).toFixed(1)}" rx="2" fill="${color(price)}"${start + HOUR <= now ? ' opacity="0.45"' : ""}/>
        <rect class="hit" x="${x(start).toFixed(1)}" y="${top}" width="${slot.toFixed(1)}" height="${bottom - top}" data-tip="${escapeHtml(tip)}"/>`;
    });
    const sold = hours.filter(({ start }) => finite(sell.get(start)));
    const line = sold.length > 1 ? `<path class="sale" d="${sold.map(({ start }, n) => `${n && start - sold[n - 1].start === HOUR ? "L" : "M"}${x(start).toFixed(1)},${y(sell.get(start)).toFixed(1)} H${x(start + HOUR).toFixed(1)}`).join(" ")}"/>` : "";
    const tomorrow = hours.find(({ start }) => localTime(start, zone).date !== today);
    return `<div class="panel wide">
        <h3>${term("Hourly prices", "price_hours")} <span>${escapeHtml(unit)}, ${tomorrow ? "today and tomorrow" : "today"}</span></h3>
        <div class="legend"><span>${term("Cheap", "price_color")} ${HEAT_COLORS.map((step) => `<i class="step" style="background:${step}"></i>`).join("")} expensive</span>${line ? `<span><i class="key" style="background:var(--l1)"></i>${term("Sale price", "price_sell")}</span>` : ""}</div>
        <svg viewBox="0 0 ${width} 222" role="img" aria-label="Energy price of each hour">
          ${yAxis(low, high, y, left, right, fmt)}
          ${tomorrow ? `<path class="guide-line" d="M${x(tomorrow.start).toFixed(1)},${top - 14} V${bottom}"/><text class="small" x="${(x(tomorrow.start) + 5).toFixed(1)}" y="${top - 6}">Tomorrow</text>` : ""}
          ${bars.join("")}${line}
          ${finite(mean) ? `<path class="mean" d="M${x(day[0].start).toFixed(1)},${y(mean).toFixed(1)} H${x(day.at(-1).start + HOUR).toFixed(1)}"/>` : ""}
          ${current ? `<path class="now" d="M${x(now).toFixed(1)},${top} V${bottom}"/><text class="small" x="${x(now).toFixed(1)}" y="${top - 6}" text-anchor="${x(now) < left + 16 ? "start" : "middle"}">now</text>` : ""}
          ${this._hourMarks(hours, x, bottom, width, zone)}
        </svg>
        <div class="note">Dashed line: mean of today.${tomorrow ? "" : " The prices of tomorrow usually arrive in the afternoon; some versions of the integration show them only in their JSON sensor."}</div>
      </div>`;
  }

  _costBars({ hours, kwh, cost, paid, plain }, day, now, width, money, unit, zone, fmt) {
    const [left, right, top, bottom] = [38, width, 12, 150];
    const first = day[0].start;
    const last = day.at(-1).start + HOUR;
    const high = Math.max(0.1, ...hours.map((hour) => hour.cost)) * 1.08;
    const low = Math.min(0, ...hours.map((hour) => hour.cost)) * 1.08;
    const x = (t) => left + ((right - left) * (t - first)) / (last - first);
    const y = (value) => bottom - ((bottom - top) * (value - low)) / (high - low);
    const slot = x(first + HOUR) - left;
    const bars = hours.map((hour) => `<rect class="bar import" x="${(x(hour.start) + 1).toFixed(1)}" y="${Math.min(y(hour.cost), y(0)).toFixed(1)}" width="${Math.max(1, slot - 2).toFixed(1)}" height="${Math.max(0.5, Math.abs(y(hour.cost) - y(0))).toFixed(1)}" rx="2"/>
        <rect class="hit" x="${x(hour.start).toFixed(1)}" y="${top}" width="${slot.toFixed(1)}" height="${bottom - top}" data-tip="${escapeHtml(`${localTime(hour.start, zone).clock}–${localTime(hour.start + HOUR, zone).clock}\n${fmt(hour.cost, 2)} ${money}\n${fmt(hour.kwh, 2)} kWh at ${fmt(hour.price, 2)}`)}"/>`);
    const gain = (100 * (plain - paid)) / plain;
    const figure = (name, about, value, small) => `<div><span>${term(name, about)}</span><b>${value} <small>${small}</small></b></div>`;
    return `<div class="panel wide">
        <h3>${term("Cost by hour", "cost_hours")} <span>${escapeHtml(money)}, today, ${fmt(kwh, 1)} kWh in full hours</span></h3>
        <svg viewBox="0 0 ${width} 172" role="img" aria-label="Cost of the energy of each hour today">
          ${yAxis(low, high, y, left, right, fmt)}${bars.join("")}${this._hourMarks(day, x, bottom, width, zone)}
        </svg>
        <div class="stats">
          ${figure("So far today", "cost_today", fmt(cost, 2), escapeHtml(money))}
          ${figure("Mean price paid", "price_paid", fmt(paid, 2), escapeHtml(unit))}
          ${finite(gain) && plain > 0 ? figure("Against even use", "price_gain", `${fmt(Math.abs(gain), 0)} %`, gain >= 0 ? "cheaper" : "dearer") : ""}
        </div>
      </div>`;
  }

  // What the supplier counted; the older integration has the sums only in the attributes of its balance.
  _sums(states, entities, money, fmt, ref) {
    const number = (key) => Number.parseFloat(states[key]?.state);
    const from = (key, attribute) => Math.abs(Number.parseFloat(states[key]?.attributes?.[attribute]));
    const rows = [["day", "Today"], ["month", "This month"], ["year", "This year"]].map(([period, name]) => {
      const pick = (role, attribute) => (finite(number(`${role}_${period}`)) ? Math.abs(number(`${role}_${period}`)) : from(`balance_${period}`, attribute));
      return { period, name, cost: pick("cost", "Buy cost"), energy: pick("energy", "Energy bought"), revenue: pick("revenue", "Sell revenue") };
    }).filter(({ cost }) => finite(cost));
    const sold = rows.some(({ revenue }) => revenue > 0);
    const bills = [["bill", "Bill so far"], ["bill_forecast", "Bill forecast"]].filter(([key]) => finite(number(key)));
    if (!rows.length && !bills.length) return "";
    return `<div class="panel">
        <h3>${term("Supplier's account", "supplier")} <span>${escapeHtml(money)}</span></h3>
        ${rows.length ? `<table><thead><tr><th></th><th>${term("Cost", "supplier_cost")}</th><th>kWh</th><th>${term("Per kWh", "supplier_mean")}</th>${sold ? `<th>${term("Sold", "supplier_sold")}</th>` : ""}</tr></thead>
        <tbody>${rows.map(({ period, name, cost, energy, revenue }) => `<tr><td>${name}</td><td${ref(entities[`cost_${period}`] ? `cost_${period}` : `balance_${period}`)}>${fmt(cost, 2)}</td><td${ref(`energy_${period}`)}>${fmt(energy, 1)}</td><td>${fmt(energy > 0 ? cost / energy : NaN, 2)}</td>${sold ? `<td${ref(`revenue_${period}`)}>${fmt(revenue, 2)}</td>` : ""}</tr>`).join("")}</tbody></table>` : ""}
        ${bills.length ? `<div class="stats">${bills.map(([key, name]) => `<div${ref(key)}><span>${term(name, key)}</span><b>${fmt(number(key), 2)} <small>${escapeHtml(money)}</small></b></div>`).join("")}</div>` : ""}
      </div>`;
  }
}

// --- Air quality -----------------------------------------------------------------------------------------

export const AIR_CARD = "appliances-air-quality-card";
export const AIR_ANALYSIS_CARD = "appliances-air-analysis-card";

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
export class AppliancesAirQualityCard extends MeasuredCard {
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
export class AppliancesAirAnalysisCard extends RecorderCard {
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

export const SUN_CARD = "appliances-sun-card";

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
export class AppliancesSunCard extends MeasuredCard {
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

// --- Floor plans -----------------------------------------------------------------------------------------

export const FLOOR_PLAN_CARD = "appliances-floor-plan-card";

// Paths from Material Design Icons (pictogrammers.com, Apache License 2.0), 24 x 24.
const PLAN_ICONS = {
  light: "M12,2A7,7 0 0,0 5,9C5,11.38 6.19,13.47 8,14.74V17A1,1 0 0,0 9,18H15A1,1 0 0,0 16,17V14.74C17.81,13.47 19,11.38 19,9A7,7 0 0,0 12,2M9,21A1,1 0 0,0 10,22H14A1,1 0 0,0 15,21V20H9V21Z",
  door: "M16,11H18V13H16V11M12,3H19C20.11,3 21,3.89 21,5V19H22V21H2V19H10V5C10,3.89 10.89,3 12,3M12,5V19H19V5H12Z",
  window: "M21 20V2H3V20H1V23H23V20M19 4V11H13V4M5 4H11V11H5M5 20V13H11V20M13 20V13H19V20Z",
  gate: "M9 6V11H7V7H5V11H3V9H1V21H3V19H5V21H7V19H9V21H11V19H13V21H15V19H17V21H19V19H21V21H23V9H21V11H19V7H17V11H15V6H13V11H11V6H9M3 13H5V17H3V13M7 13H9V17H7V13M11 13H13V17H11V13M15 13H17V17H15V13M19 13H21V17H19V13Z",
  motion: "M10,0.2C9,0.2 8.2,1 8.2,2C8.2,3 9,3.8 10,3.8C11,3.8 11.8,3 11.8,2C11.8,1 11,0.2 10,0.2M15.67,1A7.33,7.33 0 0,0 23,8.33V7A6,6 0 0,1 17,1H15.67M18.33,1C18.33,3.58 20.42,5.67 23,5.67V4.33C21.16,4.33 19.67,2.84 19.67,1H18.33M21,1A2,2 0 0,0 23,3V1H21M7.92,4.03C7.75,4.03 7.58,4.06 7.42,4.11L2,5.8V11H3.8V7.33L5.91,6.67L2,22H3.8L6.67,13.89L9,17V22H10.8V15.59L8.31,11.05L9.04,8.18L10.12,10H15V8.2H11.38L9.38,4.87C9.08,4.37 8.54,4.03 7.92,4.03Z",
  smoke: "M12,18A6,6 0 0,0 18,12C18,8.68 15.31,6 12,6C8.68,6 6,8.68 6,12A6,6 0 0,0 12,18M19,3A2,2 0 0,1 21,5V19A2,2 0 0,1 19,21H5C3.89,21 3,20.1 3,19V5C3,3.89 3.89,3 5,3H19M8,12A4,4 0 0,1 12,8A4,4 0 0,1 16,12A4,4 0 0,1 12,16A4,4 0 0,1 8,12Z",
  water: "M12,20A6,6 0 0,1 6,14C6,10 12,3.25 12,3.25C12,3.25 18,10 18,14A6,6 0 0,1 12,20Z",
  mail: "M20,8L12,13L4,8V6L12,11L20,6M20,4H4C2.89,4 2,4.89 2,6V18A2,2 0 0,0 4,20H20A2,2 0 0,0 22,18V6C22,4.89 21.1,4 20,4Z",
  bell: "M21,19V20H3V19L5,17V11C5,7.9 7.03,5.17 10,4.29C10,4.19 10,4.1 10,4A2,2 0 0,1 12,2A2,2 0 0,1 14,4C14,4.1 14,4.19 14,4.29C16.97,5.17 19,7.9 19,11V17L21,19M14,21A2,2 0 0,1 12,23A2,2 0 0,1 10,21",
  other: "M12,1L3,5V11C3,16.55 6.84,21.74 12,23C17.16,21.74 21,16.55 21,11V5M11,7H13V13H11M11,15H13V17H11",
};
// What a sensor on the plan says while it is on and off, and how loud: an open window is no alarm.
const SENSOR_TYPES = {
  door: { on: "Open", off: "Closed", tone: "open" }, window: { on: "Open", off: "Closed", tone: "open" }, gate: { on: "Open", off: "Closed", tone: "open" },
  motion: { on: "Motion", off: "No motion", tone: "motion" }, smoke: { on: "Smoke", off: "No smoke", tone: "alarm" }, water: { on: "Leak", off: "Dry", tone: "alarm" },
  mail: { on: "Mail", off: "Empty", tone: "motion" }, bell: { on: "Ringing", off: "Quiet", tone: "motion" }, other: { on: "On", off: "Off", tone: "motion" },
};
const SENSOR_CLASSES = {
  door: "door", window: "window", opening: "door", garage_door: "gate", motion: "motion", occupancy: "motion", presence: "motion", moving: "motion",
  smoke: "smoke", gas: "smoke", carbon_monoxide: "smoke", heat: "smoke", moisture: "water", tamper: "other", vibration: "other", safety: "other", problem: "other",
};
// By name where there is no device class. CT_ and, in front, M_ are the contacts and motion sensors of a Grenton project; some words are Polish.
const SENSOR_WORDS = [
  ["mail", "mailbox|skrzynka"], ["bell", "doorbell|dzwonek"], ["window", "window|okno"], ["gate", "gate|wicket|brama|furtka"], ["door", "door|hatch|ct|contact|drzwi|kontaktron"],
  ["smoke", "smoke|fire|gas|dym|czad"], ["water", "leak|flood|zalanie"], ["motion", "motion|pir|presence|occupancy|ruch|czujka"],
].map(([type, list]) => [type, words(list)]);
const sensorType = (attributes, text) => SENSOR_CLASSES[attributes.device_class] ?? (/^(grenton_)?m_/.test(text) ? "motion" : undefined) ?? SENSOR_WORDS.find(([, pattern]) => pattern.test(text))?.[0] ?? "other";

const numbers = (list) => (Array.isArray(list) ? list.flat(2).map(Number) : []);
// Corners or line ends, given as one list of numbers or as a list of pairs.
const pairs = (list) => {
  const flat = numbers(list);
  return flat.length % 2 || !finite(...flat) ? [] : Array.from({ length: flat.length / 2 }, (_, n) => [flat[2 * n], flat[2 * n + 1]]);
};

// Ray casting: is a point in the polygon?
export const inPolygon = ([x, y], corners) => corners.reduce((inside, [ax, ay], n) => {
  const [bx, by] = corners[(n + corners.length - 1) % corners.length];
  return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !inside : inside;
}, false);

const toEdge = ([x, y], corners) => Math.min(...corners.map(([ax, ay], n) => {
  const [bx, by] = corners[(n + 1) % corners.length];
  const along = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
  return Math.hypot(x - ax - along * (bx - ax), y - ay - along * (by - ay));
}));

const boxOf = (points) => {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
};

// The point of a room farthest from its walls: the middle of an L-shaped room may lie outside of it.
export function roomMiddle(corners) {
  const { left, right, top, bottom } = boxOf(corners);
  const middle = [(left + right) / 2, (top + bottom) / 2];
  let best = { at: middle, free: -1 };
  for (let n = 1; n < 24; n += 1) {
    for (let k = 1; k < 24; k += 1) {
      const at = [left + ((right - left) * n) / 24, top + ((bottom - top) * k) / 24];
      if (!inPolygon(at, corners)) continue;
      // In a long room every point of the middle line is as free: take the one nearest to the centre.
      const free = toEdge(at, corners) - 0.05 * Math.hypot(at[0] - middle[0], at[1] - middle[1]);
      if (free > best.free) best = { at, free };
    }
  }
  return best.at;
}

// Places for some marks in a room, in rows around its middle; closer together when the room is small.
export function spreadInRoom(corners, count, gap) {
  const [cx, cy] = roomMiddle(corners);
  const box = boxOf(corners);
  for (let step = gap; step > gap / 6; step *= 0.85) {
    const options = [];
    for (const shift of count % 2 ? [0, 0.5] : [0.5, 0]) {
      const free = [];
      for (let y = cy - Math.ceil((cy - box.top) / step) * step; y <= box.bottom; y += step) {
        for (let x = cx + (shift - Math.ceil((cx - box.left) / step) - 1) * step; x <= box.right; x += step) {
          if (inPolygon([x, y], corners) && toEdge([x, y], corners) >= step * 0.45) free.push([x, y]);
        }
      }
      if (free.length < count) continue;
      // Wide rows look calmer than tall ones.
      const far = ([x, y]) => Math.hypot(x - cx, 1.4 * (y - cy));
      const chosen = free.sort((a, b) => far(a) - far(b)).slice(0, count);
      options.push({ chosen, size: far(chosen.at(-1)) });
    }
    if (options.length) return options.sort((a, b) => a.size - b.size)[0].chosen.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  }
  return Array.from({ length: count }, () => [cx, cy]);
}

// One floor of the configuration made ready to draw: { name, rooms, outline, windows, doors, items, drawn }.
// An item is placed by a room name, a point [x, y], a line [x1, y1, x2, y2], or { at | room, name, type, invert }.
export function planFloor(floor, mode) {
  const rooms = Object.entries(floor?.rooms ?? {}).map(([name, corners]) => ({ name, corners: pairs(corners) })).filter(({ corners }) => corners.length > 2);
  const line = (list) => (Array.isArray(list) ? list : []).map(pairs).filter((points) => points.length === 2);
  const image = floor?.image && numbers(floor.size).length === 2 && finite(...numbers(floor.size)) ? { url: String(floor.image), size: numbers(floor.size) } : null;
  const items = Object.entries(floor?.[mode] ?? {}).filter(([, place]) => place !== null && place !== false).map(([entity, place]) => {
    const own = typeof place === "object" && !Array.isArray(place) ? place : Array.isArray(place) ? { at: place } : { room: typeof place === "string" ? place : undefined };
    const points = pairs(own.at);
    const room = rooms.find(({ name }) => name === own.room);
    return { entity, name: own.name, type: own.type, invert: Boolean(own.invert), room: own.room, points: points.length === 1 || points.length === 2 ? points : [], corners: room?.corners };
  });
  return { name: floor?.name ?? "", north: Number(floor?.north), rooms, image, outline: pairs(floor?.outline), windows: line(floor?.windows), doors: line(floor?.doors), items, drawn: Boolean(rooms.length || image) };
}

// The status lines of an alarm, by entity ID: a name or { name, level: alarm | warning | info }.
export function alarmStatus(hass, config) {
  return Object.entries(config ?? {}).filter(([, own]) => own !== null).map(([entity, own]) => {
    const { name, level } = typeof own === "object" ? own : { name: typeof own === "string" ? own : undefined };
    const text = `${entity.split(".")[1]}_${plain(name)}`;
    const guess = /(^|_)(armed|arm|uzbrojony|uzbrojenie)(_|$)/.test(text) ? "info" : /(^|_)(fault|trouble|battery|tamper|awaria|sabotaz)(_|$)/.test(text) ? "warning" : "alarm";
    const state = hass.states[entity];
    return { entity, name: name ?? state?.attributes?.friendly_name ?? entity, level: ["alarm", "warning", "info"].includes(level) ? level : guess, known: Boolean(state) && !OFFLINE.includes(state.state), on: state?.state === "on" };
  });
}

const OFFLINE = ["unavailable", "unknown"];
const TONES = { open: "var(--warn)", motion: "var(--l1)", alarm: "var(--bad)" };

const PLAN_STYLE = `
  .plan .walls { fill: color-mix(in srgb, var(--primary-text-color) 55%, var(--card-background-color, #fff)); }
  .plan .room { fill: var(--card-background-color, #fff); stroke: var(--line); }
  .plan .room.on { fill: color-mix(in srgb, #f2a600 22%, var(--card-background-color, #fff)); }
  .plan .room.open { fill: color-mix(in srgb, var(--warn) 16%, var(--card-background-color, #fff)); }
  .plan .room.motion { fill: color-mix(in srgb, var(--l1) 16%, var(--card-background-color, #fff)); }
  .plan .room.alarm { fill: color-mix(in srgb, var(--bad) 28%, var(--card-background-color, #fff)); }
  .plan line { stroke-linecap: butt; } .plan .glass { stroke: #8fc1e6; } .plan .leaf { stroke: var(--card-background-color, #fff); }
  .plan .watch { stroke: var(--good); } .plan .mark circle { fill: var(--secondary-background-color, #eee); stroke: var(--muted); }
  .plan .mark path, .plan .mark .sign { fill: var(--muted); } .plan .mark.lit path { fill: #fff; } .plan .mark.gone { opacity: 0.45; } .plan .mark.gone circle { stroke-dasharray: 3 3; }
  .plan .mark .touch { fill: transparent; stroke: none; }
  .plan .mark:focus-visible { outline: none; } .plan .mark:focus-visible circle { stroke: var(--primary-text-color); stroke-width: 3; }
  .plan text { fill: var(--muted); paint-order: stroke; stroke: var(--card-background-color, #fff); stroke-linejoin: round; pointer-events: none; }
  .north { display: inline-block; width: 14px; height: 14px; vertical-align: -2px; margin-right: 3px; } .north path { fill: var(--bad); }
  .check b { text-align: right; }
  .lines { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 270px), 1fr)); gap: 0 28px; }
  .lines .check:first-of-type { border-top: 1px solid var(--line); padding-top: 7px; }
  .places { display: flex; flex-wrap: wrap; gap: 8px; }
  .place { display: inline-flex; align-items: center; gap: 7px; border: 1px solid var(--line); border-radius: 4px; padding: 6px 10px; font-size: 13px; cursor: pointer; }
  .place small { color: var(--muted); } .place.gone { opacity: 0.5; }
  .place .lamp { width: 10px; height: 10px; }
`;

// The state of a light or sensor on a plan, its tone and its words.
function readPlanItem(hass, mode, item) {
  const state = hass.states[item.entity];
  const attributes = state?.attributes ?? {};
  const name = item.name ?? attributes.friendly_name ?? item.entity;
  const known = Boolean(state) && !OFFLINE.includes(state.state);
  const since = Date.parse(state?.last_changed);
  if (mode === "lights") {
    const on = known && state.state === "on";
    const level = on && Number.isFinite(attributes.brightness) ? Math.round(attributes.brightness / 2.55) : NaN;
    const rgb = on && Array.isArray(attributes.rgb_color) && finite(...attributes.rgb_color) ? `rgb(${attributes.rgb_color.join(",")})` : null;
    return { ...item, name, known, found: Boolean(state), since, state: on, level, type: "light", tone: on ? "on" : "", color: on ? rgb ?? "#f2a600" : null, word: !state ? "Not found" : !known ? "Not available" : on ? (Number.isFinite(level) ? `On, ${level} %` : "On") : "Off" };
  }
  const type = SENSOR_TYPES[item.type] ? item.type : sensorType(attributes, `${item.entity.split(".")[1]}_${plain(name)}`);
  const on = known && (state.state === "on") !== item.invert;
  const { tone } = SENSOR_TYPES[type];
  return { ...item, name, known, found: Boolean(state), since, state: on, type, tone: on ? tone : "", color: on ? TONES[tone] : null, word: !state ? "Not found" : !known ? "Not available" : SENSOR_TYPES[type][on ? "on" : "off"] };
}

// All lights, or all sensors of the alarm, on the plans of the floors. Everything private comes from the configuration.
export class AppliancesFloorPlanCard extends MeasuredCard {
  get _style() {
    return ENERGY_STYLE + PLAN_STYLE;
  }

  getCardSize() {
    return 14;
  }

  get _mode() {
    return this._config.mode === "sensors" ? "sensors" : "lights";
  }

  _listen() {
    // Before the listeners that open the details of an entity.
    this.shadowRoot.addEventListener("click", (event) => {
      const entity = event.target.closest?.("[data-toggle]")?.dataset.toggle;
      if (!entity) return;
      event.stopImmediatePropagation();
      this._hass.callService("homeassistant", "toggle", { entity_id: entity });
    });
    this.shadowRoot.addEventListener("keydown", (event) => {
      const button = event.key === "Enter" || event.key === " " ? event.target.closest?.('[role="button"]') : null;
      if (!button) return;
      event.preventDefault();
      button.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    });
    super._listen();
  }

  _render() {
    if (!this._hass || !this._config) return;
    const floors = (Array.isArray(this._config.floors) ? this._config.floors : []).map((floor) => planFloor(floor, this._mode));
    const ready = floors.map((floor) => ({ ...floor, items: floor.items.map((item) => readPlanItem(this._hass, this._mode, item)) }));
    const status = this._mode === "sensors" ? alarmStatus(this._hass, this._config.status) : [];
    const minute = this._mode === "sensors" ? Math.floor(Date.now() / 60000) : 0;
    const signature = JSON.stringify([ready.map(({ items }) => items.map(({ state, known, level, color, since }) => [state, known, level, color, since])), status, minute, this._width, this._hass.themes?.darkMode, this._hass.locale]);
    if (signature === this._signature) return;
    this._signature = signature;
    this._paint(this._html(ready, status, Date.now()));
  }

  _html(floors, status, now) {
    const lights = this._mode === "lights";
    const items = floors.flatMap((floor) => floor.items.map((item) => ({ ...item, floor: floor.name })));
    const shell = (chip, content) => `<ha-card class="${this._hass.themes?.darkMode ? "dark" : ""}">
        <div class="header"><span class="title">${escapeHtml(this._config.title ?? (lights ? "Lights" : "Alarm sensors"))}</span><span class="model"></span>${chip}</div>${content}</ha-card>`;
    if (!items.length) return shell("", `<div class="note">Add floors with ${lights ? "lights" : "sensors"} to floor_plan in the dashboard configuration.</div>`);
    const active = items.filter((item) => item.state);
    const count = (tone) => active.filter((item) => item.tone === tone).length;
    const missing = items.filter((item) => !item.found);
    const away = items.filter((item) => item.found && !item.known);
    const raised = [...status.filter((line) => line.on && line.level === "alarm").map((line) => line.name), ...active.filter((item) => item.tone === "alarm").map((item) => item.name)];
    const chip = (color, text) => `<span class="chip"><i class="lamp" style="background:${color}"></i>${escapeHtml(text)}</span>`;
    const head = lights
      ? chip(active.length ? "#f2a600" : "var(--muted)", active.length ? `${active.length} of ${items.length} on` : "All off")
      : raised.length ? chip("var(--bad)", raised.join(", ")) : chip(count("open") ? "var(--warn)" : "var(--good)", count("open") ? `${count("open")} open` : "All closed");
    const inner = (this._width ?? 1000) - 34;
    const drawn = floors.filter((floor) => floor.drawn).length;
    const half = inner >= 1000 && drawn > 1;
    const width = half ? (inner - 12) / 2 - 26 : Math.max(240, inner - 26);
    const key = (color, text) => `<span><i class="key" style="background:${color};border-radius:50%"></i>${text}</span>`;
    const legend = lights ? "" : `<div class="legend" style="margin-bottom:10px">${key("var(--good)", "Closed")}${key("var(--warn)", "Open")}${key("var(--l1)", "Motion")}${key("var(--bad)", "Alarm")}</div>`;
    const notes = [
      missing.length && `Not found in Home Assistant: ${missing.map((item) => item.entity).join(", ")}.`,
      away.length && `Not available: ${away.map((item) => item.name).join(", ")}.`,
    ].filter(Boolean);
    return shell(head, `${this._status(status)}${legend}
        <div class="panels monitor">
          ${floors.filter((floor) => floor.items.length || floor.drawn).map((floor) => this._floor(floor, width, half ? "half" : "full")).join("")}
          ${this._list(active, items, now)}
        </div>${notes.map((note) => `<div class="note">${escapeHtml(note)}</div>`).join("")}`);
  }

  _status(status) {
    if (!status.length) return "";
    const color = { alarm: "var(--bad)", warning: "var(--warn)", info: "var(--l1)" };
    return `<div class="places" style="margin-bottom:12px">${status.map(({ entity, name, level, known, on }) => `<span class="place${known ? "" : " gone"}" data-entity="${escapeHtml(entity)}"><i class="lamp" style="background:${on ? color[level] : known && level !== "info" ? "var(--good)" : "var(--muted)"}"></i>${escapeHtml(name)} <small>${!known ? "–" : on ? (level === "alarm" ? "Alarm" : "Yes") : level === "alarm" ? "OK" : "No"}</small></span>`).join("")}</div>`;
  }

  // Lights can be switched with a tap on request; everything else opens its details.
  _action(item) {
    const toggles = this._mode === "lights" && this._config.tap === "toggle" && item.known;
    return `${toggles ? "data-toggle" : "data-entity"}="${escapeHtml(item.entity)}"`;
  }

  _floor(floor, width, cls) {
    const on = floor.items.filter((item) => item.state).length;
    const about = this._mode === "lights" ? `${on} of ${floor.items.length} on` : `${floor.items.length} sensors, ${on} active`;
    const places = [];
    const loose = [];
    let drawing = "";
    if (floor.drawn) {
      const given = floor.items.flatMap((item) => item.points);
      const { left, right, top, bottom } = boxOf([
        ...floor.rooms.flatMap((room) => room.corners), ...floor.outline, ...given,
        ...(floor.image ? [[0, 0], floor.image.size] : []),
      ]);
      // The margin is the radius of a mark, so that one at the edge is whole.
      const px = Math.max(right - left, 1) / Math.max(1, width - 32);
      const [x0, y0, w, h] = [left - 16 * px, top - 16 * px, right - left + 32 * px, bottom - top + 32 * px];
      const radius = (width < 480 ? 10 : 12) * px;
      const byRoom = new Map();
      for (const item of floor.items) {
        if (item.points.length) places.push({ ...item, at: item.points.length === 2 ? [(item.points[0][0] + item.points[1][0]) / 2, (item.points[0][1] + item.points[1][1]) / 2] : item.points[0] });
        else if (item.corners) byRoom.set(item.corners, [...(byRoom.get(item.corners) ?? []), item]);
        else loose.push(item);
      }
      for (const [corners, list] of byRoom) spreadInRoom(corners, list.length, 2.5 * radius).forEach((at, n) => places.push({ ...list[n], at }));
      drawing = this._drawing(floor, places, { x0, y0, w, h, px, radius });
    } else loose.push(...floor.items);
    return `<div class="panel ${floor.drawn ? cls : "full"}"><h3><i class="plain">${escapeHtml(floor.name)}</i> <span>${this._north(floor)}${about}</span></h3>${drawing}
        ${loose.length ? `<div class="places"${floor.drawn ? ' style="margin-top:12px"' : ""}>${loose.map((item) => `<span class="place${item.known ? "" : " gone"}" ${this._action(item)} role="button" tabindex="0"><i class="lamp" style="background:${item.color ?? (this._quiet(item) ? "var(--good)" : "var(--muted)")}"></i>${escapeHtml(item.name)} <small>${item.word}</small></span>`).join("")}</div>` : ""}</div>`;
  }

  _north({ north, drawn }) {
    return drawn && Number.isFinite(north) ? `<svg class="north" viewBox="-12 -12 24 24" role="img" aria-label="North arrow"><path transform="rotate(${north})" d="M0,-11 L6,8 L0,4 L-6,8 Z"/></svg>N, ` : "";
  }

  // A closed door or window is worth a green light, no motion is not.
  _quiet(item) {
    return item.known && !item.state && this._mode === "sensors" && SENSOR_TYPES[item.type].tone === "open";
  }

  _drawing(floor, places, { x0, y0, w, h, px, radius }) {
    const text = (points) => points.map((point) => point.map((value) => value.toFixed(1)).join(",")).join(" ");
    const ends = ([[x1, y1], [x2, y2]]) => `x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"`;
    const order = ["on", "motion", "open", "alarm"];
    const tone = (room) => places.filter((item) => item.tone && (item.room ? item.room === room.name : item.points.length !== 2 && inPolygon(item.at, room.corners)))
      .map((item) => item.tone).sort((a, b) => order.indexOf(b) - order.indexOf(a))[0] ?? "";
    // A name goes above the marks of its room or below them, and is left out where it would cover something.
    const taken = places.filter((item) => item.points.length !== 2).map(({ at: [x, y] }) => ({ left: x - radius, right: x + radius, top: y - radius, bottom: y + radius }));
    const label = (room) => {
      const box = boxOf(room.corners);
      const size = 10.5 * px;
      const letter = size * 0.56;
      const [x, middle] = roomMiddle(room.corners);
      const fits = Math.floor((box.right - box.left + 4 * px) / letter);
      const name = room.name.length > fits ? `${room.name.slice(0, fits - 1)}…` : room.name;
      if (name.length < Math.min(5, room.name.length)) return "";
      const half = (name.length * letter) / 2;
      const inside = places.filter((item) => item.points.length !== 2 && inPolygon(item.at, room.corners) && Math.abs(item.at[0] - x) < half + radius).map((item) => item.at[1]);
      const options = inside.length ? [Math.min(...inside) - radius - 4 * px, Math.max(...inside) + radius + size] : [middle + size / 3];
      const y = options.find((base) => {
        const area = { left: x - half, right: x + half, top: base - size * 0.75, bottom: base + size * 0.15 };
        if (area.top < box.top - px || area.bottom > box.bottom + px || taken.some((other) => area.left < other.right && area.right > other.left && area.top < other.bottom && area.bottom > other.top)) return false;
        return taken.push(area);
      });
      return y === undefined ? "" : `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" style="font-size:${size.toFixed(1)}px;stroke-width:${(3 * px).toFixed(1)}px">${escapeHtml(name)}</text>`;
    };
    const mark = (item) => {
      const [x, y] = item.at;
      const where = [item.room, item.word].filter(Boolean).join(": ");
      const tip = `data-tip="${escapeHtml(`${item.name}\n${where}`)}"`;
      const open = `${this._action(item)} ${tip} role="button" tabindex="0" aria-label="${escapeHtml(`${item.name}, ${item.word}`)}"`;
      if (item.points.length === 2) {
        return `<g class="mark${item.known ? "" : " gone"}" ${open}><line class="watch" ${ends(item.points)} style="stroke-width:${((item.state ? 7 : 5) * px).toFixed(1)}px${item.color ? `;stroke:${item.color}` : item.known ? "" : ";stroke:var(--muted)"}"/>
            <circle class="touch" cx="${x}" cy="${y}" r="${(14 * px).toFixed(1)}"/></g>`;
      }
      const scale = (radius * 1.25) / 24;
      const style = item.color ? ` style="fill:${item.color};stroke:${item.color}"` : this._quiet(item) ? ' style="stroke:var(--good)"' : "";
      return `<g class="mark${item.state ? " lit" : ""}${item.known ? "" : " gone"}" ${open} transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><circle r="${radius.toFixed(1)}" stroke-width="${(1.5 * px).toFixed(1)}"${style}/>
          <path transform="scale(${scale.toFixed(3)}) translate(-12 -12)" d="${PLAN_ICONS[item.type] ?? PLAN_ICONS.other}"/></g>`;
    };
    return `<svg class="plan" viewBox="${[x0, y0, w, h].map((value) => value.toFixed(1)).join(" ")}" role="group" aria-label="${escapeHtml(`Plan: ${floor.name}`)}">
        ${floor.image ? `<image href="${escapeHtml(floor.image.url)}" x="0" y="0" width="${floor.image.size[0]}" height="${floor.image.size[1]}"/>` : ""}
        ${floor.outline.length > 2 ? `<polygon class="walls" points="${text(floor.outline)}"/>` : ""}
        ${floor.rooms.map((room) => `<polygon class="room ${tone(room)}" points="${text(room.corners)}" stroke-width="${px.toFixed(1)}"${floor.image ? ' style="fill-opacity:0.35"' : ""}/>`).join("")}
        ${floor.doors.map((points) => `<line class="leaf" ${ends(points)} style="stroke-width:${(5 * px).toFixed(1)}px"/>`).join("")}${floor.windows.map((points) => `<line class="glass" ${ends(points)} style="stroke-width:${(5 * px).toFixed(1)}px"/>`).join("")}
        ${places.filter((item) => item.points.length === 2).map(mark).join("")}${floor.image ? "" : floor.rooms.map(label).join("")}${places.filter((item) => item.points.length !== 2).map(mark).join("")}</svg>`;
  }

  // What is on or open now; for sensors also what changed last.
  _list(active, items, now) {
    const time = (since) => {
      if (!Number.isFinite(since)) return "";
      const minutes = Math.max(0, Math.round((now - since) / 60000));
      return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min` : minutes < 1440 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${Math.floor(minutes / 1440)} d`;
    };
    const line = (item, ago) => `<div class="check" ${this._action({ ...item, known: false })}><i class="lamp" style="background:${item.color ?? (this._quiet(item) ? "var(--good)" : "var(--muted)")}"></i><span>${escapeHtml(item.name)}</span><b>${item.word}</b>
        <small>${escapeHtml([item.room, item.floor].filter(Boolean).join(", "))}</small><small class="state">${time(item.since)}${ago && time(item.since) !== "just now" && time(item.since) ? " ago" : ""}</small></div>`;
    const recent = [...items].filter((item) => item.known && Number.isFinite(item.since)).sort((a, b) => b.since - a.since);
    if (this._mode === "lights") {
      return active.length ? `<div class="panel full"><h3>${term("On now", "plan_on")} <span>longest first</span></h3><div class="lines">${[...active].sort((a, b) => a.since - b.since).map((item) => line(item, false)).join("")}</div></div>` : "";
    }
    const open = active.filter((item) => item.tone !== "motion");
    return `<div class="panel half"><h3>Open now <span>${open.length || ""}</span></h3>${open.length ? open.sort((a, b) => a.since - b.since).map((item) => line(item, false)).join("") : '<div class="note">Everything is closed.</div>'}</div>
      <div class="panel half"><h3>${term("Last changes", "plan_changes")}</h3>${recent.slice(0, 10).map((item) => line(item, true)).join("")}</div>`;
  }
}

// --- How often lights and sensors are on -----------------------------------------------------------------

export const ACTIVITY_CARD = "appliances-activity-card";

const ACTIVITY_DAYS = 7;
const HALF_HOUR = 30 * 60000;
// Busy motion sensors have long histories: they are read a few at a time.
const ACTIVITY_BATCH = 15;

// How often and how long something was on, in all and by the hour of the day. samples: [{ t, on }] in order, on is null while unknown.
// known is the time with a known state (ms), by hour too, so that averages do not count gaps.
export function activityOf(samples, from, to, hourOf) {
  const empty = () => new Array(24).fill(0);
  const result = { starts: 0, time: 0, known: 0, hourStarts: empty(), hourTime: empty(), hourKnown: empty() };
  samples.forEach(({ t, on }, n) => {
    const start = Math.max(t, from);
    const end = Math.min(samples[n + 1]?.t ?? to, to);
    if (on && t >= from && t < to && samples[n - 1]?.on === false) {
      result.starts += 1;
      result.hourStarts[hourOf(t)] += 1;
    }
    if (on === null) return;
    // Half hours, because some time zones are half an hour off.
    for (let at = start; at < end;) {
      const next = Math.min(end, (Math.floor(at / HALF_HOUR) + 1) * HALF_HOUR);
      const hour = hourOf(at);
      result.known += next - at;
      result.hourKnown[hour] += next - at;
      if (on) {
        result.time += next - at;
        result.hourTime[hour] += next - at;
      }
      at = next;
    }
  });
  return result;
}

const duration = (minutes) => (minutes < 1 && minutes > 0 ? "under 1 min" : minutes < 60 ? `${Math.round(minutes)} min` : `${Math.floor(Math.round(minutes) / 60)} h ${Math.round(minutes) % 60} min`);

const ACTIVITY_GROUPS = {
  lights: { title: "Lights in use", color: "#f2a600", often: "Switched on", long: "On", many: "lights on at once" },
  open: { title: "Doors and windows", color: "var(--warn)", often: "Opened", long: "Open", many: "open at once" },
  motion: { title: "Motion", color: "var(--l1)", often: "Detected", long: "Active", many: "active at once" },
  other: { title: "Other", color: "var(--l1)", often: "Turned on", long: "On", many: "on at once" },
};
const activityGroup = (mode, type) => (mode === "lights" ? "lights" : type === "motion" ? "motion" : SENSOR_TYPES[type].tone === "open" ? "open" : "other");

const ACTIVITY_STYLE = `
  .picks { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 10px; }
  .picks > span { font-size: 11px; color: var(--muted); min-width: 52px; }
  .picks button, .more { font: inherit; font-size: 0.85em; border: 1px solid var(--line); border-radius: 4px; padding: 4px 10px; cursor: pointer; background: none; color: inherit; }
  .picks button[aria-pressed="true"] { background: var(--l1); border-color: var(--l1); color: #fff; }
  .use { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 3px 10px; width: 100%; padding: 6px; border: 0; border-radius: 4px; background: none;
    font: inherit; font-size: 13px; color: inherit; text-align: left; cursor: pointer; }
  .use[aria-pressed="true"] { background: var(--secondary-background-color); } .use b { font-weight: 500; white-space: nowrap; }
  .use span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .use small { color: var(--muted); }
  .use .bar { grid-column: 1 / -1; height: 6px; border-radius: 3px; background: var(--secondary-background-color); overflow: hidden; } .use .bar i { display: block; height: 100%; border-radius: 3px; }
  .use[aria-pressed="true"] .bar { background: var(--line); }
  button:focus-visible { outline: 2px solid var(--l1); outline-offset: 2px; } .more { margin-top: 10px; }
`;

// How often and how long the lights or sensors of the floor plans were on in the last days: by the hour of the day, and each one.
export class AppliancesActivityCard extends RecorderCard {
  get _style() {
    return ENERGY_STYLE + ACTIVITY_STYLE;
  }

  getCardSize() {
    return 8;
  }

  setConfig(config) {
    this._read = {};
    super.setConfig(config);
  }

  get _mode() {
    return this._config.mode === "sensors" ? "sensors" : "lights";
  }

  get _view() {
    return [this._group, this._measure, this._item, this._all, this._failed];
  }

  _entities() {
    const floors = (Array.isArray(this._config.floors) ? this._config.floors : []).map((floor) => planFloor(floor, this._mode));
    return floors.flatMap((floor) => floor.items.map((item) => {
      const { entity, name, room, invert, type, found } = readPlanItem(this._hass, this._mode, item);
      return { entity, name, invert, found, place: [room, floor.name].filter(Boolean).join(", "), group: activityGroup(this._mode, type) };
    })).filter((item) => item.found);
  }

  _groups(items) {
    const groups = Object.keys(ACTIVITY_GROUPS).filter((group) => items.some((item) => item.group === group));
    return { groups, group: groups.includes(this._group) ? this._group : groups[0] };
  }

  _listen() {
    super._listen();
    this.shadowRoot.addEventListener("click", (event) => {
      const button = event.target.closest?.("button[data-pick]");
      if (!button) return;
      const { pick, value } = button.dataset;
      if (pick === "group") {
        this._group = value;
        this._item = null;
        this._all = false;
        // Each group is read when it is first looked at.
        if (!this._read[value]) this._loadedAt = 0;
      } else if (pick === "measure") this._measure = value;
      else if (pick === "all") this._all = !this._all;
      else this._item = this._item === value ? null : value;
      this._render();
      [...this.shadowRoot.querySelectorAll("button[data-pick]")].find((other) => other.dataset.pick === pick && other.dataset.value === value)?.focus();
    });
  }

  async _load() {
    const items = this._entities();
    const { group } = this._groups(items);
    if (!group) return;
    const config = this._config;
    const now = Date.now();
    const oldest = now - ACTIVITY_DAYS * DAY;
    const before = this._read[group];
    const samples = { ...before?.samples };
    const wanted = items.filter((item) => item.group === group);
    const read = async (list, from) => {
      for (let n = 0; n < list.length; n += ACTIVITY_BATCH) {
        const batch = list.slice(n, n + ACTIVITY_BATCH);
        const rows = await this._hass.callWS({
          type: "history/history_during_period", start_time: new Date(from).toISOString(), end_time: new Date(now).toISOString(),
          entity_ids: [...new Set(batch.map((item) => item.entity))],
          include_start_time_state: true, significant_changes_only: false, minimal_response: true, no_attributes: true,
        });
        for (const { entity, invert } of batch) {
          const known = [...(samples[entity] ?? [])];
          for (const row of rows[entity] ?? []) {
            const t = (row.lc ?? row.lu) * 1000;
            const on = OFFLINE.includes(row.s) ? null : (row.s === "on") !== invert;
            if (known.length && (t <= known.at(-1).t || known.at(-1).on === on)) continue;
            known.push({ t, on });
          }
          while (known.length > 1 && known[1].t <= oldest) known.shift();
          samples[entity] = known;
        }
      }
    };
    this._failed = group;
    // Only what is new since the last time; a minute more, because the recorder writes with a delay.
    await read(wanted.filter((item) => before?.samples[item.entity]), (before?.to ?? oldest) - 60000);
    await read(wanted.filter((item) => !before?.samples[item.entity]), oldest);
    this._failed = null;
    if (config === this._config) this._read[group] = { samples, to: now };
  }

  _html(items) {
    const { groups, group } = this._groups(items);
    const shell = (content) => `<ha-card class="${this._hass.themes?.darkMode ? "dark" : ""}">
        <div class="header"><span class="title">${escapeHtml(this._config.title ?? "How often")}</span><span class="model">last ${ACTIVITY_DAYS} days</span></div>${content}</ha-card>`;
    if (!group) return shell('<div class="note">None of these entities are in Home Assistant.</div>');
    const { color, often, long, many } = ACTIVITY_GROUPS[group];
    const measure = this._measure === "long" ? "long" : "often";
    const button = (pick, value, text, pressed) => `<button data-pick="${pick}" data-value="${value}" aria-pressed="${pressed}">${text}</button>`;
    const picks = `${groups.length > 1 ? `<div class="picks"><span>Show</span>${groups.map((key) => button("group", key, ACTIVITY_GROUPS[key].title, key === group)).join("")}</div>` : ""}
        <div class="picks"><span>Measure</span>${button("measure", "often", "How often", measure === "often")}${button("measure", "long", "How long", measure === "long")}</div>`;
    const history = this._read[group];
    if (!history) return shell(`${picks}<div class="note">${this._data && this._failed === group ? "The history could not be read. The card needs the Home Assistant recorder and tries again in 5 minutes." : "Loading history…"}</div>`);

    const zone = this._hass.locale?.time_zone === "server" ? this._hass.config?.time_zone : undefined;
    const hours = new Map();
    const hourOf = (t) => {
      const slot = Math.floor(t / HALF_HOUR);
      if (!hours.has(slot)) hours.set(slot, Math.floor(localTime(slot * HALF_HOUR, zone).minute / 60));
      return hours.get(slot);
    };
    const fmt = numberFormat(this._hass);
    const from = history.to - ACTIVITY_DAYS * DAY;
    const all = items.filter((item) => item.group === group).map((item) => {
      const use = activityOf(history.samples[item.entity] ?? [], from, history.to, hourOf);
      const perDay = (value) => (use.known ? (value * DAY) / use.known : 0);
      return { ...item, use, often: perDay(use.starts), long: perDay(use.time) / 60000 };
    });
    const known = all.filter((item) => item.use.known);
    if (!known.length) return shell(`${picks}<div class="note">No history yet.</div>`);
    const days = Math.max(...known.map((item) => item.use.known)) / DAY;
    const used = known.filter((item) => item[measure] > 0).sort((a, b) => b[measure] - a[measure] || a.name.localeCompare(b.name));
    const idle = known.filter((item) => !(item.use.starts || item.use.time));
    const chosen = known.find((item) => item.entity === this._item);
    const value = (item) => (measure === "often" ? `${fmt(item.often, item.often < 10 ? 1 : 0)} a day` : `${duration(item.long)} a day`);
    const most = used[0]?.[measure] || 1;
    const shown = this._all ? used : used.slice(0, 12);
    const rows = shown.map((item) => `<button class="use" data-pick="item" data-value="${escapeHtml(item.entity)}" aria-pressed="${item === chosen}"><span>${escapeHtml(item.name)} <small>${escapeHtml(item.place)}</small></span><b>${value(item)}</b>
        <span class="bar"><i style="width:${Math.max(1, (100 * item[measure]) / most).toFixed(1)}%;background:${color}"></i></span></button>`).join("");
    const inner = (this._width ?? 1000) - 34;
    const width = inner >= 1000 ? (inner - 12) / 2 - 26 : Math.max(240, inner - 26);
    return shell(`${picks}
        <div class="panels monitor">
          <div class="panel half"><h3>${term("By hour of the day", "use_hours")} <span>${escapeHtml(chosen?.name ?? "all together")}</span></h3>${this._hours(chosen ? [chosen] : known, { measure, color, width, tall: inner >= 1000, fmt, single: Boolean(chosen), many, often, long })}
            ${chosen ? `<button class="more" data-pick="item" data-value="${escapeHtml(chosen.entity)}">Show all together</button>` : '<div class="note">Tap a name in the list to see its hours.</div>'}</div>
          <div class="panel half"><h3>${measure === "often" ? often : long} <span>average per day</span></h3>${rows || '<div class="note">Not used in this time.</div>'}
            ${used.length > 12 ? `<button class="more" data-pick="all" data-value="all">${this._all ? "Show fewer" : `Show all ${used.length}`}</button>` : ""}</div>
        </div>${days < ACTIVITY_DAYS - 0.5 ? `<div class="note">Home Assistant has only ${fmt(days, 1)} days of history.</div>` : ""}
        ${idle.length ? `<div class="note">Never in this time: ${escapeHtml(idle.map((item) => item.name).join(", "))}.</div>` : ""}`);
  }

  // Twenty-four bars: how many times in an hour, or how many were on, and for one alone the minutes of the hour.
  _hours(items, { measure, color, width, tall, fmt, single, many, often, long }) {
    const values = Array.from({ length: 24 }, (_, hour) => items.reduce((sum, { use }) => {
      if (!use.hourKnown[hour]) return sum;
      return sum + (measure === "often" ? (use.hourStarts[hour] * HOUR) / use.hourKnown[hour] : ((single ? 60 : 1) * use.hourTime[hour]) / use.hourKnown[hour]);
    }, 0));
    const unit = measure === "often" ? "times in the hour, on an average day" : single ? "minutes of the hour, on an average day" : `${many}, on average`;
    const [left, right, top, bottom] = [38, width, 24, tall ? 400 : 170];
    const high = Math.max(...values) * 1.1 || 1;
    const slot = (right - left) / 24;
    const y = (value) => bottom - ((bottom - top) * value) / high;
    // Small averages need more than the whole numbers of the axis.
    const digits = high < 0.5 ? 2 : high < 10 ? 1 : 0;
    const step = tickStep(high, 4);
    const ticks = Array.from({ length: Math.floor(high / step) + 1 }, (_, n) => n * step);
    const axis = ticks.map((tick) => `<path class="axis" d="M${left},${y(tick).toFixed(1)} H${right}"/><text class="small" x="${left - 6}" y="${(y(tick) + 4).toFixed(1)}" text-anchor="end">${fmt(tick, step < 0.1 ? 2 : step < 1 ? 1 : 0)}</text>`).join("");
    const bars = values.map((value, hour) => {
      const x = left + hour * slot;
      const size = bottom - y(value);
      const bar = size >= 0.5 ? `<path d="M${(x + 1).toFixed(1)},${bottom} v${(-Math.max(0, size - 2)).toFixed(1)} q0,-2 2,-2 h${(slot - 6).toFixed(1)} q2,0 2,2 v${Math.max(0, size - 2).toFixed(1)} Z" style="fill:${color}"/>` : "";
      const said = measure === "often" ? `${often} ${fmt(value, digits)} times` : single ? `${long} ${duration(value)}` : `${fmt(value, digits)} ${many}`;
      return `${bar}<rect class="hit" style="fill:transparent" x="${x.toFixed(1)}" y="${top}" width="${slot.toFixed(1)}" height="${bottom - top}" data-tip="${`${hour}:00–${hour + 1}:00\n${said}`}"/>`;
    }).join("");
    return `<svg viewBox="0 0 ${width.toFixed(0)} ${bottom + 22}" role="img" aria-label="By hour of the day: ${unit}"><text class="small" x="0" y="12">${unit}</text>${axis}${bars}
        ${[0, 6, 12, 18].map((hour) => `<text class="small" x="${(left + hour * slot).toFixed(1)}" y="${bottom + 17}">${hour}:00</text>`).join("")}</svg>`;
  }
}

// One page for the lights and one for the sensors of the alarm, each only when its floors name some.
export function floorPlanViews(config) {
  const { floors, alarm_status: status, tap, lights_title: lightsTitle, alarm_title: alarmTitle, history } = config ?? {};
  if (!Array.isArray(floors)) return [];
  const has = (mode) => floors.some((floor) => Object.values(floor?.[mode] ?? {}).some((place) => place !== null && place !== false));
  const wide = (card) => ({ type: "grid", column_span: 3, cards: [{ ...card, grid_options: FULL }] });
  const page = (title, path, icon, card) => ({
    ...view(title, path, icon, [], [
      wide({ type: `custom:${FLOOR_PLAN_CARD}`, floors, ...card }),
      history !== false && has(card.mode) && wide({ type: `custom:${ACTIVITY_CARD}`, floors, mode: card.mode }),
    ].filter(Boolean)), max_columns: 3,
  });
  return [
    has("lights") && page(lightsTitle ?? "Lights", "lights", "mdi:lightbulb-group", defined({ mode: "lights", title: lightsTitle, tap })),
    (has("sensors") || Object.keys(status ?? {}).length > 0) && page(alarmTitle ?? "Alarm", "alarm", "mdi:shield-home", defined({ mode: "sensors", title: alarmTitle, status })),
  ].filter(Boolean);
}

const BUFFER_TARGET_LABEL = "sensor.appliances_buffer_target_label";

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

export class AppliancesHeatPumpCard extends ElementBase {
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
  if (!customElements.get(HEAT_PUMP_CARD)) customElements.define(HEAT_PUMP_CARD, AppliancesHeatPumpCard);
  if (!customElements.get(HEATING_CURVE_CARD)) {
    customElements.define(HEATING_CURVE_CARD, AppliancesHeatingCurveCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: HEATING_CURVE_CARD,
      name: "Heating curve (Rotenso Aquami)",
      description: "Heating curve of a Rotenso Aquami heat pump with the water temperature in use now.",
    });
  }
  if (!customElements.get(PARTICLE_CARD)) {
    customElements.define(PARTICLE_CARD, AppliancesParticleCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: PARTICLE_CARD,
      name: "Air purifier (Particle+)",
      description: "Particulate matter before and after a Thessla Green Particle+ with its filters and fan.",
    });
  }
  if (!customElements.get(VENTILATION_CARD)) {
    customElements.define(VENTILATION_CARD, AppliancesVentilationCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: VENTILATION_CARD,
      name: "Mechanical Heat Recovery Ventilation",
      description: "Air flows of a Thessla Green AirPack4 with the HomEvap humidifier in the supply duct.",
    });
  }
  if (!customElements.get(AIR_CARD)) {
    customElements.define(AIR_CARD, AppliancesAirQualityCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: AIR_CARD,
      name: "Air quality (whole home)",
      description: "Temperature, humidity, CO₂, VOC and dust of all rooms now, with a comfort diagram and checks.",
    });
  }
  if (!customElements.get(AIR_ANALYSIS_CARD)) {
    customElements.define(AIR_ANALYSIS_CARD, AppliancesAirAnalysisCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: AIR_ANALYSIS_CARD,
      name: "Air analysis (whole home)",
      description: "Trends, histogram, heat maps and ranges of the air in all rooms from the recorded history.",
    });
  }
  if (!customElements.get(FLOOR_PLAN_CARD)) {
    customElements.define(FLOOR_PLAN_CARD, AppliancesFloorPlanCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: FLOOR_PLAN_CARD,
      name: "Floor plan (lights or alarm sensors)",
      description: "Lights or alarm sensors on your own floor plans, drawn from the configuration.",
    });
  }
  if (!customElements.get(ACTIVITY_CARD)) {
    customElements.define(ACTIVITY_CARD, AppliancesActivityCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: ACTIVITY_CARD,
      name: "How often (lights or alarm sensors)",
      description: "How often and how long the lights or sensors of your floor plans are on, by hour of the day and for each one.",
    });
  }
  if (!customElements.get(SUN_CARD)) {
    customElements.define(SUN_CARD, AppliancesSunCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: SUN_CARD,
      name: "Sun and blinds",
      description: "The sun over the house on a compass, and the position and slat angle of the blinds on each side.",
    });
  }
  if (!customElements.get(POWER_CARD)) {
    customElements.define(POWER_CARD, AppliancesPowerMonitorCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: POWER_CARD,
      name: "Power monitor (Hager energy meter)",
      description: "Live power trend, phasors, phase measurements and supply quality of a Hager energy meter.",
    });
  }
  if (!customElements.get(PRICE_CARD)) {
    customElements.define(PRICE_CARD, AppliancesEnergyPriceCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: PRICE_CARD,
      name: "Energy price",
      description: "Hourly energy prices of Pstryk and what your use costs at them",
    });
  }
  if (!customElements.get(LOAD_CARD)) {
    customElements.define(LOAD_CARD, AppliancesLoadAnalysisCard);
    window.customCards = window.customCards ?? [];
    window.customCards.push({
      type: LOAD_CARD,
      name: "Load analysis (Hager energy meter)",
      description: "15-minute demand, peaks, base load, load heat map and load duration curve of a Hager energy meter.",
    });
  }
  if (!customElements.get("ll-strategy-dashboard-appliances")) {
    customElements.define(
      "ll-strategy-dashboard-appliances",
      class extends HTMLElement {
        static async generate(config, hass) {
          return generateDashboard(config, hass);
        }
      },
    );
  }
  console.info(`%c APPLIANCE-DASHBOARDS %c ${VERSION} `, "background:#03a9f4;color:#fff", "");
}
