# Appliance Dashboards for Home Assistant

A dashboard strategy that builds an **Appliances** dashboard with up to three pages, each led by a drawing of the appliance:

| Page | Devices | Integration |
| --- | --- | --- |
| Heat pump | Rotenso Aquami | [ha-rotenso-aquami](https://github.com/kpucynski/ha-rotenso-aquami) |
| Mechanical Heat Recovery Ventilation | Thessla Green AirPack4 (heat recovery), HomEvap (humidifier) | [ha-thesslagreen](https://github.com/kpucynski/ha-thesslagreen), [ha-homevap](https://github.com/kpucynski/ha-homevap) |
| Air Purification (only when a Particle+ is found) | Thessla Green Particle+ (air purifier) | [ha-thesslagreen](https://github.com/kpucynski/ha-thesslagreen) |

The strategy finds the entities through their integrations, not by entity ID, so renamed devices and entities keep
working. Cards for entities a device does not have, or that are disabled or hidden, are left out; a page whose
integration is missing says which one to install. Apart from the two drawings, only built-in cards are used. The pages show state only: the
integrations are read only.

## Drawings

Each page starts with a drawing of the appliance:

- **Heat pump**: the animated hydraulic schematic of the
  [Heat Pump Hydraulic Card](https://github.com/Sturmi77/heatpump-hydraulic-card) (install it from HACS; until then
  the page says so). The strategy maps the Aquami entities for it: outlet and return water, flow, heat output,
  compressor, fan, defrost, the 3-way valve, backup heater, hot water tank and target, internal and floor pumps,
  energy counters and the fault.
- **Ventilation**: `custom:appliances-ventilation-card` (titled with the device name, "Thessla Green AirPack4"), part of this plugin. The outdoor
  and extract air cross in the heat exchanger, each duct coloured by its temperature (blue at -10 °C to red at 30 °C);
  the unit's remote sensor ("environment") shows the temperature of the room where the unit stands, above the unit;
  the fans sit on the outdoor intake and the extract duct and turn with the intensity, which shows above each fan's
  airflow (m³/h), the bypass duct runs from the outdoor air along the bottom of the unit, under the
  other ducts, to the supply air, with its damper (grey with the blade across when closed, coloured with moving air and the
  blade along the duct when open), the efficiency sits in the exchanger, which fills up to that percentage in red below 60 %, amber below 80 % and
  green from 80 % (the steps of the efficiency gauge), filter
  wear shows as progress bars (on the ducts and below the drawing) that turn amber at 70 % and red at 90 %, and the
  HomEvap sits in the supply duct as a box with a droplet, the demand inside it, next to the supply humidity; the room humidity target sits below the end
  of the supply duct. The exhaust air has no
  sensor; its temperature is estimated (≈) from the exchanger balance. Every value opens its entity on a tap.

![Ventilation card](docs/ventilation-card.png)

- **Air purifier** (on its own Air Purification page, when a Particle+ is found): `custom:appliances-particle-card`, titled "Thessla Green Particle+". The
  supply duct runs from In (outdoor PM) to Out (indoor PM); part of the air loops through the F7 pre-filter and the
  HEPA filter, each with its wear, and back through the fan, which turns with its drive. PM is green up to the WHO
  24-hour guideline (15 µg/m³ PM2.5, 45 µg/m³ PM10), amber up to twice that, red above. The PM2.5 or PM10 sensors are
  used, whichever the unit measures.

![Air purifier card](docs/particle-card.png)

## What each page shows

- **Heat pump**: status and fault (shown only while active), heating zone 1 (and zone 2 when configured) water
  temperatures and climate curve, hot water tank, COP and compressor gauges, outdoor unit electrics, pumps and
  heaters, daily electricity and heat for 30 days, 24-hour history of water temperatures, outdoor temperature and
  compressor.
- **Ventilation**: AirPack4 mode, season and special function, air temperatures, heat recovery efficiency and power,
  bypass, anti-freeze, airflow, filter wear and replacement dates; HomEvap mode, room and duct humidity against
  their setpoints, demand and outputs, alarms; 24-hour history of air temperatures, humidity and airflow. Error and
  warning tiles appear only while active.
- **Air Purification**: Particle+ state, mode, fan, PM in and out, set point, filter wear and pressure drops, 24-hour
  PM history. Error and warning tiles appear only while active.

## Installation

### HACS

[![Open your Home Assistant instance and open this repository in HACS.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=kpucynski&repository=ha-appliance-dashboards&category=plugin)

1. In HACS, open the menu in the top right and select **Custom repositories**.
2. Add `https://github.com/kpucynski/ha-appliance-dashboards` with type **Dashboard**.
3. Search for **Appliance Dashboards**, download it, and reload the browser.

HACS adds the dashboard resource itself. With dashboards in YAML mode, add it by hand:

```yaml
lovelace:
  resources:
    - url: /hacsfiles/ha-appliance-dashboards/appliance-dashboards.js
      type: module
```

### Manual

Copy `dist/appliance-dashboards.js` into `<config>/www/`, then add `/local/appliance-dashboards.js` as a JavaScript
module under **Settings > Dashboards > Resources**.

## Creating the dashboard

1. **Settings > Dashboards > Add dashboard > New dashboard from scratch**, name it "Appliances".
2. Open it, select the pencil, then the menu in the top right and **Raw configuration editor**.
3. Replace everything with:

   ```yaml
   strategy:
     type: custom:appliances
   ```

4. Save. The pages are rebuilt each time the dashboard opens, so new entities appear on their own.

Options:

| Option | Default | Meaning |
| --- | --- | --- |
| `title` | `Appliances` | Dashboard title |
| `heat_pump_card` | | Options for the Heat Pump Hydraulic Card, over the generated ones; `entities` are merged key by key, `null` removes one |
| `ventilation_card` | | The same for the ventilation card (`title`, `entities`) |
| `particle_card` | | The same for the air purifier card (`title`, `pm`, `entities`) |

The generated heat pump drawing assumes underfloor heating and no buffer. A buffer without sensors, radiators, or a
tank heater are set like this:

```yaml
strategy:
  type: custom:appliances
  heat_pump_card:
    buffer: true
    hc_type: radiator
    entities:
      dhw_heater: binary_sensor.aquami_tank_heater
```

The ventilation card also works on its own (**Add card > Mechanical Heat Recovery Ventilation**); without `entities` it finds
the AirPack4 and the HomEvap itself. So does the air purifier card (**Add card > Air purifier (Particle+)**).

To change a page by hand, use **Take control** in the dashboard menu: it turns the generated pages into ordinary
editable cards, which no longer follow the integrations.

## Development

`dist/appliance-dashboards.js` is plain JavaScript, loaded as is; there is no build step.

```bash
npm test
```

`tests/fixtures/hass.json` holds the entities of the three integrations, generated from their translation files,
plus a Particle+ on the same Thessla Green integration.

## License

Apache License 2.0, see [LICENSE](LICENSE).
