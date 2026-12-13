# Appliance dashboards for Home Assistant

A YAML-mode Home Assistant dashboard, **Appliances**, with two pages:

| Page | Devices | Integration |
| --- | --- | --- |
| Heat pump | Rotenso Aquami | [ha-rotenso-aquami](https://github.com/kpucynski/ha-rotenso-aquami) |
| Ventilation | Thessla Green AirPack4 (heat recovery), HomEvap (humidifier) | [ha-thesslagreen](https://github.com/kpucynski/ha-thesslagreen), [ha-homevap](https://github.com/kpucynski/ha-homevap) |

The pages use only built-in cards (sections view, heading, tile, gauge, glance, history graph, statistics graph), so
nothing has to be installed from HACS. All three integrations are read only, and so are the pages: they show state,
they do not control the devices.

## What each page shows

- **Heat pump**: status and fault (shown only while active), heating zone 1 water temperatures and climate curve,
  hot water tank, COP and compressor gauges, outdoor unit electrics, pumps and heaters, daily electricity and heat
  for 30 days, 24-hour history of water temperatures, outdoor temperature and compressor.
- **Ventilation**: AirPack4 mode, season and special function, air temperatures, heat recovery efficiency and power,
  bypass, anti-freeze, airflow, filter wear and replacement dates; HomEvap mode, room and duct humidity against
  their setpoints, demand and outputs, alarms; 24-hour history of air temperatures, humidity and airflow. Error and
  warning tiles appear only while active.

## Installation

1. Copy `dashboards/appliances/` into the Home Assistant configuration directory, so that
   `<config>/dashboards/appliances/dashboard.yaml` exists.
2. Add the dashboard to `configuration.yaml`:

   ```yaml
   lovelace:
     dashboards:
       dashboard-appliances:
         mode: yaml
         title: Appliances
         icon: mdi:heat-pump
         show_in_sidebar: true
         filename: dashboards/appliances/dashboard.yaml
   ```

3. Restart Home Assistant once. After that, edits to the YAML files show up after a browser refresh.

## Entity IDs

The entity IDs are the defaults Home Assistant derives from the device and entity names:

| Device | Device name | Prefix |
| --- | --- | --- |
| Aquami | `Aquami` | `aquami_` |
| AirPack4 | `AirPack4` | `airpack4_` |
| HomEvap | `HomEvap <Modbus address>` (address 32 here) | `homevap_32_` |

A renamed device or entity, another HomEvap address, or entities that the device did not create (the integrations
skip sensors the unit does not have) leave tiles showing "Entity not found". Check the IDs against a running Home
Assistant with a long-lived access token (profile, Security):

```bash
HA_TOKEN=... tools/check_entities.py http://homeassistant.local:8123
```

It lists every entity the dashboards use that is missing or unavailable. The pages use only entities the
integrations enable by default.

## Development

```bash
pipx run yamllint .
```

CI runs the same check on every push.

## License

Apache License 2.0, see [LICENSE](LICENSE).
