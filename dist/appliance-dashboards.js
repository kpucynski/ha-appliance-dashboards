// Dashboard strategy "custom:appliances": a heat pump page (Rotenso Aquami, drawn by the Heat Pump Hydraulic
// Card, with the heating curve drawn by appliances-heating-curve-card) and a ventilation page (Thessla Green AirPack4 and HomEvap, drawn by appliances-ventilation-card, and an
// optional Particle+, drawn by appliances-particle-card), built from the entities of their integrations.

export const VERSION = "0.2.32";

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

// Grenton objects reach Home Assistant through the vCLU, named after the object (sensor.grenton_a_in_belimo_co2),
// the readings without units; the main water valve is the Satel output O_Water_Valve (switch.grenton_o_water_valve).
export const GRENTON = {
  co2: [["sensor", "number"], "A_IN_Belimo_CO2"],
  voc: [["sensor", "number"], "A_IN_Belimo_VOC"],
  water_pressure: [["sensor", "number"], "A_IN_Water_Pressure_In"],
  water_valve: [["switch", "valve"], "O_Water_Valve"],
  // Object id from the Mandarynka project (room 1_09 technical). Older names stay as aliases for findGrenton.
  dhw_circulation_pump: [["switch", "binary_sensor"], "S_1_09_2_DHW_Pump"],
};

// Extra Grenton names to try when the canonical one does not match the vCLU entity id. "zawor_wody" is the vCLU
// valve of installations before the Mandarynka renames; on the reference house it is now the water softener relay
// (S_1_09_1_Water_Softener), so it is tried only when no O_Water_Valve is found.
const GRENTON_NAME_ALIASES = {
  water_valve: ["zawor_wody"],
  dhw_circulation_pump: ["S_1_02_2_DHW_Pump", "DHW_Pump"],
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
// that drive the manifold actuators, switch or binary_sensor; CO_<room> before Mandarynka 3.0.0) and TH_<room> thermostats (climate entities, exposed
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
      // House loop: Grenton CLU_MAIN DOUT (installer 1.4 DHW PUMP NON); else the Aquami P_d output bit.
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
    const signature = JSON.stringify(
      Object.values(states).map((s) => (s ? [s.entity_id, s.state] : null)),
    );
    if (signature === this._signature) return;
    this._signature = signature;
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" });
      this.shadowRoot.addEventListener("click", (event) => {
        const target = event.composedPath().find((node) => node.dataset?.entity);
        if (!target) return;
        const moreInfo = new Event("hass-more-info", { bubbles: true, composed: true });
        moreInfo.detail = { entityId: target.dataset.entity };
        this.dispatchEvent(moreInfo);
      });
    }
    this.shadowRoot.innerHTML = `<style>${VENTILATION_STYLE}</style>${this._html(entities, states)}`;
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
    // Belimo 22DCV-11 in the extract duct, in a house at the rooms' end of the duct; the vCLU gives its readings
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
          ${airQuality("co2", 138, "CO₂", "ppm", "Extract air CO₂ (Belimo), mean of the last minute:")}
          ${airQuality("voc", 153, "VOC", "ppb", "Extract air VOC (Belimo), mean of the last minute:")}`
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
