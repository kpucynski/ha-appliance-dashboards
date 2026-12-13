// Dashboard strategy "custom:appliances": a heat pump page (Rotenso Aquami) and a ventilation page
// (Thessla Green AirPack4 and HomEvap) built from the entities of their integrations.

export const VERSION = "0.1.0";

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
  homevap: {
    name: "HomEvap",
    platform: "homevap",
    marker: "sensor.system_mode",
    repo: "ha-homevap",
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

const FULL = { columns: "full" };

const heading = (text, icon) => ({ type: "heading", heading: text, icon });

const tile = (entity, options = {}) => entity && { type: "tile", entity, ...options };

const activeOnly = (entity, state = { state: "on" }) =>
  tile(entity, {
    visibility: [{ condition: "state", entity, ...state }],
    grid_options: FULL,
  });

const gauge = (entity, options) =>
  entity && { type: "gauge", entity, needle: true, min: 0, ...options };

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

export function heatPumpView(hass) {
  const e = findAppliance(hass, APPLIANCES.aquami);
  if (!e) return view("Heat pump", "heat-pump", "mdi:heat-pump", [], [missing(APPLIANCES.aquami)]);
  return view(
    "Heat pump",
    "heat-pump",
    "mdi:heat-pump",
    badges([e["sensor.operating_mode"], e["sensor.outdoor_temperature"], e["sensor.cop"]]),
    [
      section("Status", "mdi:information-outline", [
        activeOnly(e["binary_sensor.problem"]),
        activeOnly(e["sensor.fault"], { state_not: "none" }),
        tile(e["binary_sensor.running"]),
        tile(e["binary_sensor.compressor"]),
        tile(e["sensor.operating_mode"]),
        tile(e["sensor.mode_setting"]),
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
      section("Heating zone 2", "mdi:radiator", [
        tile(e["binary_sensor.zone2"]),
        tile(e["binary_sensor.zone2_curve_enabled"]),
        tile(e["sensor.zone2_water_temperature"]),
        tile(e["sensor.zone2_water_setpoint"]),
        tile(e["sensor.zone2_curve_target"]),
        tile(e["sensor.zone2_curve"]),
      ]),
      section("Hot water", "mdi:water-boiler", [
        tile(e["binary_sensor.hot_water"]),
        tile(e["sensor.fast_dhw"]),
        tile(e["sensor.tank_temperature"]),
        tile(e["sensor.tank_setpoint"]),
        tile(e["binary_sensor.tank_heater"]),
        tile(e["binary_sensor.disinfection"]),
        tile(e["binary_sensor.dhw_recirculation"]),
        tile(e["binary_sensor.return_pump"]),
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
        tile(e["sensor.discharge_temperature"]),
        tile(e["sensor.outdoor_current"]),
        tile(e["sensor.outdoor_voltage"]),
      ]),
      section("Pumps and heaters", "mdi:pump", [
        tile(e["binary_sensor.internal_pump"]),
        tile(e["binary_sensor.external_pump"]),
        tile(e["binary_sensor.backup_heater_1"]),
        tile(e["binary_sensor.anti_freeze"]),
      ]),
      section("Energy", "mdi:lightning-bolt", [
        tile(e["sensor.energy_consumption"]),
        tile(e["sensor.heat_energy"]),
        tile(e["sensor.lifetime_cop"]),
        tile(e["sensor.compressor_hours"]),
        e["sensor.energy_consumption"] && {
          type: "statistics-graph",
          title: "Daily energy (30 days)",
          chart_type: "bar",
          period: "day",
          days_to_show: 30,
          stat_types: ["change"],
          entities: named([
            [e["sensor.energy_consumption"], "Electricity"],
            [e["sensor.heat_energy"], "Heat"],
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

export function ventilationView(hass) {
  const a = findAppliance(hass, APPLIANCES.airpack);
  const h = findAppliance(hass, APPLIANCES.homevap);
  const sections = [];
  if (a) {
    sections.push(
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
      ],
      { column_span: 2 },
    ),
  );
  return view(
    "Ventilation",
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

export async function generateDashboard(config, hass) {
  return {
    title: config.title ?? "Appliances",
    views: [heatPumpView(hass), ventilationView(hass)],
  };
}

if (typeof customElements !== "undefined" && !customElements.get("ll-strategy-dashboard-appliances")) {
  customElements.define(
    "ll-strategy-dashboard-appliances",
    class extends HTMLElement {
      static async generate(config, hass) {
        return generateDashboard(config, hass);
      }
    },
  );
  console.info(`%c APPLIANCE-DASHBOARDS %c ${VERSION} `, "background:#03a9f4;color:#fff", "");
}
