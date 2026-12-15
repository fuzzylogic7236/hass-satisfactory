# Satisfactory dashboard cards

The **standalone cards** are bundled with Satisfactory for Home Assistant 2.2.0. The [Markdown and Auto-Entities examples](#markdown-and-auto-entities) also work on 2.1.0. Both sets discover entities automatically and work without a control token.

## Standalone cards

After installing the integration, restart Home Assistant and reload the browser. Open **Edit dashboard → Add card**, search for **Satisfactory** and select a card. Each has a visual editor. For YAML, choose **Manual** and paste one of the individual files below. To try all nine, paste [standalone-dashboard.yaml](standalone-dashboard.yaml) into the raw configuration editor of a **new, empty dashboard**. No additional HACS frontend packages are required.

| YAML | Card type | Useful settings |
|---|---|---|
| [Server](standalone/server.yaml) | `custom:satisfactory-server` | `show_session` adds world time with FRM. `show_recorder` adds the administrator export for all servers. |
| [Alerts](standalone/alerts.yaml) | `custom:satisfactory-alerts` | `severity` accepts `all` or `critical`. Critical events appear first. |
| [Power](standalone/power.yaml) | `custom:satisfactory-power` | Select a `circuit` such as `"0"` or omit it for all. `hours` defaults to 2. Use 0 to hide history or up to 48 for a longer chart. `show_switches` displays power switches. |
| [Production](standalone/production.yaml) | `custom:satisfactory-production` | `filter` accepts `all`, `short` or `extra`. Use `sort` with `net`, `made`, `efficiency` or `name`. Set `show_search: false` for a fixed filter. |
| [Resources](standalone/resources.yaml) | `custom:satisfactory-resources` | Group by recipe depth. Select an item for capacity and a sample recipe. Set `filter`, `sort` and `icons` in the editor. |
| [Factory](standalone/factory.yaml) | `custom:satisfactory-factory` | Set `category` to `all`, `getFactory`, `getGenerators` or `getExtractor`. Set `show_machines: false` for summary counts only. |
| [Fluids](standalone/fluids.yaml) | `custom:satisfactory-fluids` | `problems_only: true` limits the card to networks reporting a flow problem. |
| [Map](standalone/map.yaml) | `custom:satisfactory-map` | Choose `height` in pixels (240–1200), `default_zoom` (1–256), `show_search`, `show_layer_controls` and `layers`. |
| [Planner](standalone/planner.yaml) | `custom:satisfactory-planner` | Use an `item` name or class, a target `rate` per minute, `objective` of `inputs` or `power`, `miner` tier 1–3 and optional `surplus` reuse. |

**Native monitoring.** Server and Alerts work with the native API. Alerts adds factory problems when FRM is available. The other seven cards require FRM and a loaded save. A missing FRM connection leaves native monitoring available.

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

**Resource grid.** Search by item name or class and choose a make level. Raw inputs start at 0. Each manufacturing step increases the level by one above the deepest input. The catalog includes items outside your tracked sensors. Set `filter` to `all`, `active`, `short`, `extra` or `idle`. Within each level, `sort` accepts `name`, `made`, `net` or `efficiency`. Try this shortage view with the most negative balances first.

```yaml
type: custom:satisfactory-resources
title: Resource shortages
filter: short
sort: net
icons: symbols
```

The default `icons: frm` uses PNGs from the server's `FactoryGame/Mods/FicsitRemoteMonitoring/Icons/` folder. [Dedicated servers need PNGs copied from a client](https://docs.ficsit.app/ficsitremotemonitoring/latest/icons.html). Use `icons: local` for images named by class under `/config/www/satisfactory-icons/`, such as `Desc_IronPlate_C.png`. Missing images fall back to the same built-in illustrations as `icons: symbols`.

**Controls.** The supplied YAML leaves write controls hidden. Set `show_controls: true` on Power, Factory or Map after adding the FRM token to the integration. Power also requires `show_switches: true`. For machine switches, enable per-machine entities in the integration and leave `show_machines` enabled on Factory. Map pings are administrator-only. Keep credentials out of dashboard YAML.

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
| [Active alerts](cards/active-alerts.yaml) | Unreachable servers and unavailable worlds, tripped fuses, overloads, battery drain, item shortfalls and pipe problems. | Native + Auto-Entities, FRM for factory alerts |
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
