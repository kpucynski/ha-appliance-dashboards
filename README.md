# Appliance Dashboards for Home Assistant

A dashboard strategy that builds an **Appliances** dashboard with two pages:

| Page | Devices | Integration |
| --- | --- | --- |
| Heat pump | Rotenso Aquami | [ha-rotenso-aquami](https://github.com/kpucynski/ha-rotenso-aquami) |
| Ventilation | Thessla Green AirPack4 (heat recovery), HomEvap (humidifier) | [ha-thesslagreen](https://github.com/kpucynski/ha-thesslagreen), [ha-homevap](https://github.com/kpucynski/ha-homevap) |

The strategy finds the entities through their integrations, not by entity ID, so renamed devices and entities keep
working. Cards for entities a device does not have, or that are disabled or hidden, are left out; a page whose
integration is missing says which one to install. Only built-in cards are used. The pages show state only: the
integrations are read only.

## What each page shows

- **Heat pump**: status and fault (shown only while active), heating zone 1 (and zone 2 when configured) water
  temperatures and climate curve, hot water tank, COP and compressor gauges, outdoor unit electrics, pumps and
  heaters, daily electricity and heat for 30 days, 24-hour history of water temperatures, outdoor temperature and
  compressor.
- **Ventilation**: AirPack4 mode, season and special function, air temperatures, heat recovery efficiency and power,
  bypass, anti-freeze, airflow, filter wear and replacement dates; HomEvap mode, room and duct humidity against
  their setpoints, demand and outputs, alarms; 24-hour history of air temperatures, humidity and airflow. Error and
  warning tiles appear only while active.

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
