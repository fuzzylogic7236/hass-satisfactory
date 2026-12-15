# Satisfactory for Home Assistant

Monitor a Satisfactory dedicated server via its HTTPS API. Optionally connect
the [Ficsit Remote Monitoring (FRM) mod](https://docs.ficsit.app/ficsitremotemonitoring/latest/)
to monitor power grids, tripped fuses, batteries and production, control power
switches, send in-game chat notifications, and display a live factory map.

## Installation

1. Copy `custom_components/satisfactory` into
   `/config/custom_components/satisfactory` on your Home Assistant instance.
2. Restart Home Assistant. Under **Settings → Devices & services → Add
   integration**, search for **Satisfactory**.
3. Enter the server hostname or IP (without a scheme), HTTPS port (normally
   7777), and client or administrator password. Leave the password empty for
   passwordless client login. The server must already be claimed and running
   the Satisfactory 1.0 or later HTTPS API.
4. The server normally uses a self-signed certificate, so certificate
   verification is disabled by default. Enable it when the server presents a
   certificate trusted by Home Assistant and matching the hostname.
5. To use FRM, install the mod on the server, enable its web server, and enable
   FRM in the integration form. Enter its HTTP port (normally 8080) and
   authentication token. See the [FRM configuration
   documentation](https://docs.ficsit.app/ficsitremotemonitoring/latest/config/current/config.html)
   for your mod version. FRM must be reachable on the same host as the
   dedicated server. To change these settings later, remove and re-add the
   integration.

FRM uses plain HTTP: the token, chat, and other data are not encrypted on the
network. Keep both APIs on a trusted network; do not expose FRM to the internet.
Disabling TLS verification also permits impersonation of the dedicated server
and exposes its password to an attacker on the network.

The integration polls every 30 seconds. The dedicated server exposes player
count, player limit, session, tech tier and tick rate. With FRM enabled, each
discovered grid has power, battery and fuse entities; each power switch has a
controllable switch entity. The factory buildings sensor includes per-item
production per minute as an attribute. FRM is polled independently, so its
entities become unavailable when the mod is unreachable without affecting
the server sensors. Switch and chat operations require the FRM access token.

## Chat notifications

Use the `notify.send_message` action with the **Game chat** notify entity
created for your server. `message` is sent to all players; the optional `title`
is used as the sender name (limited to 32 characters).

## Live map card

1. Copy `www/satisfactory-map-card.js` to
   `/config/www/satisfactory-map-card.js`.
2. Add `/local/satisfactory-map-card.js` as a JavaScript module in
   **Settings → Dashboards → Resources**, then reload the browser.
3. Add a manual dashboard card, using the entity ID of the **Factory map**
   sensor:

```yaml
type: custom:satisfactory-map-card
entity: sensor.satisfactory_example_factory_map
title: Factory
# Optional: an image you provide, aligned to the coordinate bounds below.
image: /local/satisfactory-map.png
bounds:
  min_x: -375000
  max_x: 375000
  min_y: -375000
  max_y: 375000
```

The map uses FRM world coordinates in centimeters, with X increasing right
and Y increasing down. Adjust the bounds to match your own map image. Without
an image the card shows markers on a plain background. Orange points are
factory buildings, blue points are map markers, and pink points are players;
hover over a point for its name and coordinates. Data updates when FRM is
polled. FRM does not supply a map image, so no image is bundled.
