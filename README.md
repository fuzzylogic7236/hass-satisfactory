# Satisfactory for Home Assistant

Connect a dedicated server through its native HTTPS API. **Ficsit Remote Monitoring (FRM) is optional and off by default.** The native setup needs no game mods, MQTT broker or FRM token.

| Setup | What Home Assistant gets |
|---|---|
| Native HTTPS | Server reachability, connected players, player limit, session, tech tier and tick rate |
| Native + FRM, no token | World status and clock, circuits, fuses, storage batteries, production, machines, fluid networks, interactive map and planner |
| Native + FRM, control token | Power switches and priorities, machine and production line controls, chat notifications and administrator map pings |

The integration domain is `satisfactory`. It uses local polling and connects to one host per configuration entry. Add another entry for another server.

## Install or upgrade

Use Home Assistant 2025.6 or newer. Choose **one** installation method.

- **Marketplace** — In **Settings → Marketplace → Add from link**, enter [the repository URL](https://github.com/fuzzylogic7236/hass-satisfactory). Install **Satisfactory** as an integration.
- **HACS** — Under **HACS → ⋮ → Custom repositories**, enter `https://github.com/fuzzylogic7236/hass-satisfactory`, select **Integration**, add it and download **Satisfactory**.
- **Manual** — Download `hass-satisfactory-<version>.zip` from the [latest release](https://github.com/fuzzylogic7236/hass-satisfactory/releases/latest) and extract its `custom_components` folder into your HA configuration directory. You can also copy the entire [custom_components/satisfactory](custom_components/satisfactory) directory including `frontend/` to `/config/custom_components/satisfactory/`. Check for `/config/custom_components/satisfactory/manifest.json`.

Restart Home Assistant and reload the browser. HACS and Marketplace download the version published to GitHub. Local changes are available immediately through the manual method.

**Upgrading from 1.x** — Back up your configuration, update the integration files and restart. Keep your existing configuration entry. Native sensor IDs are unchanged. The first observed matching world inherits the previous grid, fuse, factory count and map IDs. Existing controllable power switches migrate when controls are enabled. Other saves use independent IDs. Keep any manually installed legacy card resource only for dashboards that still use it.

## Connect the server

1. Claim and start the server. Open **Settings → Devices & services → Add integration → Satisfactory**.
2. Enter the hostname or IP address without a URL scheme or path. The native HTTPS port defaults to **7777**. Use the game client password, or leave it blank for a server that permits passwordless client login. The integration requests client privileges. It reuses the bearer token until rejected.
3. Enable certificate verification when Home Assistant trusts the server certificate and it matches the hostname. Many servers start with a self-signed certificate. Verification is disabled by default for compatibility. An unverified connection can expose credentials to an impersonator. Use a trusted private network.
4. For factory readings, install [FRM](https://docs.ficsit.app/ficsitremotemonitoring/latest/) on the server, enable its [web server](https://docs.ficsit.app/ficsitremotemonitoring/latest/config/current/config.html) and enable FRM in the integration. The FRM port defaults to **8080** on the same host. Start with the token blank. FRM requires Satisfactory Mod Loader on joining PCs.
5. Check **Server reachable**, **Connected players** and **Tick rate**. With FRM enabled, check **World ready** and at least one circuit after a save loads.

**Network access** — Allow the Home Assistant host to reach the game's HTTPS port and, if enabled, the FRM HTTP port. Keep FRM private. The mod sends HTTP in clear text. The integration attaches the token only to write requests. Game credentials and the control token stay on the HA backend. Use Home Assistant permissions carefully. Users who can read the loaded save sensor can request map and planner data, including player positions. Users with access to control entities can change the game.

### Changing settings

Use **Reconfigure** on the integration entry to change address, ports, certificate verification, FRM or credentials. Blank credentials on the same host retain the saved values. Use the clear checkboxes to remove them. Changing the host clears saved credentials unless you supply replacements.

Use **Configure** for polling, entity options and the [recording profile](#recording-profiles).

| Group | Default | Minimum |
|---|---:|---:|
| Native server | 15 s | 10 s |
| Session, circuits and switches | 15 s | 10 s |
| Production, machines, static map data | 60 s | 30 s |
| Pipe networks | 300 s | 60 s |
| Moving objects on a visible map | 5 s | 5 s |

Each API endpoint refreshes independently. A failed map poll leaves power monitoring operational. The native API must connect at setup. FRM starts in the background, so enabling it on a server without the mod initially leaves only the native readings and session diagnostics. A slow legacy map snapshot remains available even without the interactive map open.

## Recording profiles

**Balanced is the default for new and existing servers.** Change it per server under **Settings → Devices & services → Satisfactory → Configure → Recording profile**. The profile controls which numeric sensors offer [long-term statistics](https://developers.home-assistant.io/docs/core/entity/sensor/#long-term-statistics). To also reduce the number of states saved in history, apply the generated [Recorder exclusions](https://www.home-assistant.io/integrations/recorder/#configure-filter) below. The integration leaves your Home Assistant configuration files untouched.

| Profile | History kept after applying the generated YAML |
|---|---|
| **Minimal** | Native server readings, world readiness, loaded save, pause status, power circuits, batteries, power switches and priorities, fuse, overload, battery drain, item shortage and pipe problem alerts |
| **Balanced** (default) | Minimal plus tracked item production, consumption, net rates and efficiency, factory, extractor and generator summaries, day and days since last death |
| **Detailed** | Balanced plus individual machine, extractor and generator telemetry, machine and recipe controls, inventory and tank readings, pipe network details, game clock and play time |

All three profiles leave live readings, controls, automations and polling unchanged. **Detailed** keeps history for the entities you enable. Individual machines still require **Create per-machine sensors and controls**. The legacy map entity is excluded in every profile. Map lists, coordinates, the aggregate production dictionary and dashboard metadata stay available live and are omitted from recorded attributes even before you apply the YAML.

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

Starting with **2.2.0**, open an editable dashboard, select **Edit → Add card** and search for **Satisfactory**. Select a card, choose the server and display options in the visual editor, then save. The integration loads the JavaScript automatically. All nine cards work without a separate frontend download, a manual resource entry or Auto-Entities.

**Server** and **Alerts** work over native HTTPS alone. The other seven cards show setup guidance until FRM reports a loaded save. Read-only FRM access is enough for all nine cards. On installations with multiple servers, choose a server explicitly to keep a card associated with that entry. Automatic selection prefers a loaded world for FRM cards. When the active save changes the cards switch to the new save's readings.

| Card | What you can configure |
|---|---|
| [Server](examples/standalone/server.yaml) | Players, tick rate and tier with optional in-game time and administrator Recorder export |
| [Alerts](examples/standalone/alerts.yaml) | Severity and maximum rows. Server outages, overloads and tripped fuses are critical. Other active problems are warnings. |
| [Power](examples/standalone/power.yaml) | One circuit or all circuits, battery reserves, 0–48 hours of history and optional power switches |
| [Production](examples/standalone/production.yaml) | Item search, shortfall or surplus filters, sorting and row limit |
| [Resources](examples/standalone/resources.yaml) | Illustrated grid of raw materials and manufactured items grouped by production steps, with live balances and recipe details |
| [Factory](examples/standalone/factory.yaml) | Building type, summary or individual machines, recipe groups, optional standby controls and row limit |
| [Fluids](examples/standalone/fluids.yaml) | Fill, load, peak flow and supply estimates with optional problem-only filtering and row limit |
| [Map](examples/standalone/map.yaml) | Height, zoom, search, layer controls, starting layers and optional controls |
| [Planner](examples/standalone/planner.yaml) | Starting material, rate, optimization goal, miner tier and surplus reuse |

To embed just the interactive map, add a **Manual** card with this YAML.

```yaml
type: custom:satisfactory-map
title: Factory map
height: 500
default_zoom: 2
show_search: true
show_layer_controls: true
layers: [players, trains, generators, machines, markers]
```

To try all nine together, paste the [standalone dashboard YAML](examples/standalone-dashboard.yaml) into the raw configuration editor of a **new, empty dashboard**. For setup and YAML options, see the [standalone examples](examples/README.md#standalone-cards).

Game controls start hidden on standalone cards. To expose them, configure an FRM token under **Reconfigure** and enable **Show game controls** in the relevant card editor. **Power** also requires **Show power switches**. Individual machines and recipe groups require per-machine entities under **Configure**. Map pings require an HA administrator. Card display options do not change permissions or polling intervals.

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

Each tile shows output, consumption and net change per minute, plus output as a percentage of capacity. Negative balances are red. A dash means the reading is missing or the percentage is undefined. Select an item for its capacity, transport type and a possible recipe with inputs and nominal output per machine. This recipe can differ from the one running in your save.

**Item images** default to the [FRM icon system](https://docs.ficsit.app/ficsitremotemonitoring/latest/icons.html). The browser requests visible images through the authenticated HA backend. Dedicated servers do not generate these files automatically. To use the game images, run FRM on a game client, then copy its generated PNGs into `FactoryGame/Mods/FicsitRemoteMonitoring/Icons/` in the server installation, preserving the file names and capitalization. Alternatively, put the PNGs in `/config/www/satisfactory-icons/` on HA and choose `icons: local`. Files in HA's `www` folder are publicly accessible to anyone who can reach that URL. Built-in illustrations appear when PNGs are missing. Choose `icons: symbols` to skip image requests completely.

### Built-in operations dashboard

Create an **empty** dashboard under **Settings → Dashboards**. Open **Edit dashboard → ⋮ → Raw configuration editor** on the new dashboard and use the following YAML.

```yaml
strategy:
  type: custom:satisfactory-ops
  title: Factory
```

The strategy builds the dashboard automatically. With native monitoring alone it displays a server overview. Once FRM reports a loaded save it also displays **Power**, **Production**, **Resources**, **Machines**, **Fluids**, **Map** and **Planner**. Select the server in the header when multiple entries are present. To embed the same interface in an existing dashboard, add a manual card.

```yaml
type: custom:satisfactory-ops
```

The card also accepts an optional `entry` containing the HA config entry ID. Scripts are registered by the integration. If the dashboard reports an unknown strategy or card, hard-refresh the browser and check that `/satisfactory-ui/dashboard.js` loads. The 1.x [standalone map card](www/satisfactory-map-card.js) and its manual `/local/` resource are unnecessary for this dashboard.

### Monitoring and alerts

- **Power** shows draw, production, capacity, maximum demand, load, spare MW, fuse state and battery telemetry per grid. The two-hour chart uses Home Assistant history. Click an underlined reading for entity detail. Use the overload, fuse or battery-draining binary sensors as automation triggers.
- **Production** creates produced, consumed, net, efficiency and shortage entities for tracked items. Net is production minus consumption per minute. Efficiency is actual production divided by maximum production. Zero capacity gives unknown efficiency. The dashboard can filter by shortfall or surplus.
- **Item tracking** defaults to items with current or potential production. Set **Always track** to a comma-separated list of item names or class names to include resources you only consume. Explicit inclusions override exclusions. Disable automatic tracking for a short allowlist.
- **Machines** summarizes factories, extractors and generators. Enable per-machine entities under **Configure** for individual status, recipe, clock, productivity, power, fuel and inventory readings where reported. Large factories can create many entities. Start with this option off.
- **Fluids** groups pipes by game network ID, with a connectivity fallback for older payloads. The busiest observed segment supplies the peak flow reading. Supply and demand are estimates for directly attached machinery. Tank, saturation and shortfall warnings are diagnostic indicators. Pumps, buffers and head lift can affect actual delivery.
- **Save changes** use the FRM session name as the save identity. Same-name saves share history. Inactive saves go unavailable. Automatic cleanup drops objects observed during the current run after five minutes of confirmed absence in the active save. A failed poll resets the absence timer. Disable cleanup in Configure to keep these entities.

### Map

Drag to pan, scroll or use the zoom buttons, and select a marker for details. Layer switches cover machines, players, trains, belts, rails, pipes, drones, vehicles, resources, collectibles and more. Filter nodes by purity and availability. Select a location to save a pin. Pins, layer choices and planner presets are stored per HA user, server and save in this browser.

The dashboard reads coordinates through authenticated HA WebSocket calls. HA proxies the fixed FRM terrain image. If that image is missing, the map falls back to a coordinate grid. With a control token, HA administrators can ping a location. A point selected on the ground plane uses altitude zero. Clicking a game object uses its reported altitude. Each standalone map opens with its own configured layers and zoom. Changes made with its map toolbar last until the card reloads. Use the editor to change the defaults.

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
python -m pytest
ruff check custom_components tests
python tools/package.py
python tools/build_examples.py
```

Edit examples under `examples/standalone/` or `examples/cards/` and run `python tools/build_examples.py` to refresh both dashboards and `dist/satisfactory-cards.zip`. The integration package stays separate from the examples.

The browser smoke test uses Playwright and Chromium with simulated Home Assistant and FRM data. Install Playwright in a development environment and run `node tests/dashboard.cjs`. It exercises the operations dashboard, the nine standalone cards, picker registration, visual editor changes and save transitions. It writes screenshots in `.test-artifacts/` and never connects to a live HA instance.

[HA Marketplace](https://www.home-assistant.io/integrations/marketplace/) · [HACS integration requirements](https://www.hacs.xyz/docs/publish/integration/) · [FRM API](https://docs.ficsit.app/ficsitremotemonitoring/latest/json/json.html)
