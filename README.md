<img src="https://raw.githubusercontent.com/kpucynski/ha-appliance-dashboards/main/docs/logo.svg" alt="Mandarin" width="96" align="right">

# Karol's Home Appliance Dashboards

A dashboard strategy that builds an **Appliances** dashboard with up to five pages, each led by a drawing of the appliance:

| Page | Devices | Integration |
| --- | --- | --- |
| Heat pump | Rotenso Aquami | [ha-rotenso-aquami](https://github.com/kpucynski/ha-rotenso-aquami) |
| Mechanical Heat Recovery Ventilation | Thessla Green AirPack4 (heat recovery), HomEvap (humidifier) | [ha-thesslagreen](https://github.com/kpucynski/ha-thesslagreen), [ha-homevap](https://github.com/kpucynski/ha-homevap) |
| Air Purification (only when a Particle+ is found) | Thessla Green Particle+ (air purifier) | [ha-thesslagreen](https://github.com/kpucynski/ha-thesslagreen) |
| Air Quality (only when air sensors are found) | All temperature, humidity, CO₂, VOC and dust sensors and thermostats of the home | any integration |
| Electrical Energy (only when a Hager meter is found) | Hager energy meter (ECR/ECA) | [ha-hager-energy-meter](https://github.com/kpucynski/ha-hager-energy-meter) |

The strategy finds the entities through their integrations, not by entity ID, so renamed devices and entities keep
working. Cards for entities a device does not have, or that are disabled or hidden, are left out; a page whose
integration is missing says which one to install. Apart from the drawings, only built-in cards are used. The pages show state only: the
integrations are read only.

## Drawings

Each page starts with a drawing of the appliance:

- **Heat pump**: the animated hydraulic schematic of the
  [Heat Pump Hydraulic Card](https://github.com/Sturmi77/heatpump-hydraulic-card) (install it from HACS; until then
  the page says so). The strategy maps the Aquami entities for it: outlet and return water, flow, heat output,
  compressor, fan, defrost, the 3-way valve, backup heater, hot water tank and target, tank heater (TBH, a rod in the tank), internal and floor pumps,
  energy counters and the fault. "Water inlet" and "Water valve" tiles show the house cold-water inlet
  pressure and the main water valve ([Grenton sensors](#grenton-sensors)); the card's own pressure gauge is for the
  heating circuit. A "Smart grid (SG/EVU)" tile shows the electricity price signal of the SG and EVU inputs
  (EVU on: Free, SG on: Normal, neither: High price), when smart grid is enabled on the controller.
- **Heating curve** (on the heat pump page, one for each zone): `custom:appliances-heating-curve-card`, the water
  temperature over the outdoor temperature. It draws curve 9 from its cold and warm points and marks in orange the
  water temperature in use at the present outdoor temperature: the curve target the unit reports or, while the curve
  is off, the fixed water set point. All parameters are listed below the diagram: the four points, the curve number,
  the set point and the outdoor limits for heating. Curve 9 is a straight line between its points and level outside them. The
  points and limits are disabled by default in the integration: enable the four "Curve 9 ..." sensors and "Heating
  minimum / maximum outdoor temperature" on the device page. The unit does not report the shape of the presets 1-8, so
  for them only the present value is marked.

![Heating curve card](docs/heating-curve-card.png)

- **Ventilation**: `custom:appliances-ventilation-card` (titled with the device name, "Thessla Green AirPack4"), part of this plugin. The outdoor
  and extract air cross in the heat exchanger, each duct coloured by its temperature (blue at -10 °C to red at 30 °C);
  the unit's remote sensor ("environment") shows the temperature of the room where the unit stands, above the unit;
  the intake air passes the filter, the FPX pre-heater and the fan, the extract air the
  filter and the fan, as on the unit's own panel; the pre-heater shows the unit's anti-freeze
  flag ("FPX on" in orange, "FPX off" in grey), which says that the FPX system is started, not that the heater is heating;
  the fans turn with the intensity, which shows below each fan above its
  airflow (m³/h), the bypass duct runs from the outdoor air along the bottom of the unit, under the
  other ducts, to the supply air, with its damper (grey with the blade across when closed, coloured with moving air and the
  blade along the duct when open), the efficiency sits in the exchanger, which fills up to that percentage in red below 60 %, amber below 80 % and
  green from 80 % (the steps of the efficiency gauge), filter
  wear shows as progress bars (on the ducts and below the drawing) that turn amber at 70 % and red at 90 %, and the
  HomEvap sits in the supply duct as a box with a droplet, the demand inside it, with the room humidity target below it; the supply air values sit below
  the end of the supply duct. The exhaust air has no
  sensor; its temperature is estimated (≈) from the exchanger balance. In a house-shaped box at the rooms' end of the extract duct, CO₂ (ppm) and VOC
  (ppb) of a CO₂/VOC sensor in that duct (see [Grenton sensors](#grenton-sensors)), each with a dot coloured
  Good, Fair, Poor or Very poor: green, lime, amber and red up to 800, 1000 and 1400 ppm CO₂ (the EN 13779 indoor air
  classes IDA 1-3 at 400 ppm outdoors) and up to 220, 660 and 2200 ppb VOC (the TVOC guide levels of the German
  Environment Agency, UBA: 1, 3 and 10 mg/m³). Both show the time-weighted mean of the last minute, refreshed once a
  minute, because each redraw of the drawing restarts its animations. Every value opens its entity on a tap.

![Ventilation card](docs/ventilation-card.png)

- **Air purifier** (on its own Air Purification page, when a Particle+ is found): `custom:appliances-particle-card`, titled "Thessla Green Particle+". The
  supply duct runs from In (outdoor PM) to Out (indoor PM); part of the air loops through the F7 pre-filter and the
  HEPA filter, each with its wear, and back through the fan, which turns with its drive. PM is coloured by the
  [European Air Quality Index](https://airindex.eea.europa.eu/AQI/index.html) (EEA, 2024 bands): Good, Fair,
  Moderate, Poor, Very poor and Extremely poor up to 5, 15, 50, 90 and 140 µg/m³ PM2.5 (15, 45, 120, 195 and 270 µg/m³
  PM10), in the index's colours except Good and Fair, which are green and lime. The PM2.5 or PM10 sensors are
  used, whichever the unit measures.

![Air purifier card](docs/particle-card.png)

- **Air quality** (on the Air Quality page): `custom:appliances-air-quality-card`, the air of the whole home now. Mean temperature
  and humidity with their extremes, the worst CO₂, VOC, PM2.5 and PM10; a table of the rooms with a graded lamp for each value, dew
  point and water content; the comfort diagram, humidity over temperature of each room against the comfort range; and checks with the
  worst room for each quantity. "Cold corners" estimates the humidity at the coldest corner of an outside wall
  that just meets a temperature factor of 0.7, where mould can grow from 80 %; "Water in the air" tells whether airing would dry the home.

![Air quality card](docs/air-quality-card.png)

- **Sun and blinds** (below it): `custom:appliances-sun-card`. A compass with the house in its middle, the path of the sun today and the sun
  where it stands now; its direction and height, sunrise, highest point and sunset; and for each side of the house whether the sun is on it, at
  which hours it can be, and its blinds with their position and slat angle. Pergolas and screens in the garden have their own group. Trees, hills and other houses are not considered.

![Sun and blinds card](docs/sun-card.png)

- **Air analysis** (below it): `custom:appliances-air-analysis-card`, from the recorder, refreshed every 5 minutes. Pick a quantity and a
  room: 24 hours with the span and mean of the rooms, a histogram of 7 days, a heat map of 14 days by hour, all rooms by hour, and for 7 days
  the range of each room and its time in each class. Thermostats and sensors without statistics are read from the state
  history instead, 7 days at most.

![Air analysis card](docs/air-analysis-card.png)

- **Power monitor** (on the Electrical Energy page, when a Hager meter is found): `custom:appliances-power-monitor-card`, the live
  page of a power analyser. Total active, apparent and reactive power, power factor, frequency and neutral current; the live
  power of the last 60 minutes with its lowest, mean and highest value; the phasor diagram, with the phase voltages
  over each other and the real shift between them;
  with the limits [set](#electrical-energy-hager), load meters with a green, amber (from 80 %) and red (above 100 %) scale
  for the total against the contracted power and for each phase against the main fuse or, without one, a third of the
  contracted power; the phase load balance: the share of each phase in the current, now and as the mean of 24 hours, and the
  unbalance (the largest deviation from the mean of the phases); a table of the phases; and the supply quality: the worst phase voltage (±10 % of 230 V),
  frequency (±1 %) and voltage unbalance (2 %) against the limits of EN 50160, tan φ against the usual 0.4 (above it the
  lamp only turns amber, because homes are rarely billed for it), and, when
  [set](#electrical-energy-hager), the main fuse and the contracted power. A lamp turns amber from 90 % of a limit (80 % for
  the two loads) and red above it. These are present values: EN 50160 itself judges 10-minute means over a week (10-second means over a year for the
  frequency), so a red lamp is a hint and not a finding.

  The meter's apparent and reactive power sensors are disabled by default. Without them the card calculates both (marked ≈)
  and cannot tell inductive from capacitive load; enable "Reactive power", "Apparent power" and their L1-L3 sensors on the
  meter's device page for the measured values.

  The real shift between the phases is calculated from the phase voltages and the voltages between the phases. The sensors for the
  latter ("Voltage L1-L2", "Voltage L2-L3" and "Voltage L3-L1") are disabled by default as well; without them the phasors are
  drawn 120° apart and no shift is shown. The readings cannot tell the direction of rotation, and the curves are ideal
  ones, because the meter does not record the waveform.

![Power monitor card](docs/power-monitor-card.png)

- **Energy price** (between them, when a [Pstryk integration](#energy-prices-pstryk) is found): `custom:appliances-energy-price-card`. The price
  of this and the next hour and whether it is in the cheapest, middle or dearest third of the day, the cheapest and dearest three hours
  ahead, and what the present power costs per hour; the hourly prices of today and, once known, tomorrow; the cost of each hour
  of today from the Hager meter's energy, with the mean price paid against the plain mean of the same hours; and the
  cost, energy and mean price that the supplier reports for the day, month and year. Fixed monthly fees are only in the
  figures of an integration that adds them.

![Energy price card](docs/energy-price-card.png)

- **Load analysis** (below it): `custom:appliances-load-analysis-card`, from the recorder's statistics, refreshed every 5 minutes.
  Energy today and this month against the same point of yesterday and last month, the peak 15-minute demand, the highest
  power of the month, base load (the lowest 15-minute mean) and load factor (mean over peak demand) of the last 24 hours;
  the 15-minute demand of 24 hours, a heat map (green, yellow, red) of the energy in each hour of 14 days, and the load duration curve of
  7 days: how much of the time the demand was at or above a power. The tan φ history shows tan φ (reactive over active
  power) of each hour of 7 days against the guide value of 0.4, without hours under 0.5 kW, and over 24 hours, 7 and 30 days as all
  reactive over all active energy. It uses the reactive power sensor once that has statistics; until then the power
  factor, which does not tell inductive from capacitive. The demand is the mean power on clock quarters, calculated from
  Home Assistant's 5-minute statistics, so it can differ slightly from the grid operator's meter.

  More appears once its sensors, disabled by default, are enabled on the meter's device page: the energy of each of the last 14 days by phase
  ("Energy import L1" to "L3") and by tariff (T1 to T8, only the used ones), the reactive energy of each day, all with the
  exports of a home that feeds in below zero; and the meter's totals since installation with the share of each phase and tariff
  and tan φ over all this time. The daily charts start on the day the sensors were enabled, the totals are complete at once.

![Load analysis card](docs/load-analysis-card.png)

## What each page shows

- **Heat pump**: status and fault (shown only while active), heating zone 1 (and zone 2 when configured) water
  temperatures and climate curve, the room thermostats (Grenton `TH_*`: room temperature and set point) and the
  floor heating circuits (Grenton `HF_*` outputs, with a 24-hour timeline), hot water tank, buffer tank (the sensors the unit reports), COP and compressor gauges, outdoor unit electrics (apparent power
  drives power and grid on the hydraulic drawing), refrigerant temperatures and expansion valve, pumps and heaters
  (including the tank heater TBH and circulation from Grenton), heat-pump lifetime kWh counters and daily electricity/heat for 30 days,
  24-hour history of water temperatures, outdoor temperature and compressor; the smart grid signal
  (SG/EVU, also as a badge); the water inlet pressure and the main water valve.
- **Ventilation**: AirPack4 mode, season and special function, air temperatures, heat recovery efficiency and power,
  bypass, anti-freeze, airflow, filter wear and replacement dates; HomEvap mode, room and duct humidity against
  their setpoints, demand and outputs, alarms; 24-hour history of air temperatures, humidity, airflow and extract
  air quality (CO₂, VOC). Error and
  warning tiles appear only while active.
- **Air Purification**: Particle+ state, mode, fan, PM in and out, set point, filter wear and pressure drops, 24-hour
  PM history. Error and warning tiles appear only while active.
- **Air Quality**: the air quality, sun and blinds, and air analysis cards, and tiles for other air sensors (such as carbon monoxide, radon, ozone).
- **Electrical Energy**: the power monitor and the load analysis, 24-hour history of power, current and voltage per phase, frequency
  and power factor, daily energy for 30 days, and the meter's registers (import, export, reactive, per phase and the
  tariffs in use, as far as their sensors are enabled).
- **Lights** and **Alarm**: all lights, and all door, window and motion sensors, on your own floor plans. Shown only when `floor_plan` is configured.

## Installation

### HACS

[![Open your Home Assistant instance and open this repository in HACS.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=kpucynski&repository=ha-appliance-dashboards&category=plugin)

1. In HACS, open the menu in the top right and select **Custom repositories**.
2. Add `https://github.com/kpucynski/ha-appliance-dashboards` with type **Dashboard**.
3. Search for **Karol's Home Appliance Dashboards**, download it, and reload the browser.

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
| `heating_curve_card` | | The same for the heating curve cards (`title`, `entities`), applied to both zones |
| `ventilation_card` | | The same for the ventilation card (`title`, `entities`) |
| `particle_card` | | The same for the air purifier card (`title`, `pm`, `entities`) |
| `grenton` | | Grenton entity overrides by key (`co2`, `voc`, `water_pressure`, `water_valve`, `dhw_circulation_pump`, `floor_heating`, `thermostats`); `null` leaves one out |
| `air_card` | | Options for the Air Quality page: `sensors`, `comfort`, `other_rooms`, `title` ([below](#air-quality)) |
| `sun_card` | | Options for the sun and blinds card: `house_rotation`, `blinds`, `tilt_angles`, `title` ([below](#sun-and-blinds)); `null` hides it |
| `energy_card` | | Options for the Electrical Energy page: `contracted_power`, `main_fuse`, `nominal_voltage`, `title`, `entities` ([below](#electrical-energy-hager)) |
| `price_card` | | Options for the energy price card: `title`, `entities` ([below](#energy-prices-pstryk)) |
| `grid_meter` | (off) | Optional whole-house meter: `true` or overrides for Hager `energy_import` / `energy_export`; adds tiles and a chart series, not the hydraulic drawing |

### Heat pump electrical (Aquami)

The hydraulic drawing uses the Aquami **outdoor unit apparent power** (voltage x current, VA) for both `power` and
`grid`, and the unit's **electricity consumption** / **heat produced** kWh counters for energy tiles and the
30-day chart. There is no separate active-power register on the heat pump.

### Air quality

The sensors are found by their device class, in any integration. Their room is the area of the entity or device, else it is taken from the name;
a device with several sensors of a kind, such as a gateway, is always split by entity area or name. Left out are
diagnostic and hidden entities, set points, dew points, and temperatures of water, appliances and computers, as far as their names tell.
A temperature sensor alone needs an area, or an MQTT name. Grenton readings without a device class are recognised by a word in the
object name (`Kitchen_Temperature`, `Wilgotnosc_Salon`, `CO2_Office`), and the AirPack4, HomEvap, Particle+ and the
heat pump give the extract, supply and outdoor air. Thermostats (`climate`) count where a room has no sensor of its own. Outdoors, one
source for each quantity is used: a sensor first, a `weather` entity last.

Correct what does not fit in the dashboard configuration:

```yaml
strategy:
  type: custom:appliances
  air_card:
    sensors:
      sensor.hallway_climate_temperature: Hall # the room
      sensor.north_wall_temperature: outdoor # or supply, extract
      sensor.aquarium_temperature: null # leaves it out
      sensor.study_reading: { room: Study, kind: co2 } # temperature, humidity, co2, voc, pm25 or pm10
    comfort: # the range graded Good; these are the defaults
      temperature: [20, 26] # °C
      humidity: [30, 60] # %
    other_rooms: # outside the comfort of the home, with their own good range
      Wine cellar: { temperature: [8, 14], humidity: [60, 80] }
      Hobby room: {} # no range: temperature and humidity get no grade
      Attic: null # lived in: back to the rooms of the home
```

Rooms nobody lives in do not count in the means, grades, comfort diagram and checks of the home. They have their own table, "Other spaces", and
their own row of buttons on the analysis card, which shows them alone and on their own scale. Rooms with garage, attic, basement, cellar,
crawl space, shed, barn or greenhouse (or the Polish words) in their name belong there by default, and so does the room of the ventilation unit;
`other_rooms` adds more rooms, gives one a range, or takes one out with `null`.

The default temperature range spans the heating and cooling seasons of category II of EN 16798-1. Up to 2 °C or 10 % outside the range is Fair, up
to 4 °C or 20 % Poor; these steps are the card's own. CO₂, VOC and dust use the limits of the ventilation and air purifier drawings. VOC in
µg/m³ is converted to ppb with the same factor as those guide levels (1 mg/m³ = 220 ppb).

### Sun and blinds

The sun is calculated from the home location in Home Assistant. Every `cover` except garage doors, gates, doors and groups counts as a blind.
Home Assistant does not know on which side of the house a blind is: names with north, east, south or west (or the Polish words) are sorted
in, the others are listed under "Blinds without a side" until you set theirs:

```yaml
strategy:
  type: custom:appliances
  sun_card:
    house_rotation: 15 # degrees the north side is turned clockwise from north (-45 to 45)
    blinds:
      cover.living_room_left: south # or north, east, west
      cover.studio: 250 # or the compass direction it faces: the nearest side is taken
      cover.kitchen: { side: east, name: Kitchen, tilt: sensor.kitchen_slats } # tilt and position: entities with 0-100 %
      cover.terrace_roof: { side: south, type: pergola } # or type: screen
      cover.attic_window: null # leaves it out
    wind: # found by itself from a weather entity; null hides it
      entity: weather.home # or speed: and direction: with the sensors of a wind gauge
      unit: m/s # or km/h, mph, kn, ft/s; without it, the unit of the entity
      limits: # what your home does above a speed, in the unit shown
        8: Awning closes
        15: All blinds up
    tilt_angles: [90, 0] # slat angle from flat at 0 % (closed) and 100 % (open) tilt; these are the defaults
```

Pergolas and awnings, and covers in an area such as Garden or Terrace, are not window blinds: they have a "Garden" group of their own with the
side they stand on, and are drawn beside the house on the compass. Names and areas decide; `type` (`pergola`, `screen` or `blind`) corrects it.
A pergola is drawn with its slats turning from flat at 0 % to upright at 100 %.

The wind is an arrow on the compass from where it blows, with its speed, and is marked on the sides of the house it reaches. `limits` are
listed with a mark when the speed is above them. They only show what your automations do; the card moves no blind.

Home Assistant reports the tilt in percent, not in degrees, so the angle is calculated with `tilt_angles`. Set them to what your blinds do, for
example `[90, -45]`.

### Lights and alarm on floor plans

Two pages drawn from `floor_plan`: **Lights** when a floor lists `lights`, **Alarm** when one lists `sensors`. Plans, names, entities and places are
all in your dashboard configuration; the card brings none of its own.

```yaml
strategy:
  type: custom:appliances
  floor_plan:
    tap: toggle # a tap on a light switches it; without this line it opens the details
    lights_title: Lights # names of the pages, optional
    alarm_title: Alarm
    alarm_status: # a row of states above the plans: a name, or { name, level: alarm, warning or info }
      binary_sensor.alarm_armed: Armed
      binary_sensor.alarm_fire: Fire
      binary_sensor.alarm_trouble: { name: Trouble, level: warning }
    floors:
      - name: Ground floor
        north: 0 # optional arrow: degrees clockwise from the top of the plan
        rooms: # corners as x, y, x, y… in any unit, x to the right and y down
          Living room: [0, 0, 500, 0, 500, 400, 0, 400]
          Hall: [515, 0, 800, 0, 800, 400, 515, 400]
        outline: [-25, -25, 825, -25, 825, 425, -25, 425] # optional, drawn behind the rooms as the walls
        windows: # optional lines: x, y of both ends
          - [100, -12, 250, -12]
        doors:
          - [507, 150, 507, 240]
        lights:
          switch.living_ceiling: Living room # somewhere in the room, next to its other lights
          light.living_lamp: { room: Living room, name: Reading lamp }
          light.porch: { at: [900, 200], name: Porch } # at this point
        sensors:
          binary_sensor.living_window: { at: [100, -12, 250, -12], name: Living room window } # a line: drawn as this window or door
          binary_sensor.hall_motion: { room: Hall, type: motion }
          binary_sensor.hall_door: { at: [507, 150, 507, 240], type: door, invert: true } # invert: off means open
      - name: Garden # a floor without rooms is a list
        lights:
          switch.garden_path: { name: Path }
```

The sensor `type` (`door`, `window`, `gate`, `motion`, `smoke`, `water`, `mail`, `bell` or `other`) comes from the device class or the name; set it where
that is wrong. Instead of `rooms` a floor can have an `image` with its `size: [width, height]`; places are then in the same unit as the size. Files in
the `www` folder of Home Assistant can be opened by anyone who knows the address, without a login, so keep a plan you want private as `rooms`.

Below the plans, "How often" shows the last 7 days from the history of Home Assistant: how often and how long each light was on, door or window was
open, or motion was detected, and a histogram by hour of the day. Tap a name to see its hours alone. `history: false` under `floor_plan` hides it.

The icons of the marks are from [Material Design Icons](https://pictogrammers.com/library/mdi/) (Apache License 2.0).

### Electrical energy (Hager)

The underlined terms explain themselves in a few words under the mouse or on a tap.

The page appears on its own when the Hager integration is set up. Two limits are not in the meter; set your own in the
dashboard configuration (the numbers here are examples, there is no default) to add their
checks, the load meters and the limit line in the charts:

```yaml
strategy:
  type: custom:appliances
  energy_card:
    contracted_power: 14 # kW
    main_fuse: 25 # A per phase
```

`nominal_voltage` (230) changes the reference of the voltage check. `entities` replaces single entities, `null` leaves one out, for
example `active_tariff: null` with a single tariff.

### Energy prices (Pstryk)

The Electrical Energy page adds a price card on its own when one of the Pstryk integrations for Home Assistant is set up:
[balgerion/ha_Pstryk](https://github.com/balgerion/ha_Pstryk) or its fork [kriskomp/ha_Pstryk](https://github.com/kriskomp/ha_Pstryk),
[Pstryk AiO](https://github.com/xmemphis-xyz/Pstryk-all-in-one), [pstryk-ha-next](https://github.com/Miosp/pstryk-ha-next) or
[pstryk-home-assistant](https://github.com/Bankilo/pstryk-home-assistant). They have no common keys, so the entities are found by the
end of their IDs. If yours are renamed, or the prices come from elsewhere, set them:

```yaml
strategy:
  type: custom:appliances
  price_card:
    entities:
      buy: sensor.my_price # attributes: prices, prices_today or today_prices, a list of {start, price}
      sell: null # leaves one out
```

The keys are `buy`, `sell`, `buy_list` and `sell_list` (the JSON sensors, with the prices of tomorrow), and `cost_`, `energy_`, `revenue_` and
`balance_` with `day`, `month` or `year`, `bill` and `bill_forecast`.

### Optional house grid meter (Hager)

To also show whole-house import on the Energy section (not on the drawing), opt in:

```yaml
strategy:
  type: custom:appliances
  grid_meter: true
```

### Grenton sensors

Five entities come from Grenton objects, which the vCLU publishes to Home Assistant named after the object, the
readings without a unit. The strategy finds each by the object name below: the entity ID or friendly name must be
that name or end in it, so a prefix in front (a device name, a room or module code) does not matter. With a
different name, set the entity (below).

| Key | Object name | Example entity | Shown on |
| --- | --- | --- | --- |
| `co2` | `Extract_CO2`, extract air CO₂ (ppm) | `sensor.grenton_extract_co2` | ventilation drawing, extract duct |
| `voc` | `Extract_VOC`, extract air VOC (ppb TVOC equivalent) | `sensor.grenton_extract_voc` | ventilation drawing, extract duct |
| `water_pressure` | `Water_Pressure_In`, the house cold-water inlet | `sensor.grenton_water_pressure_in` | heat pump drawing ("Water inlet" tile) and the Water inlet section |
| `water_valve` | `Water_Valve`, the main water valve (`switch` or `valve`; then `Zawor_Wody`) | `switch.grenton_water_valve` | heat pump drawing ("Water valve" tile) and the Water inlet section |
| `dhw_circulation_pump` | `DHW_Circulation_Pump` (`switch` or `binary_sensor`; then `DHW_Pump`) | `switch.grenton_dhw_circulation_pump` | hydraulic drawing `circulation` entity, Hot water tile "Circulation pump" |

A name in brackets after "then" is tried only when the first name matches nothing.

Floor heating circuits: every `switch` or `binary_sensor` from MQTT whose entity ID or name ends in `HF_<room>`
(the Grenton thermostat outputs that open the manifold actuators, for example `binary_sensor.grenton_hf_kitchen`;
`CO_<room>`, the Polish abbreviation, works too) gets a
tile named after the room in the "Floor heating circuits" section, sorted by name, plus a 24-hour timeline of all of
them. The section is left out when none is found; the vCLU must publish the `HF_*` objects. To choose them or name
them yourself, give a list of entity IDs or a map of entity ID to name; `null` hides the section:

```yaml
strategy:
  type: custom:appliances
  grenton:
    floor_heating:
      binary_sensor.grenton_hf_living_room: Living room
      binary_sensor.grenton_hf_kitchen: Kitchen
```

Room thermostats: every `climate` entity from MQTT whose entity ID or name ends in `TH_<room>` (the Grenton
thermostats, for example `climate.grenton_th_kitchen`) gets a tile named after the room in the "Room thermostats"
section, showing the room temperature and the set point. vCLU 1.10 and later publish a Grenton thermostat only when
a vCLU module exposes it by its technical name (the CLU serial and object ID, here placeholders), named after the
Object Manager object:

```lua
expose(_:get("CLU123456789.THE0001"), "climate", { name = "TH_Kitchen", area = "Kitchen", readonly = true })
```

Without the `TH_<room>` name, list the entities yourself. `grenton.thermostats` takes the same list or map as `floor_heating`;
`null` hides the section.

When a name does not match, set the entity:

```yaml
strategy:
  type: custom:appliances
  grenton:
    water_pressure: number.water_inlet_pressure
```

The generated heat pump drawing assumes underfloor heating, and draws a buffer tank when the Aquami
reports its upper temperature (Tbt1). Below the tank stands its target: the curve target or, while the curve is off, the
zone 1 water set point, because the Aquami has no set point of its own for the buffer. Set `buffer_target` under
`entities` to another entity, or to `null` to hide it. The heating circuit's
pump then no longer shows the same target. That pump is labelled "External pump"; `hc_pump_name` changes the name. With underfloor heating the buffer is coloured from blue at
15 °C to red at 40 °C; change it with `buffer_scale: [15, 40]` under `heat_pump_card`. A buffer without sensors, radiators, or a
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
the AirPack4 and the HomEvap itself. So do the air purifier card (**Add card > Air purifier (Particle+)**) and the heating curve card (**Add card > Heating
curve (Rotenso Aquami)**, `zone: 2` for the second zone).

To change a page by hand, use **Take control** in the dashboard menu: it turns the generated pages into ordinary
editable cards, which no longer follow the integrations.

## Development

`dist/appliance-dashboards.js` is plain JavaScript, loaded as is; there is no build step.

```bash
npm test
```

`tests/fixtures/hass.json` holds the entities of the integrations, generated from their translation files,
plus a Particle+ on the same Thessla Green integration and the vCLU's Grenton sensors on MQTT.

## License

Apache License 2.0, see [LICENSE](LICENSE).
