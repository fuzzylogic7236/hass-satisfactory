# Satisfactory for Home Assistant

Connect a dedicated server through its native HTTPS API. **Ficsit Remote Monitoring (FRM) is optional and off by default.** The native setup needs no game mods, MQTT broker or FRM token.

| Setup | What Home Assistant gets |
|---|---|
| Native HTTPS | Server reachability, players and limit, session, tech tier, tick rate, running and paused states, game phase, active schematic and save play time |
| Native + FRM, no token | World status and clock, circuits, fuses, storage batteries, production, machine diagnostics, storage, Dimensional Depot, fluid buffers, fluid networks, interactive map and planner |
| Native + FRM, control token | Power switches and priorities, machine and production line controls, chat notifications and administrator map pings |

The integration domain is `satisfactory`. It uses local polling and connects to one host per configuration entry. Add another entry for another server.

**New in v2.7.0** · Explore [factory and player history](#postgresql-history-in-operations) in Operations with a compatible Satisfactory MCP archive. The optional read-only connection works independently of Recorder and [shared item sync](#optional-satisfactory-mcp-sync).

Compare [native trends](examples/grids/history.yaml), spot [production drops and lasting deficits](#production-monitoring) with FRM and smooth storage forecasts. The optional [automation pack](#automation-blueprints) includes seven blueprints for lighting, voice, Home Assistant alerts and phone actions.

## Install or upgrade

Use Home Assistant 2025.6 or newer. Choose **one** installation method.

- **Marketplace** — In **Settings → Marketplace → Add from link**, enter [the repository URL](https://github.com/fuzzylogic7236/hass-satisfactory). Install **Satisfactory** as an integration.
- **HACS** — Under **HACS → ⋮ → Custom repositories**, enter `https://github.com/fuzzylogic7236/hass-satisfactory`, select **Integration**, add it and download **Satisfactory**.
- **Manual** — Download `hass-satisfactory-<version>.zip` from the [latest release](https://github.com/fuzzylogic7236/hass-satisfactory/releases/latest) and extract its `custom_components` folder into your HA configuration directory. You can also copy the entire [custom_components/satisfactory](custom_components/satisfactory) directory including `frontend/` to `/config/custom_components/satisfactory/`. Check for `/config/custom_components/satisfactory/manifest.json`.

Restart Home Assistant and reload the browser. HACS and Marketplace download the version published to GitHub. Local changes are available immediately through the manual method.

**Upgrading from 1.x** — Back up your configuration, update the integration files and restart. Keep your existing configuration entry. Native sensor IDs are unchanged. The first observed matching world inherits the previous grid, fuse, factory count and map IDs. Existing controllable power switches migrate when controls are enabled. Other saves use independent IDs. Keep any manually installed legacy card resource only for dashboards that still use it.

## PostgreSQL history in Operations

Version 2.7 adds **Operations → History** for administrators with a configured Satisfactory MCP archive. Choose a period, optionally set an end time, and select a view. Metrics include the previous period and recorded extremes. Inventory projections use up to an hour of recent readings and stop when samples are missing. Player heatmaps use the same world coordinates as the live map. Areas are the saved areas and equipment groups on the MCP service. Edits only synchronize when you separately enable pairing.

The MCP collector writes independently of Home Assistant. Recorder and existing HA cards keep working with their current settings. Paused worlds omit factory readings. Sessions are estimates from FRM online observations, scoped to one world and character actor. A respawn or name change can split a player’s history. Heatmaps count observations over the last 90 days. They cannot attribute construction or outages to a player.

For a private installation, save a separate read-only archive token on the backend in `/config/satisfactory_history.json`. Match each lowercase game host and native port to an HTTPS MCP hostname and its token. The file must be readable by HA Core. Use restrictive permissions. Keep it out of www, dashboards and source control.

```json
{
  "game.example.net:7777": {
    "host": "monitor.example.net",
    "token": "REPLACE_WITH_THE_PRIVATE_HISTORY_TOKEN"
  }
}
```

For a private CA place only the verified public root at `/config/ssl/satisfactory-mcp-ca.crt`. Reload the integration and refresh the browser. The history connection has its own endpoint and credential. It grants no commands or shared edits. Remove the matching entry and reload to disable it. Keep backups of the private file and the public certificate when changing hosts.

## Optional Satisfactory MCP sync

With FRM enabled, administrators can share saved items in Home Assistant without an MCP server. In **Map → Factory areas and equipment groups**, draw a polygon and optionally set an altitude range in centimetres. A group holds the exact equipment IDs selected on the map. In **Planner → Shared inputs**, share the current inputs or copy a selected local preset. Private pins and other local presets stay in that browser.

To pair with Satisfactory MCP, first back up Home Assistant including `.storage`. Update Satisfactory through HACS, restart Home Assistant and refresh the frontend. Keep the current Satisfactory configuration entry.

1. Ensure both services use the same Satisfactory hostname and native port and have FRM enabled. The game control token is optional. Sync only exchanges saved objects for the loaded save.
2. If the MCP HTTPS server uses a private CA, put the verified **public** root PEM in `/config/ssl/satisfactory-mcp-ca.crt`. The integration loads it for this connection only. Restart or reload the entry after changing it.
3. In the MCP guest's private console, run `factory-setup --pair`. Under **Settings → Devices & services → Satisfactory → Reconfigure**, enable sync and enter the displayed MCP hostname, paired server identifier and sync token. Use one HA entry per peer. Keep tokens out of dashboards and chat.
4. Review the first merge in **MCP → Approvals**. The dashboards sync about every 30 seconds after approval. Each new save needs an initial review. Independent edits merge on reconnect. Conflicting versions, including deletions, stay out of use until you choose a version in **Approvals**.
5. To disconnect, uncheck sync and run `factory-setup --unpair` in the MCP guest. Both copies stay in place. Restore matching files and HA storage together if rolling back to v2.5.0.

The dashboards exchange shared markers, polygons, groups and planner inputs. Each keeps its own credentials, history, permissions, automation settings and alerts. Pairing cannot send game commands. The optional [webhook automation](examples/satisfactory-mcp/ha-alert.yaml) receives notifications separately. Use a long random `satisfactory_mcp_webhook` secret in `secrets.yaml`, then configure the HTTPS webhook in the MCP console and enable delivery in MCP Settings.

## Connect the server

1. Claim and start the server. Open **Settings → Devices & services → Add integration → Satisfactory**.
2. Enter the hostname or IP address without a URL scheme or path. The native HTTPS port defaults to **7777**. Use the game client password, or leave it blank for a server that permits passwordless client login. The integration requests client privileges. It reuses the bearer token until rejected.
3. Enable certificate verification when Home Assistant trusts the server certificate and it matches the hostname. Many servers start with a self-signed certificate. Verification is disabled by default for compatibility. An unverified connection can expose credentials to an impersonator. Use a trusted private network.
4. For factory readings, install [FRM](https://docs.ficsit.app/ficsitremotemonitoring/latest/) on the server, enable its [web server](https://docs.ficsit.app/ficsitremotemonitoring/latest/config/current/config.html) and enable FRM in the integration. The FRM port defaults to **8080** on the same host. Start with the token blank. FRM requires Satisfactory Mod Loader on joining PCs.
5. Check **Server reachable**, **Connected players** and **Tick rate**. With FRM enabled, check **World ready** and at least one circuit after a save loads.

**Network access** — Allow the Home Assistant host to reach the game's HTTPS port and, if enabled, the FRM HTTP port. Keep FRM private. The mod sends HTTP in clear text. The integration attaches the token only to write requests. Game credentials and the control token stay on the HA backend. Use Home Assistant permissions carefully. Users who can read the loaded save sensor can request map and planner data, including player positions. Users with access to control entities can change the game.

### Changing settings

Use **Reconfigure** on the integration entry to change address, ports, certificate verification, FRM or credentials. Blank credentials on the same host retain the saved values. Use the clear checkboxes to remove them. Changing the host clears saved credentials unless you supply replacements.

Use **Configure** for polling, entity options, the [dashboard card picker](#dashboard-card-picker) and the [recording profile](#recording-profiles). Enter the server hostname or IP separately from the port. Use separate ports for native HTTPS and FRM HTTP.

| Group | Default | Minimum |
|---|---:|---:|
| Native server | 15 s | 10 s |
| Session, circuits and switches | 15 s | 10 s |
| Production, machines, static map data | 60 s | 30 s |
| Pipe networks | 300 s | 60 s |
| Moving objects on a visible map | 5 s | 5 s |

Each API endpoint refreshes independently. A failed map poll leaves power monitoring operational. The native API must connect at setup. FRM starts in the background, so enabling it on a server without the mod initially leaves only the native readings and session diagnostics. A slow legacy map snapshot remains available even without the interactive map open.

### Production monitoring

With FRM enabled, open **Configure** on the server entry. The integration uses the existing production poll for each tracked item. The new readings work with read-only FRM even when the dashboard is closed.

| Reading | When it changes | How to use it |
|---|---|---|
| **Shortfall** | Net production is negative on the latest poll. | See the current imbalance immediately. |
| **Sustained shortfall** (`sustained_shortage`) | Each valid net rate stays negative for at least **5 minutes**. Choose 1–120 minutes. A nonnegative reading resets the timer. | Select **Only sustained shortfalls** in Bottleneck or use the binary sensor in Factory watch. The `shortfall_minutes` attribute gives whole minutes. |
| **Production anomaly** (`production_anomaly`) | Output falls **30%** or more below the average of five previous positive readings for two consecutive polls. Choose 1–100%. | Check for power loss, input starvation or a full output. The alert keeps the same `baseline_rate` until the drop falls below the threshold. `drop_percent` measures the loss from that baseline. |

For example, after five polls at 100/min, readings of 65 and 60/min trigger a 40% drop alert. At 75/min the alert clears. The **Production** table also compares output against a rolling average of the previous five readings, including zeros. The **Produced** sensor exposes `previous_average` and, for a positive average, `change_percent`. The rolling comparison changes as new readings arrive, even during an alert.

Try the [production grid](examples/grids/production-insights.yaml). Filter **Production** by **Sustained shortfalls** or **Production anomalies**. Alerts and Alert Counter count a lasting deficit once. A simultaneous output drop is a separate warning.

Analysis starts fresh after reload, a save switch, a pause, a failed session or production poll, or a gap longer than three production intervals. Missing items lose their history. Missing rates interrupt the affected calculation. Anomaly detection needs five fresh readings before it can evaluate a drop. Use **Always track** for items you still want to follow when output and capacity both reach zero. All decisions happen on polls, so a slow interval delays detection.

### Automation blueprints

The [blueprint guide](blueprints/README.md) covers installation, example automations and recommended sensors. Extract `satisfactory-automations.zip` into the Home Assistant configuration directory alongside `configuration.yaml`, or copy [individual YAML files](blueprints/automation/satisfactory/) into `/config/blueprints/automation/satisfactory/`. Reload automations, then open **Settings → Automations & scenes → Blueprints** and create an automation. HACS updates the integration separately. Installing the pack leaves all actions inactive until you create an automation.

| Goal | Native HTTPS | Additional choices with FRM |
|---|---|---|
| Lighting | Pioneer beacon for player arrivals and departures | Office sky for in-game daylight and Grid backlight for power warnings |
| Voice | Piper announcer for player counts and connectivity, Factory briefing for server status and tech tier | Clock and grid briefings, shortfalls, production drops and other factory warnings |
| Alerts | Factory watch for a persistent notification or Mobile alert for a phone alert on a server outage | Watch a specific item, grid, generator or pipe problem |

**Mobile alert** lets you open a local dashboard, acknowledge the alert or request one reminder. It requires a [Companion App notification action](https://companion.home-assistant.io/docs/notifications/actionable-notifications/). No blueprint needs a game control token.

### Dashboard card picker

In **Settings → Devices & services → Satisfactory → Configure**, choose **Dashboard card picker**. Save, refresh your browser or reopen the companion app, then select **Edit dashboard → Add card** and search for Satisfactory.

| Level | Cards shown | Selection |
|---|---:|---|
| [Minimal](examples/grids/minimal.yaml) | 5 | Server, Alerts, Metric, Trend and Alert Counter. All support native HTTPS. |
| [Balanced](examples/grids/balanced.yaml) | 12 | Minimal plus Power, Production, Factory, Map, Storage, Circuit and Item. These seven need FRM. |
| Full (default) | 24 | All standalone cards and their visual editors. |
| Custom | 0–24 | Select individual cards under **Cards for Custom only**. Clear the list to hide all Satisfactory picker entries. |

Only **Custom** uses the individual list. Home Assistant has one shared picker, so it combines the selections of all enabled servers. If one entry uses Full, all 24 appear. Choose the same level on each server for a uniform list.

The level affects discovery only. Existing dashboards, manual YAML, visual editors and the built-in Operations dashboard continue working. Polling, permissions and the recording profile remain independent.

### API health and troubleshooting

Expand **API health** in Operations → Overview or the [Server card](examples/standalone/server.yaml). Each row shows the last successful read, response time, polling interval and consecutive failures. Problems appear first. Set `show_health: false` to hide the panel on a Server card. Affected tiles show a short warning for missing or delayed data.

| What you see | What to check |
|---|---|
| Login rejected | Review the game client password in **Reconfigure**. The optional FRM token is for controls. |
| Native API unavailable | Check the server, hostname, HTTPS port and certificate settings. |
| Waiting for a save | Check that a world has loaded. Basic server monitoring uses native HTTPS alone. |
| An FRM source is unavailable | Check the FRM web server and HTTP port. Other endpoints continue polling independently. |
| Delayed | No successful scheduled read for two polling intervals plus 20 seconds. Check server load and HA logs before relying on the old value. |
| Last read OK | The last on-demand request succeeded. Open its view to refresh it. Idle sources do not trigger a delay warning. |
| Home Assistant disconnected | Cards hide old readings and resume when the connection returns. |

Visible cards share a health request about every 15 seconds per server and save on a Home Assistant connection. It reads counters in memory without polling the game or creating new entities. Counters reset on integration reload. Changing saves clears the previous world's data. Native health requires read access to **Server reachable**. Factory details also require read access to **Loaded save**. Administrators can see both.

For support, open the Satisfactory entry’s menu under **Devices & services** and select **Download diagnostics**. The integration supplies polling settings, timings, endpoint status, and entity and row counts. It omits hostnames, passwords, tokens, player and save names, coordinates, item lists, raw payloads and exception messages. Review the complete Home Assistant file before sharing.

## Recording profiles

**Balanced is the default for new and existing servers.** Change it per server under **Settings → Devices & services → Satisfactory → Configure → Recording profile**. The profile controls which numeric sensors offer [long-term statistics](https://developers.home-assistant.io/docs/core/entity/sensor/#long-term-statistics). To also reduce the number of states saved in history, apply the generated [Recorder exclusions](https://www.home-assistant.io/integrations/recorder/#configure-filter) below. The integration leaves your Home Assistant configuration files untouched.

| Profile | History kept after applying the generated YAML |
|---|---|
| **Minimal** | Native readings except save play time, world readiness, loaded save, pause status, circuits, batteries, power controls, peak capacity risk and generator, fuse, overload, battery drain, item shortage, sustained shortfall, production anomaly and pipe alerts |
| **Balanced** (default) | Minimal plus tracked item production, consumption, net rates, efficiency and demand coverage, factory, extractor and generator summaries, day and days since last death |
| **Detailed** | Balanced plus individual machine, extractor and generator telemetry, machine and recipe controls, machine inventory and tank readings, pipe network details, game clock and native and FRM play times |

All three profiles leave live readings, controls, automations and polling unchanged. **Detailed** keeps history for the entities you enable. Individual machines still require **Create per-machine sensors and controls**. The legacy map entity is excluded in every profile. Map lists, coordinates, the aggregate production dictionary and dashboard metadata stay available live and are omitted from recorded attributes even before you apply the YAML.

The new binary alerts are included in all three profiles. The rolling averages, percentages and elapsed minutes are live attributes excluded from Recorder. Storage inventories stay out of Recorder in every profile. After upgrading, regenerate your exclusions to include the new native save play time sensor in Minimal and Balanced. The exclusion list uses your current Home Assistant entity IDs.

### Generate and apply Recorder YAML

1. Wait for discovery to finish. If you use FRM, load the save and wait for the first factory and pipe updates. A native-only installation normally needs no exclusions.
2. As a Home Assistant administrator, open the Satisfactory dashboard and select **Overview → Download Recorder YAML**. The file `satisfactory-recorder.yaml` contains one combined `recorder.exclude.entities` list for **all** configured Satisfactory servers, using each server's saved profile. It reads the actual entity IDs from Home Assistant's entity registry, including renamed entities and registered inactive saves. It uses no wildcards.
3. Review the file. If you have no `recorder:` block, copy the generated block into `configuration.yaml`. If you already have one, copy the IDs and their **Begin/End Satisfactory exclusions** comments into its `exclude.entities` list. Replace previous Satisfactory exclusions and preserve all unrelated settings. Use only one `recorder:` block. With `recorder: !include recorder.yaml`, edit the included file and omit the outer `recorder:` key. If the export reports zero exclusions, remove any previous Satisfactory exclusions and skip adding an empty list.
4. Run **Developer tools → YAML → Check configuration**, then restart Home Assistant. Check **History** for new samples from a retained sensor such as **Tick rate**. Existing Recorder include rules or other exclusions can also affect which entities have history.

Without the dashboard, run the following action in **Developer tools → Actions** as an administrator. Use the contents of the returned `yaml` field. The response also reports `server_count` and `excluded_count`.

```yaml
action: satisfactory.get_recorder_yaml
data: {}
```

The export is a snapshot. **Regenerate it** after changing profiles, enabling more entities, adding a save, renaming entities or discovering new machines or pipes. Remove obsolete exclusions when moving to a more detailed profile so the newly selected entities can accumulate history. Applying the file does not erase existing history or statistics.

## Dashboard

Choose individual [standalone cards](#standalone-cards) for your own dashboard or use the [operations dashboard](#built-in-operations-dashboard) for an all-in-one view. Both ship in the integration. The [example gallery](examples/README.md) also includes 13 alternatives using Home Assistant Markdown and Auto-Entities.

### Standalone cards

Open an editable dashboard, select **Edit → Add card** and search for **Satisfactory**. Each card has a visual editor. The integration registers the cards automatically. You can mix them with native Home Assistant cards without a separate frontend download, manual resource entry or Auto-Entities.

Use [picker levels](#dashboard-card-picker) to choose how many cards appear and [API health](#api-health-and-troubleshooting) to check polling. Full keeps all 24 cards visible after an upgrade. For a compact native dashboard, try the [Minimal grid](examples/grids/minimal.yaml).

**Server**, **Alerts**, **Alert Counter** and the native readings in **Metric** and **Trend** work with native HTTPS alone. Factory, inventory and map data require FRM with a loaded save. All 24 cards work without a control token. If you run multiple servers, select the intended server in each card's editor.

#### Themes and layout

Cards follow Home Assistant's active light or dark theme by default, including card backgrounds, borders, typography and status colors. Select **Theme → Custom · Satisfactory** for the dark Satisfactory palette and an editable accent color. The map keeps its terrain and in-game marker colors. The Operations dashboard also accepts `theme` and `accent_color` in its strategy YAML.

For the ten larger cards, **Standard** uses a simple heading. **Compact** tightens spacing and removes the default heading. Supply a title if you still want one. **Full** shows the server, title and connection status. Use `theme: custom` and `layout: full` together to keep the previous presentation.

#### Single readings in a Home Assistant grid

Mix the 14 small cards in a [Grid card](https://www.home-assistant.io/dashboards/grid/) or a Sections view. **Metric**, **Circuit**, **Item**, **Machine**, **Pipe network** and **Stock** each show one reading. These eight cards add goals, history, location and diagnostics.

| Card | What it shows |
|---|---|
| [Production Target](examples/standalone/production-target.yaml) | Current output as a percentage of your per-minute goal for a tracked item. |
| [Bottleneck](examples/standalone/bottleneck.yaml) | Largest negative net rate. Use `sustained_only: true` to ignore short dips. |
| [Trend](examples/standalone/trend.yaml) | A numeric Satisfactory or Home Assistant sensor and its Recorder history. Defaults to native tick rate over two hours. |
| [Mini Map](examples/standalone/mini-map.yaml) | A fixed area or a player to follow, with selectable layers and zoom. Tap to open the interactive map. |
| [Player](examples/standalone/player.yaml) | Online status, coordinates and altitude. Tap to locate the player on the map. |
| [Production Line](examples/standalone/production-line.yaml) | Output for a selected product, producing machines or standby count across one recipe. Tap to inspect all products. |
| [Alert Counter](examples/standalone/alert-counter.yaml) | All active alerts or only warnings or critical alerts. Tap for the matching issues. |
| [Storage Depletion](examples/standalone/storage-depletion.yaml) | Estimated time to empty for one item or buffer, or the earliest depletion in the selected inventory. |

**Circuit** adds **Battery runtime** (`metric: runtime`, minutes while draining) and **Power reserve** (`metric: reserve`, spare MW with the peak margin below). **Metric** adds **Generator health** (`generator_health`, generators with warnings out of the total) and **Factory efficiency** (`factory_efficiency`, average reported productivity).

Choose **Tile**, **Statistic**, **Gauge**, **Progress bar** or **Sparkline** for single readings. Adjust the orientation, icon placement, label, secondary details, scale and threshold colors. Choose a theme background, a custom color or transparency. The Mini Map has its own map settings and shares the background and tap options.

**History.** Sparklines for numeric entities use Home Assistant history. If history is empty, check Recorder exclusions. Calculated values without a numeric entity and inventory readings use recent samples held in the open card. They reset when the card is reloaded. No additional Recorder configuration is required for live values.

In **Trend**, enable **Compare average with the previous period** (`compare_previous: true`) with the sparkline display. For `hours: 2`, it charts the latest two hours and shows the time-weighted average, the previous two-hour average and their difference in the reading's units. It requests both periods together. Unknown intervals or missing starting values prevent a comparison. Try the [native history grid](examples/grids/history.yaml) with tick rate and player counts.

Start with this native-only grid.

```yaml
type: grid
columns: 2
square: false
cards:
  - type: custom:satisfactory-metric
    metric: numConnectedPlayers
  - type: custom:satisfactory-metric
    metric: averageTickRate
```

Try the [operations grid with all eight additions and four modes](examples/grids/operations.yaml), [native server grid](examples/grids/native.yaml), [factory grid](examples/grids/factory.yaml) or [compact and custom example](examples/grids/compact.yaml). The [tile guide](examples/README.md#single-reading-cards) covers selectors, actions and thresholds.

#### Larger cards

| Card | What you can configure |
|---|---|
| [Server](examples/standalone/server.yaml) | Players, tick rate, tier, game state, phase, schematic, play time and optional administrator Recorder export |
| [Alerts](examples/standalone/alerts.yaml) | Severity and maximum rows. Server outages, overloads, tripped fuses and nuclear alarms are critical. Other active problems are warnings. |
| [Power](examples/standalone/power.yaml) | One circuit or all circuits, current and peak headroom, battery charge and discharge estimates, 0–48 hours of history and optional power switches |
| [Production](examples/standalone/production.yaml) | Item search, output comparisons, shortfall, anomaly, surplus or demand coverage filters, sorting and row limit |
| [Resources](examples/standalone/resources.yaml) | Illustrated grid of raw materials and manufactured items grouped by production steps, with live balances and recipe details |
| [Storage](examples/standalone/storage.yaml) | Physical stock, containers, Dimensional Depot and fluid buffers with search, fill filters and depletion estimates |
| [Factory](examples/standalone/factory.yaml) | Building type, summary or individual machines, recipe groups, optional standby controls and row limit |
| [Fluids](examples/standalone/fluids.yaml) | Fill, load, peak flow and supply estimates with optional problem-only filtering and row limit |
| [Map](examples/standalone/map.yaml) | Search, marker categories, shared and private markers, height, zoom, layers, animated flow, continuous belts and pipes, and optional pings |
| [Planner](examples/standalone/planner.yaml) | Starting material, rate, optimization goal, miner tier and surplus reuse |

To embed just the interactive map, add a **Manual** card with this YAML.

```yaml
type: custom:satisfactory-map
title: Factory map
height: 500
default_zoom: 2
show_search: true
show_layer_controls: true
animate_flow_direction: true
continuous_belt_pipe: true
layers: [players, trains, generators, machines, markers, belts, pipes]
```

To try the ten larger cards together, paste the [standalone dashboard YAML](examples/standalone-dashboard.yaml) into the raw configuration editor of a **new, empty dashboard**. For setup and YAML options, see the [standalone examples](examples/README.md#standalone-cards).

Game controls start hidden on standalone cards. To expose them, configure an FRM token under **Reconfigure** and enable **Show game controls** in the relevant card editor. **Power** also requires **Show power switches**. Individual machines and recipe groups require per-machine entities under **Configure**. Map pings require an HA administrator. Card display options do not change permissions or polling intervals. Machine and Production Line can show a separate switch or use `tap_action: toggle` on the tile itself. Both ask for confirmation. Production Line can display output without enabling machine entities.

If the cards are missing from the picker after upgrading, restart Home Assistant and reload the browser. Check that `/satisfactory-ui/dashboard.js` and `/satisfactory-ui/cards.js` load. The old `custom:satisfactory-map-card` from 1.x remains a separate legacy resource.

### Resource grid

Open **Resources** in the operations dashboard or add **Satisfactory • Resources** to an existing dashboard. The grid combines the current save's [FRM production readings](https://docs.ficsit.app/ficsitremotemonitoring/latest/json/Read/getProdStats.html), resource nodes and machine recipe catalog. It includes items you only consume, idle items and items outside your entity tracking list. The grid creates no additional HA entities or Recorder history.

```yaml
type: custom:satisfactory-resources
title: Resource catalog
filter: all
sort: name
icons: frm
```

**Make level** measures recipe depth. Level 0 includes extracted resources and ingredients with no machine producer in the catalog. A product is one level above its deepest ingredient. For example, iron ore → iron ingot → iron plate gives levels 0 → 1 → 2. The shallowest known route wins when several recipes exist, including locked alternatives. A production cycle without a known starting point and items with no recipe or raw source appear under **Unclassified**. Levels are independent of HUB milestones.

Each tile shows output, consumption and net change per minute, plus efficiency and coverage of maximum demand. Negative balances are red. A dash means the reading is missing or the percentage is undefined. Select an item for its capacity, maximum demand, potential shortfall, transport type and a possible recipe with inputs and nominal output per machine. This recipe can differ from the one running in your save.

**Item images** default to the [FRM icon system](https://docs.ficsit.app/ficsitremotemonitoring/latest/icons.html). The browser requests visible images through the authenticated HA backend. Dedicated servers do not generate these files automatically. To use the game images, run FRM on a game client, then copy its generated PNGs into `FactoryGame/Mods/FicsitRemoteMonitoring/Icons/` in the server installation, preserving the file names and capitalization. Alternatively, put the PNGs in `/config/www/satisfactory-icons/` on HA and choose `icons: local`. Files in HA's `www` folder are publicly accessible to anyone who can reach that URL. Built-in illustrations appear when PNGs are missing. Choose `icons: symbols` to skip image requests completely.

### Storage

Open **Storage** in Operations or add **Satisfactory • Storage** from the card picker. Select a tile for more detail. The card uses read-only FRM access and the same image options as Resources.

| View | What it measures |
|---|---|
| **Stock** | Quantities summed across [storage containers](https://docs.ficsit.app/ficsitremotemonitoring/latest/json/Read/getStorageInv.html). Select an item to see its containers and coordinates. |
| **Containers** | Occupied and free slots per building. Partially filled stacks still use a slot. Search by building or contents. |
| **Dimensional Depot** | Each item's quantity and its [Depot limit](https://docs.ficsit.app/ficsitremotemonitoring/latest/json/Read/getCloudInv.html), kept separate from physical stock. |
| **Buffers** | [Fluid volume and capacity](https://docs.ficsit.app/ficsitremotemonitoring/latest/json/Read/getFluidBuffer.html) in m³, plus instantaneous inflow, outflow and flow limit in m³/min. |

**Empty in** uses the observed rate after two comparable readings. Each further drop gives equal weight to the latest rate and the previous smoothed rate. For example, consecutive losses of 20 and 40 plates/min give a forecast rate of 30/min, so 600 plates would last about 20 minutes. Open a tile for the observed rate, forecast rate and number of intervals. A flat reading or refill ends the forecast. Transfers and manual withdrawals affect it. A changed container set or fluid, failed source, pause, save change or gap over three factory intervals interrupts the comparison.

The card requests data only while visible. Viewers of the same save share one snapshot per factory interval (60 seconds by default). Each source can fail independently. Missing limits appear as a dash. The integration creates no inventory entities or history for this card.

### Built-in operations dashboard

Create an **empty** dashboard under **Settings → Dashboards**. Open **Edit dashboard → ⋮ → Raw configuration editor** on the new dashboard and use the following YAML.

```yaml
strategy:
  type: custom:satisfactory-ops
  title: Factory
```

The strategy builds the dashboard automatically. With native monitoring alone it displays a server overview. Once FRM reports a loaded save it also displays **Power**, **Production**, **Resources**, **Storage**, **Machines**, **Fluids**, **Map** and **Planner**. Select the server in the header when multiple entries are present. To embed the same interface in an existing dashboard, add a manual card.

```yaml
type: custom:satisfactory-ops
```

The card also accepts an optional `entry` containing the HA config entry ID. Scripts are registered by the integration. If the dashboard reports an unknown strategy or card, hard-refresh the browser and check that `/satisfactory-ui/dashboard.js` loads. The 1.x [standalone map card](www/satisfactory-map-card.js) and its manual `/local/` resource are unnecessary for this dashboard.

### Monitoring and alerts

- **Power** compares capacity with current consumption and maximum demand on each grid. Negative peak headroom sets the `peak_risk` binary sensor even when current draw is safe. The planner compares estimated load with both margins. Battery estimates show time to full while charging and time to empty while discharging.
- **Production** tracks produced, consumed and net rates, efficiency, demand coverage and current shortages. Coverage divides maximum output by maximum demand. With 150/min capacity and 300/min maximum demand, coverage is 50% and the potential gap is 150/min, even if current output and consumption are equal. The `coverage` sensor includes `max_production`, `max_consumption` and `potential_shortfall` attributes. Missing or zero demand gives unknown coverage. Select **Below maximum demand** in Production or Resources to find gaps.
- **Item tracking** defaults to items with current or potential production. Set **Always track** to a comma-separated list of item names or class names to include resources you only consume. Explicit inclusions override exclusions. Disable automatic tracking for a short allowlist.
- **Machines** reports building counts, power shards and Somersloops. Configured idle machines can show possible input shortages or full outputs based on reported ingredients and inventory. These are clues to investigate. A machine can have both conditions. Enable per-machine entities to search by recipe, grid or symptom, show only machines with diagnostics or find the largest reported consumer on each grid.
- **Generators** reports low reserves, low supplemental fluid and nuclear alarms. The warning threshold is 10% of a reported fuel stack or supplement tank. On older payloads without a fuel inventory, an empty burn only triggers a fuel warning if a fueled generator cannot start. Select the individual machine status for fuel type, waste amounts and reactor warnings where reported. The summary counts and `generator_warning` binary sensor work with individual entities disabled.
- **Fluids** groups pipes by game network ID, with a connectivity fallback for older payloads. The busiest observed segment supplies the peak flow reading. Supply and demand are estimates for directly attached machinery. Tank, saturation and shortfall warnings are diagnostic indicators. Pumps, buffers and head lift can affect actual delivery.
- **Save changes** use the FRM session name as the save identity. Same-name saves share history. Inactive saves go unavailable. Automatic cleanup drops objects observed during the current run after five minutes of confirmed absence in the active save. A failed poll resets the absence timer. Disable cleanup in Configure to keep these entities.

### Map

Drag to pan. Pinch with two fingers to zoom around the point between them, or use the scroll wheel or zoom buttons. Lift one finger to keep panning. Tap or click a marker for details.

Layer switches cover machines, players, trains, belts, rails, pipes, drones, vehicles, resources, collectibles and more. Filter nodes by purity and availability. Layer preferences, private pins and planner presets are stored per HA user, server and save in this browser.

#### Map markers

On the standalone Map card or the operations Map tab, select **Browse markers** to enable the **Markers** layer. Search by name, description, source, category or icon. Select a result to center the map and zoom in. **Visible categories** filters both the list and map. **Show all** resets that filter. These filters apply only in this browser.

Choose a point on the map and select **Add marker**, or use **Browse markers → New marker** to start at the map center. Enter a name, notes, category, color, icon and world coordinates in centimetres. X and Y specify the map position. Altitude Z starts at zero on empty terrain or uses the selected object's height. Negative elevations are valid.

| Source | Where it lives | What you can do |
|---|---|---|
| In game | [FRM map markers](https://docs.ficsit.app/ficsitremotemonitoring/latest/json/Read/getMapMarkers.html) from the current save | View original color, icon ID and category. **Save a copy** creates an independent annotation. Change the original in Satisfactory. |
| Home Assistant | HA storage for this server entry and save name | Create, edit or delete shared markers with control access to the loaded save sensor. Other users with read access see changes across devices. No FRM token is needed for these edits. |
| This browser | Browser storage for this user, server and save | Manage private pins, including pins from earlier versions. **Save a copy** lets you share one without removing the private pin. |

Shared markers are independent of Recorder. Restarting HA or reloading the integration preserves them. Removing the server entry deletes its shared markers. Saves on that server with identical session names share annotations.

**Original artwork.** FRM supplies the marker's icon ID and color. The card draws built-in symbols for known signs and stamps, and a pin for unknown IDs. For exact artwork, put your own PNGs under `/config/www/satisfactory-marker-icons/` using the icon ID shown in details, for example `350.png` for Home. The card also recognizes original filenames for supported symbols, such as `TXUI_MIcon_Home.png`. Numeric filenames take priority. Reload the integration and refresh the browser after changing files. Files under `www` are publicly accessible to anyone who can reach HA. No game artwork is bundled.

**Ping a location.** As an HA administrator, configure the FRM token under **Reconfigure** and enable **Show game controls** on the standalone card. Select a marker or map point, adjust **Z (cm)** if needed, then choose **Ping**. The [temporary in-game ping](https://docs.ficsit.app/ficsitremotemonitoring/latest/json/Write/createPing.html) requires a connected player. Changing the ping altitude leaves the stored marker unchanged. Saving an HA marker does not place a permanent marker in the game.

#### Belt and pipe display

Enable **Belts** or **Pipes** in the Map editor's initial layers, then zoom in on the factory. The two settings below are independent and default to off. They are also available on the operations dashboard's Map tab.

- **Animate flow direction** (`animate_flow_direction`) moves arrows along visible runs. Belt arrows show travel direction even on empty belts. Their speed is illustrative. For flowing pipes, the map estimates direction from producer and consumer ports. A gentle pulse marks flow with unknown direction. Zero or missing flow stays still. Reduced motion or a paused game keeps known directions as static arrows. Animation runs in the browser using the last snapshot, with no extra polling.
- **Continuous Belt/Pipe** (`continuous_belt_pipe`) hides segment dots and labels while leaving the lines selectable. Select a line to highlight its run and inspect its length, segment count, slowest rated belt capacity or the selected pipe's flow. Search also matches fluid names.

Directly connected [belt segments](https://docs.ficsit.app/ficsitremotemonitoring/latest/json/Read/getBelts.html) share a color. Separate runs cycle through eight colors. Splitters, mergers, machines and lifts divide runs. When connection IDs are absent, the map matches unambiguous endpoints at the same rounded X, Y and Z. [Pipes](https://docs.ficsit.app/ficsitremotemonitoring/latest/json/Read/getPipes.html) stay blue. A junction ends a run even when the fluid network continues. FRM's sampled flow does not reliably identify momentary reversals.

The dashboard reads coordinates through authenticated HA WebSocket calls. HA proxies the fixed FRM terrain image. If that image is missing, the map falls back to a coordinate grid. Each standalone map opens with its own configured layers and zoom. Use the editor to change the defaults.

Focus the map canvas with **Tab**. Pan with the arrow keys, hold **Shift** for a larger step, use **+** and **−** to zoom, and press **Home** to reset. **Enter** inspects the center and **Escape** clears the selection. Touch users can pan and pinch to zoom.

Map viewers share prepared geometry for a given layer snapshot. Changing saves invalidates cached layers. The renderer skips off-screen objects and keeps lines that cross the view. Factory and pipe calculations run outside the Home Assistant event loop.

### Production planner

Select a target material and output per minute. Choose a raw-input or estimated-power objective, miner tier and node purity. Optionally include locked recipes, exclude specific alternatives or credit current surplus. Calculate to see a dependency graph, recipe rates, machine counts, clock settings, new inputs, byproducts, power and transport estimates. **Save inputs** stores the scenario for recalculation. Planning never builds or changes anything in the game.

The solver balances ingredients and co-products across machine recipes using linear programming. It excludes hand crafting and build-gun recipes. The recipe, unlock and node catalogs are cached for ten minutes per world. The default objective minimizes aggregate input units, with a small nominal power cost to break ties. Energy estimates assume linear clock scaling, approximate variable-power buildings and omit pumps, well pressurizers and logistics. Node availability and grid headroom are advisory. Unrecognized raw sources are listed as external inputs. Transport estimates use item-name heuristics for fluids. Large or infeasible plans may require excluding alternatives.

## Optional controls

Enter the FRM token under **Reconfigure**. Power switches and priority numbers then become writable. Enable machine entities to expose run/standby switches and a switch for each recipe group. Group commands affect all machines on the recipe. The integration checks the response for each target and refreshes even after a partial failure. Check the game before retrying a failed group action.

Select the **Game chat** notify entity for the `notify.send_message` action. An optional title supplies the sender name, limited to 32 characters. The example entity ID is a placeholder.

```yaml
action: notify.send_message
target:
  entity_id: notify.satisfactory_example_game_chat
data:
  title: Power monitor
  message: The main grid is running on batteries.
```

## Development

Use a Linux environment supported by Home Assistant Core. The integration has no additional Python or frontend runtime dependencies. To run the test suite with Python 3.14, install the matching HA Core release, pytest, pytest-asyncio and Ruff in an isolated environment.

```sh
python -m pip install homeassistant==2026.12.2 pytest pytest-asyncio ruff
python -m pip install gazetteer-matcher==1.1.0 hassil==3.13.1 home-assistant-intents==2026.12.1
python -m pytest
ruff check custom_components tests
python tools/package.py
python tools/build_examples.py
python tools/build_blueprints.py
```

Edit examples under `examples/standalone/`, `examples/grids/` or `examples/cards/` and run `python tools/build_examples.py` to refresh both dashboards and `dist/satisfactory-cards.zip`. The integration package stays separate from the examples. Run `python tools/build_blueprints.py` after editing the optional blueprints to refresh `dist/satisfactory-automations.zip`. The second pip command installs the optional Assist test dependencies.

The browser smoke test uses Playwright and Chromium with simulated Home Assistant and FRM data. Install Playwright in a development environment and run `node tests/dashboard.cjs`. It exercises the operations dashboard, all 24 standalone cards, theme changes, history, map popups, control confirmations, narrow grids, picker registration, visual editor changes and save transitions. It writes screenshots in `.test-artifacts/` and never connects to a live HA instance. It also tests picker changes, reconnects, keyboard controls, a narrow mobile view and a simulated 16,001-object map. The [validation workflow](.github/workflows/validate.yml) runs the test suites, verifies all three archives and runs the [HACS validation action](https://www.hacs.xyz/docs/publish/action/). It does not publish releases.

[HA Marketplace](https://www.home-assistant.io/integrations/marketplace/) · [HACS integration requirements](https://www.hacs.xyz/docs/publish/integration/) · [FRM API](https://docs.ficsit.app/ficsitremotemonitoring/latest/json/json.html)
