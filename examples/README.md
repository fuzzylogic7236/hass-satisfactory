# Satisfactory dashboard cards

Satisfactory for Home Assistant **v2.6.0** bundles **24 standalone cards** with visual editors. Try the [operations grid](grids/operations.yaml) for FRM or the [native grid](grids/native.yaml) for a server without mods. The [Markdown and Auto-Entities examples](#markdown-and-auto-entities) also work on v2.1.0. All examples work without a control token.

Use the [Map](standalone/map.yaml) to draw factory areas or select equipment groups. In the [Planner](standalone/planner.yaml), share a preset with your other dashboards. Both work with FRM and no MCP server. If you use Satisfactory MCP, see the [optional sync instructions](https://github.com/fuzzylogic7236/hass-satisfactory/blob/v2.6.0/README.md#optional-satisfactory-mcp-sync) and the [webhook automation example](satisfactory-mcp/ha-alert.yaml).

## Standalone cards

After installing the integration, restart Home Assistant and reload the browser. Open **Edit dashboard → Add card**, search for **Satisfactory** and select a card. Each has a visual editor. For YAML, choose **Manual** and paste one of the individual files below. To try the ten larger cards together, paste [standalone-dashboard.yaml](standalone-dashboard.yaml) into the raw configuration editor of a **new, empty dashboard**. No additional HACS frontend packages are required.

### Compare readings and respond to alerts

- **Native server** · Paste the [history grid](grids/history.yaml) into a Manual card. Both Trend cards compare the latest two hours with the previous two. The graph covers the latest period. The line below it shows both time-weighted averages and the signed difference. If history is incomplete, check Recorder and allow two full periods to accumulate.
- **FRM** · Use the [production grid](grids/production-insights.yaml). Replace Iron Plate with a tracked item from your save. The Bottleneck tile ignores short dips. The two tables separate sudden output drops from sustained negative balances. The Storage Depletion tile estimates when the first declining stock will run out. Stock readings refresh while the card is visible.
- **Automation** · Install the separate [blueprint pack](https://github.com/fuzzylogic7236/hass-satisfactory/tree/main/blueprints). For a native outage, choose **Server reachable** in **Mobile alert** and set a delay of 60 seconds. For production issues, choose the item's **Sustained shortfall** or **Production anomaly** sensor and a delay of 0. The integration already waits for confirmation. Select the entity under the correct server and save.

### Choose how many cards appear

Under **Settings → Devices & services → Satisfactory → Configure**, change **Dashboard card picker**, save and refresh your browser. The picker is shared across enabled servers and includes every card selected by any of them. Hidden cards still work in YAML, existing dashboards and visual editors. Recording profiles are configured separately.

| Level | What appears in Add card | Try it |
|---|---|---|
| Minimal | 5 cards with native readings | Paste the [Minimal grid](grids/minimal.yaml) into a Manual card. It uses Server, Metric, Trend, Alert Counter and Alerts. |
| Balanced | 12 cards | Try the [Balanced grid](grids/balanced.yaml) with FRM. Change Iron Plate to a tracked item. |
| Full (default) | All 24 cards | The [Operations grid](grids/operations.yaml) includes specialized cards for production lines, inventory and player locations. |
| Custom | Your selection, including none | For a short factory list, choose Server, Circuit, Production Target and Mini Map under **Cards for Custom only**. |

### Check data freshness

Expand **API health** on the [Server card](standalone/server.yaml) for the last successful read and individual endpoint issues. This uses the integration’s existing data and works with native HTTPS alone. Use this compact example when you want health without the full session details.

```yaml
type: custom:satisfactory-server
title: Server health
layout: compact
show_session: false
show_health: true
```

The health row is visible by default. Set `show_health: false` to hide it. A **Delayed** warning means the last successful scheduled sample is more than two poll intervals plus 20 seconds old. Inventory and other on-demand reads can stay idle until you open the relevant view. See [health and troubleshooting](../README.md#api-health-and-troubleshooting).

### Single-reading cards

Paste one of these examples into a **Manual** card or add a native [Grid card](https://www.home-assistant.io/dashboards/grid/) and select **Satisfactory** cards as its children. Use `square: false` to let each row fit its content. In a Sections view, each small card initially takes half a section and can be resized.

| Example | Card type | Choose in the editor |
|---|---|---|
| [Metric](standalone/metric.yaml) | `custom:satisfactory-metric` | Players, game state, tick rate, play time, phase or another preset. FRM adds clock, day, factory counts, `generator_health` (generators with any warning, counted once each) and `factory_efficiency` (mean productivity). **Other Satisfactory entity** uses an actual entity ID selected from the current server and save. |
| [Circuit](standalone/circuit.yaml) | `custom:satisfactory-circuit` | Select a circuit and a reading such as `load`, `headroom`, `peak_headroom`, `BatteryPercent`, `BatteryDifferential`, `runtime` (battery minutes while draining) or `reserve` (current and peak spare MW). |
| [Item](standalone/item.yaml) | `custom:satisfactory-item` | Enable `show_comparison` to show the prior five-poll output average. Choose a tracked `item` and one of `made`, `used`, `net`, `efficiency` or `coverage`. |
| [Machine](standalone/machine.yaml) | `custom:satisfactory-machine` | Enable per-machine entities, select a machine, then choose status, clock speed, productivity, draw or generator output where available. |
| [Pipe network](standalone/pipe.yaml) | `custom:satisfactory-pipe` | Select a `network` and a reading such as `fill`, `load`, `flow`, `status`, `supply`, `demand` or `tank`. |
| [Stock](standalone/stock.yaml) | `custom:satisfactory-stock` | Select a `source` of `stock`, `depot`, `containers` or `buffers` and a `target` item or building. Select the tile for inventory details. |
| [Production Target](standalone/production-target.yaml) | `custom:satisfactory-production-target` | Set a tracked `item` and a positive `target_rate` per minute. The value and thresholds use percent of the goal. |
| [Bottleneck](standalone/bottleneck.yaml) | `custom:satisfactory-bottleneck` | Finds the largest deficit among tracked items. Set `sustained_only: true` to require a continuous deficit for the configured duration. Thresholds use the size of the deficit, so a net rate of −13/min triggers a warning set to 10. |
| [Trend](standalone/trend.yaml) | `custom:satisfactory-trend` | Use `compare_previous: true` for a comparison in sparkline mode. Defaults to native `averageTickRate`. Choose a numeric preset or use `metric: entity` and select a numeric Home Assistant sensor for `entity`. Satisfactory sensors are limited to the selected server and active save. |
| [Mini Map](standalone/mini-map.yaml) | `custom:satisfactory-mini-map` | Set `center_x` and `center_y` in cm, or choose a `player` to follow. Set `default_zoom` (1–256), `height` (96–800 px) and `layers`. Tap for the interactive map. |
| [Player](standalone/player.yaml) | `custom:satisfactory-player` | Choose a `player` by name or ID, or leave it blank to prefer an online player. Use `metric: online` or `altitude`. Coordinates are in metres. Tap to locate the player. |
| [Production Line](standalone/production-line.yaml) | `custom:satisfactory-production-line` | Select a `recipe` and a `product` for `metric: rate`. Co-products are kept separate. Choose `running` or `standby` for machine counts. Tap to see all products. |
| [Alert Counter](standalone/alert-counter.yaml) | `custom:satisfactory-alert-counter` | Filter by `severity` of `all`, `critical` or `warning`. Tap to review matching problems. Includes native server outages. |
| [Storage Depletion](standalone/storage-depletion.yaml) | `custom:satisfactory-storage-depletion` | Set `source` to `stock`, `depot` or `buffers`. Pick a `target` or omit it to show the earliest estimated depletion. Thresholds use minutes. An estimate requires falling stock across samples while the game runs. Each further decline blends the latest rate with the prior forecast. |

**Ready-made grids.** Use [Native](grids/native.yaml) with no mod, [Factory](grids/factory.yaml) for FRM readings or [Compact](grids/compact.yaml) to combine tiles and summaries. The [Operations grid](grids/operations.yaml) combines all eight new cards and four new modes. Change Iron Plate and Motor to a tracked item and a recipe in your save. To use just the native API, try Trend and Alert Counter alongside the native Metric cards.

**Target selection.** Leave the selection on automatic for a preview, then choose the exact circuit, machine, player or item. A missing pinned target shows an unavailable message. Use the editor to select by ID when names are duplicated.

### Display and actions

Cards default to `theme: inherit`. Choose `theme: custom` for the Satisfactory palette and optionally set `accent_color: "#65cdb3"`. Set `background` independently to `inherit`, `transparent` or `custom` with a quoted six-digit `background_color`. The larger cards have a `layout` of `standard` (simple heading), `compact` (heading only with a title) or `full` (server and status header).

| Single-reading option | How to use it |
|---|---|
| `display` | Choose `tile`, `statistic`, `gauge`, `progress` or `sparkline`. Charts need a numeric value. |
| `orientation` and `icon_position` | Choose `horizontal` or `vertical`. Place the icon on the `left`, `right`, `top` or set it to `hidden`. |
| `show_icon`, `show_name`, `show_details` | Set any to `false` for a smaller tile. Mini Map has its own layout and uses `show_details` for map status. |
| `min` and `max` | Override the automatic gauge or progress scale. Without overrides, a known capacity or percentage takes priority, then the scale falls back to 0–100. |
| `threshold_direction` | Use `above` (default) or `below` for inclusive `warning` and `critical` limits. Critical takes priority. Override colors with `warning_color` and `critical_color`. |
| `hours` | Sparklines default to 2 hours and allow 1–48. Entity history depends on Recorder. Readings without a numeric entity keep up to 360 samples locally while the card is open. |
| `tap_action` | Keep `default` for details, choose `none`, open the FRM `map`, or use `navigate` with a local `navigation_path` such as `/lovelace/factory`. Entity cards also offer `more-info`. |

For example, this native tick rate gauge warns at 25 TPS and turns red at 15 TPS.

```yaml
type: custom:satisfactory-trend
metric: averageTickRate
display: gauge
min: 0
max: 30
threshold_direction: below
warning: 25
critical: 15
critical_color: "#e25353"
show_details: false
tap_action: more-info
```

### Larger cards

| YAML | Card type | Useful settings |
|---|---|---|
| [Server](standalone/server.yaml) | `custom:satisfactory-server` | `show_health` toggles API status. `show_session` shows native game state, phase, active schematic and save play time. FRM adds world time. `show_recorder` adds the administrator export for all servers. |
| [Alerts](standalone/alerts.yaml) | `custom:satisfactory-alerts` | `severity` accepts `all` or `critical`. Critical events appear first. |
| [Power](standalone/power.yaml) | `custom:satisfactory-power` | Select a `circuit` such as `"0"` or omit it for all. `hours` defaults to 2. Use 0 to hide history or up to 48 for a longer chart. `show_switches` displays power switches. |
| [Production](standalone/production.yaml) | `custom:satisfactory-production` | `filter` accepts `all`, `short`, `sustained`, `anomaly`, `gap` or `extra`. Use `show_comparison: false` to hide the previous average and output change. Use `sort` with `net`, `made`, `efficiency`, `coverage` or `name`. Set `show_search: false` for a fixed filter. |
| [Resources](standalone/resources.yaml) | `custom:satisfactory-resources` | Group by recipe depth. Select an item for capacity and a sample recipe. Set `filter`, `sort` and `icons` in the editor. |
| [Storage](standalone/storage.yaml) | `custom:satisfactory-storage` | Choose `source` from `stock`, `containers`, `depot` or `buffers`. Configure `filter`, `low_threshold` and `icons`. |
| [Factory](standalone/factory.yaml) | `custom:satisfactory-factory` | Set `category` to `all`, `getFactory`, `getGenerators` or `getExtractor`. Set `show_machines: false` for summary counts only. |
| [Fluids](standalone/fluids.yaml) | `custom:satisfactory-fluids` | `problems_only: true` limits the card to networks reporting a flow problem. |
| [Map](standalone/map.yaml) | `custom:satisfactory-map` | Choose `height` in pixels (240–1200), `default_zoom` (1–256), `show_search`, `show_layer_controls` and `layers`. Enable `animate_flow_direction` and `continuous_belt_pipe` independently. |
| [Planner](standalone/planner.yaml) | `custom:satisfactory-planner` | Use an `item` name or class, a target `rate` per minute, `objective` of `inputs` or `power`, `miner` tier 1–3 and optional `surplus` reuse. |

**Native monitoring.** Server and Alerts work with the native API. Alerts adds factory problems when FRM is available. The other eight larger cards require FRM and a loaded save. A missing FRM connection leaves native monitoring available.

**Common settings.** Set `title` to rename any card. To keep a card on one server, select it in the editor or set `entry` to the `sf_entry` value on **Server reachable** in **Developer tools → States**. Omit `entry` for automatic selection. Alerts, Production, Factory and Fluids accept `limit` from 1 to 100, defaulting to 10.

**Map layers.** Choose any combination of `players`, `trains`, `drones`, `vehicles`, `machines`, `generators`, `miners`, `switches`, `markers`, `pipes`, `belts`, `rails`, `nodes`, `slugs`, `artifacts`, `drop pods` and `stations`. For a small logistics map, try the following.

```yaml
type: custom:satisfactory-map
title: Logistics
height: 320
layers: [trains, drones, vehicles, rails, stations]
show_search: false
show_layer_controls: false
```

**Shared markers** (v2.3.0+). Choose **Browse markers** to search, hide categories or zoom to a saved location. Click a map point and choose **Add marker** to save it to Home Assistant or keep it in this browser. Shared edits need control access to the loaded save sensor. For original icon PNGs, permissions and storage, see [Map markers](../README.md#map-markers).

```yaml
type: custom:satisfactory-map
title: Shared locations
layers: [markers, players]
show_controls: true
```

With a configured FRM token, administrators can select a marker, adjust its ping altitude in centimetres and press **Ping**. Only the temporary ping goes into the game. Leave `show_controls` off to manage HA markers without sending pings.

**Belt and pipe map** (v2.3.0+). Both switches default to off. Zoom in and select a line for details. Arrows show belt orientation and estimated pipe direction. A pulsing pipe has flow with no reliable direction. See [Map](../README.md#map) for limits and color grouping.

```yaml
type: custom:satisfactory-map
layers: [belts, pipes, machines]
animate_flow_direction: true
continuous_belt_pipe: true
```

**Storage.** The [default example](standalone/storage.yaml) shows physical stock. Open any item to see where it is stored. Use `filter: falling` for depleting stock, Depot items or buffers after two readings. Containers, Depot and buffers support `low` and `full`. On containers those refer to slot occupancy. The default filter is `all`. The low threshold accepts 1–99 percent and defaults to 20. The card uses the same icon settings as Resources.

```yaml
type: custom:satisfactory-storage
title: Low Depot supplies
source: depot
filter: low
low_threshold: 25
icons: symbols
```

**Resource grid.** Search by item name or class and choose a make level. Raw inputs start at 0. Each manufacturing step increases the level by one above the deepest input. The catalog includes items outside your tracked sensors. Set `filter` to `all`, `active`, `short`, `gap`, `extra` or `idle`. Within each level, `sort` accepts `name`, `made`, `net`, `coverage` or `efficiency`. Use `gap` with `sort: coverage` for items whose maximum production falls below maximum demand. Try this shortage view with the most negative balances first.

```yaml
type: custom:satisfactory-resources
title: Resource shortages
filter: short
sort: net
icons: symbols
```

The default `icons: frm` uses PNGs from the server's `FactoryGame/Mods/FicsitRemoteMonitoring/Icons/` folder. [Dedicated servers need PNGs copied from a client](https://docs.ficsit.app/ficsitremotemonitoring/latest/icons.html). Use `icons: local` for images named by class under `/config/www/satisfactory-icons/`, such as `Desc_IronPlate_C.png`. Missing images fall back to the same built-in illustrations as `icons: symbols`.

**Controls.** The supplied YAML leaves write controls hidden. Add the FRM token in the integration and set `show_controls: true` on Power, Factory, Machine, Production Line or Map. Power also requires `show_switches: true`. For machine and line switches enable per-machine entities and leave `show_machines` enabled on Factory. Machine and Production Line also support `tap_action: toggle` with confirmation. A line switch affects every machine using the recipe, including machines producing other outputs. Viewing a production line works without per-machine entities. Map pings are administrator-only. Keep credentials out of dashboard YAML.

## Markdown and Auto-Entities

### Quick start

- **Native server only** — Start with [Server status](cards/server-status.yaml). It works with the built-in Markdown card and adds game time and pause status when FRM is available.
- **FRM without extra dashboard plugins** — Add [Factory activity](cards/factory-summary.yaml) and [Power reserves](cards/power-reserve.yaml). Both use the built-in Markdown card.
- **Full dashboard** — In HACS, search for [Auto-Entities](https://github.com/thomasloven/lovelace-auto-entities), download the dashboard card and refresh your browser. The examples use Auto-Entities for gauges, history and filtered lists. No other custom dashboard cards are required.

### Add one card

Open a dashboard you can edit and choose **Edit dashboard → Add card → Manual**. Replace the sample YAML with the contents of one file from [cards](cards/) and save. Repeat for any other cards you want. On GitHub, use **Raw** to copy just the YAML.

### Add all 13 cards

Create a **new, empty dashboard** in **Settings → Dashboards**. Open that dashboard, choose **Edit dashboard → ⋮ → Raw configuration editor**, paste [dashboard.yaml](dashboard.yaml) and save. This file defines a complete dashboard. Pasting it over an existing dashboard would replace that dashboard's configuration.

The three sections group server and machine health, power, and production and fluids. Empty filter results hide their cards. For example, the shortages list appears only when a tracked item has negative net production. Check **Server status** before interpreting an empty list. Some FRM readings take a few minutes to appear after a save loads.

### Card guide

| Card | What it shows | Requires |
|---|---|---|
| [Server status](cards/server-status.yaml) | Online status, session, player count and limit, tick rate and tier. FRM adds day, time and pause status. | Native |
| [Active alerts](cards/active-alerts.yaml) | Unreachable servers and unavailable worlds, tripped fuses, overloads, battery drain, peak risk, generator warnings, item shortfalls, production anomalies and pipe problems. | Native + Auto-Entities, FRM for factory alerts |
| [Factory activity](cards/factory-summary.yaml) | Producing versus total buildings, idle, standby and unpowered counts for factories, extractors and generators. | FRM |
| [Machines to check](cards/machine-issues.yaml) | Up to 12 machines with no power or missing configuration, with the last change. | FRM + Auto-Entities + per-machine entities |
| [Largest machine loads](cards/power-draw.yaml) | Eight largest individual power consumers in MW. | FRM + Auto-Entities + per-machine entities |
| [Power reserves](cards/power-reserve.yaml) | Spare MW, battery charge and estimated minutes until empty per circuit. A dash indicates missing data, no storage or no active discharge. | FRM |
| [Busiest circuits](cards/grid-load.yaml) | The six highest circuit loads. Gauges turn yellow at 75% and red at 90%. | FRM + Auto-Entities |
| [Power history](cards/power-history.yaml) | Six hours of generation, draw and capacity on one chart per circuit. | FRM + Auto-Entities + recorded power history |
| [Largest shortfalls](cards/shortages.yaml) | Eight most negative production balances per minute. A negative value means consumption exceeds production. | FRM + Auto-Entities |
| [Highest production](cards/top-output.yaml) | Eight highest positive production rates per minute. | FRM + Auto-Entities |
| [Low efficiency](cards/low-efficiency.yaml) | Eight lowest efficiencies below 80% of production capacity. | FRM + Auto-Entities |
| [Pipe warnings](cards/pipe-problems.yaml) | Low tanks, short supply, saturation and nearly empty networks, with the last status change. | FRM + Auto-Entities |
| [Busiest pipe networks](cards/pipe-load.yaml) | Six highest positive loads, measured from each network's busiest segment. | FRM + Auto-Entities |

### Tailor the Markdown and Auto-Entities cards

**One server.** By default the cards include all configured servers. Rankings compare all matching entities. Summary tables and history charts group readings by server. To focus on one server, find its **Server reachable** binary sensor in **Developer tools → States** and copy the `sf_entry` attribute.

- In the Markdown and history cards, put the ID between the quotes in `{% set entry = '' %}`.
- In the other cards, add `sf_entry` alongside `sf_source` and `sf_metric` in each `filter.include` rule. For example, edit the shortages filter as shown below, replacing the placeholder.

```yaml
attributes:
  sf_entry: "YOUR_CONFIG_ENTRY_ID"
  sf_source: getProdStats
  sf_metric: net
```

**One grid.** In the history card, set `grid_id` to the circuit sensor's `sf_id` as a quoted string such as `'0'`. Set `entry` too if several servers have that circuit number. Change `hours_to_show` to adjust the time span. All three recording profiles retain these power sensors by default. Other Recorder filters can still exclude them.

**More or fewer results.** Change `sort.count` on a ranked card. Edit the quoted `state` comparison on the efficiency card or the `severity` values on the circuit gauges to set your own thresholds. These values affect the display only.

**Missing items or machines.** Under **Settings → Devices & services → Satisfactory → Configure**, use **Always track** for items you consume without producing. Enable **Create per-machine sensors and controls** for the two individual machine cards. Live cards still work when their entities are excluded from Recorder.

**Missing Auto-Entities.** If you see `Custom element doesn't exist: auto-entities`, confirm that Auto-Entities is installed in HACS and its JavaScript resource is loaded in Home Assistant, then refresh the browser.
