# Satisfactory automations for Home Assistant

The seven blueprints are independent. **Pioneer beacon**, **Factory watch**, **Mobile alert**, **Piper announcer** and **Factory briefing** can use native server readings. **Office sky** and **Grid backlight** need read-only FRM. Choose the actual entities for your server and save.

Start with **Office sky** on the wall behind the monitor and **Grid backlight** on a short strip under the desk. If you have one strip, you can split it into two [WLED segments](https://www.home-assistant.io/integrations/wled/#using-wled-segments). Give each segment one job so the two automations don't overwrite each other.

## Install

1. Configure Satisfactory in Home Assistant. Player counts, server outages and tech tier work with the native API. For factory data and the game clock, enable Ficsit Remote Monitoring (FRM) and load your save. All seven blueprints work without a control token. Lighting and voice work independently.
2. Extract the `blueprints` folder from `satisfactory-automations.zip` into your Home Assistant configuration directory, alongside `configuration.yaml`. You can also copy the individual YAML files from [automation/satisfactory](automation/satisfactory/). Check for `/config/blueprints/automation/satisfactory/office-sky.yaml`. The blueprints are separate from the HACS integration download.
3. Reload **Automations** in Home Assistant's YAML tools. Under **Settings → Automations & scenes → Blueprints**, find **Satisfactory**, choose a blueprint and select **Create automation**. Pick the actual entities, name it and save. [Home Assistant blueprint guide](https://www.home-assistant.io/docs/automation/using_blueprints/)
4. For [voice announcements](#piper-announcer) or [spoken questions](#ask-for-a-factory-briefing), choose your voice setup below. For lighting, add the WLED integration and turn on the chosen color-capable strip or segment. On multi-segment devices, the master controls overall power and brightness. Leave it on while testing.

The lighting automations check that the selected light reports **on** before sending changes. Add **Only update while** or **Only signal while** conditions to limit updates to a gaming toggle, office occupancy or particular hours. A numeric condition on **Connected players** above `0` includes anyone on the server. When conditions become false, updates stop and the current color stays. Conditions are checked at the next trigger. Switching off the segment stops the lighting.

## [Office sky](automation/satisfactory/office-sky.yaml)

Select **Game time** (a value like `17:15`) and a WLED light. Choose **Desk** for warm light or **Backlight** for more saturated colors. The automation blends between the following points using the in-game clock. The strip fades over eight seconds when the target changes. A paused clock holds the color. Missing or invalid time leaves it alone.

| Game time | Desk | Backlight | Default brightness |
|---|---|---|---|
| 06:00 | Peach | Coral | 27% |
| 12:00 | Warm white | Sky blue | 55% |
| 18:00 | Amber | Orange | 31% |
| 20:00 to 05:00 | Lavender | Violet | 12% |

Set midday and night brightness independently. A second automation using the same clock and a different light can run the other palette. Both Office sky and Grid backlight also evaluate when Home Assistant starts, automations reload or the selected light turns on.

## [Grid backlight](automation/satisfactory/grid-backlight.yaml)

Choose **Load**, **Fuse tripped** and **Battery draining** from the **same grid device** in the active save. Check the device name if multiple saves have a Grid 0. Mixed grids, unavailable readings and inactive saves leave the last color in place. Normal operation resumes with a valid reading. Brightness stays under your control.

| First matching state | Indicator |
|---|---|
| Fuse tripped, including with unknown load | Red pulse |
| Load above 100% | Steady red-orange |
| Battery draining | Violet pulse |
| Load from 90% through 100% | Orange |
| Load from 75% to under 90% | Amber |
| Load below 75% | Mint |

For a soft pulse, set the secondary WLED color to black and reduce effect speed. Disable **Use Breathe** for steady colors. The automation also uses steady colors if the device lacks Breathe. [WLED effect reference](https://kno.wled.ge/features/effects/)

## [Pioneer beacon](automation/satisfactory/pioneer-beacon.yaml)

Select **Connected players** and a lit WLED segment. A rising count plays **Rainbow** and a falling count plays **Scan**. Disable departures if you only want arrivals. The original effect returns after six seconds by default if the segment stayed on and still shows the cue. A missing effect or invalid count skips the cue. Test with a real count change. Running actions manually has no previous count to compare.

The server reports a count at each poll. Simultaneous arrivals and departures can cancel out. Changes during an active cue are ignored. A dedicated segment avoids interruptions by other effects. Reloading automations during a cue can interrupt restoration.

## [Factory watch](automation/satisfactory/factory-watch.yaml)

Create one automation per sensor. Suggested starting points follow.

| Sensor | Delay | Result |
|---|---|---|
| Server reachable | 60 s | Warn when the server stays offline |
| Fuse tripped | 0 s | Warn at the next reported trip |
| Battery draining | 45 s | Ignore brief discharges |
| Heavy Modular Frame · Shortfall | 180 s | Flag sustained negative production balance |
| Sustained shortfall | 0 s | Use the integration's shortfall timer, five minutes by default |
| Production anomaly | 0 s | Warn on a confirmed output drop, 30% by default |
| Flow problem | 300 s | Flag persistent pipe trouble |

Each watch creates a Home Assistant notification with a suggested check, then clears it on confirmed recovery. A missing sensor cancels a pending delay and leaves an existing notice alone. Restarting or reloading automations starts a fresh delay for ongoing faults. The delay is measured from the reported state change and is in addition to server polling time.

Optional actions run after the alert. For example, select your mobile app notification action and set its message to `{{ state_attr(reading, 'friendly_name') or reading }} — {{ advice[metric] }}`. Optional actions can repeat after a restart or reload if the problem continues.

## [Mobile alert](automation/satisfactory/mobile-alert.yaml)

Use the [Home Assistant Companion App](https://companion.home-assistant.io/docs/notifications/actionable-notifications/). Choose **Server reachable** for native outages or an FRM problem sensor such as **Fuse tripped** or **Production anomaly**. The app receives the selected entity's friendly name and a description of the problem. Choose a delay of 60 seconds for outages or 0 for a confirmed production warning.

1. In **Developer tools → Actions** find the phone's notification action. Copy its full name, such as `notify.mobile_app_my_phone`, into the blueprint.
2. Enter a local dashboard path such as `/dashboard-factory/overview`. The default is `/lovelace`. Create a separate automation for each phone and sensor.
3. On the next fault, choose **Open dashboard**, **Acknowledge** to clear the alert, or **Remind me** to clear it and send one follow-up after the configured delay (10 minutes by default). The reminder only fires if the fault persists. Acknowledging leaves the sensor and the game unchanged.

Responses are specific to the active alert. Acknowledge and Remind me work for 30 minutes. Without a response the automation sends no reminder. A state change cancels the pending delay and any outstanding response or reminder. Recovery requests [notification removal](https://companion.home-assistant.io/docs/notifications/notifications-basic/#clearing), subject to app and phone support. A restart or automation reload cancels pending responses. This blueprint responds to reported state changes. Use Factory watch for ongoing faults at startup.

### YAML examples

Use one block per automation in Home Assistant's YAML editor after installing the blueprint files. Replace the example entity IDs, notification action and dashboard path with your own.

```yaml
alias: Satisfactory server offline
use_blueprint:
  path: satisfactory/mobile-alert.yaml
  input:
    reading: binary_sensor.satisfactory_server_reachable
    phone: notify.mobile_app_my_phone
    dashboard: /dashboard-factory/overview
    seconds: 60
    reminder: 600
```

```yaml
alias: Iron plate production drop
use_blueprint:
  path: satisfactory/factory-watch.yaml
  input:
    reading: binary_sensor.factory_iron_plate_production_anomaly
    seconds: 0
```

## Piper announcer

Use [Piper announcer](automation/satisfactory/piper-announcer.yaml) for automatic spoken updates. Pair it with Grid backlight to get a red pulse and a spoken fuse warning from the same sensor. It runs independently of Factory watch, so using both gives you speech and a persistent alert.

1. Add Piper through [Wyoming](https://www.home-assistant.io/integrations/wyoming/) and select an English voice. The [local voice guide](https://www.home-assistant.io/voice_control/voice_remote_local_assistant/) covers installation.
2. Create an automation from **Satisfactory · Piper announcer**. Select one reading and one announcement destination.
   - **Media player** — Select the speaker and your Piper TTS entity. This uses [tts.speak](https://www.home-assistant.io/integrations/tts/). For announcements alone you only need text-to-speech. Check playback using the Speak action in Home Assistant's actions tool.
   - **Assist satellite** — Select an [announcement-capable satellite](https://www.home-assistant.io/integrations/assist_satellite/) and leave the TTS field empty. Select Piper as text-to-speech in the satellite's Assist pipeline. The automation skips a busy satellite.
3. Adjust the speaking window, which defaults to **8 AM to 10 PM** in Home Assistant's local time. Set both ends to midnight for all-day announcements. Add **Only speak while** conditions for office occupancy or a gaming toggle. The automation leaves volume alone. Playback can interrupt music or wake a sleeping media player, depending on the device.

| Select this reading | Suggested delay | Example announcement |
|---|---|---|
| Connected players | 0 s | “Welcome back, pioneer. Your shift has begun.” |
| Fuse tripped | 0 s | “Attention, pioneer. The fuse on Grid 3 has tripped.” |
| Battery draining | 45 s | “Grid 3 is running on battery reserves. About 5 minutes remaining.” |
| Overload | 15 s | “Grid 3 is drawing more power than it can produce.” |
| Shortfall | 180 s | “Production shortfall. The factory is consuming Steel Beam faster than it can produce it.” |
| Sustained shortfall | 0 s | “Sustained shortfall. Steel Beam has been running short for 5 minutes.” |
| Production anomaly | 0 s | “Production warning. Steel Beam output is down 40 percent.” |
| Flow problem | 300 s | “Flow warning on Water network 2. Check the fluid network.” |
| Server reachable | 60 s | “The Satisfactory server is unreachable.” |

The battery estimate uses the same grid's **Battery time to empty** when positive and available. The welcome plays when the count goes from zero to one, regardless of which player joined. Enable **Also announce recoveries or departures** to hear the other direction. The delay applies in both directions. The automation requires a live state transition, so startup, unknown readings, reconnects from unavailable and manually running the actions stay silent. Quiet hours skip messages instead of queuing them.

## Ask for a factory briefing

Use [Ask for a factory briefing](automation/satisfactory/factory-briefing.yaml) with the [Home Assistant conversation agent](https://www.home-assistant.io/voice_control/custom_sentences/) and Piper as the Assist pipeline's text-to-speech engine. Choose **Server reachable** and optionally **Load** on one grid for that server. The blueprint finds related readings by device. It returns the answer to the Assist conversation that asked.

- **“How is the factory?”** — “The factory is online. 2 pioneers are connected. Tech tier 5. Grid load is 93 percent.” A tripped fuse takes priority over the load reading.
- **“What time is it in Satisfactory?”** — “It's 5:05 P.M. in Satisfactory.” This needs the FRM Game time sensor.

Try typing either question into Assist first. For spoken questions you also need speech recognition that understands your phrases. Each phrase is editable. Give each server distinct questions if you create several copies. The announcer's quiet hours only apply to automatic announcements.

## Build locally

Run `python tools/build_blueprints.py` to create the ZIP. Run `python -m pytest tests/test_blueprints.py` in the repository's Home Assistant development environment to exercise the blueprints against simulated entities. For the sentence recognition test, install the optional dependencies listed in the installed Home Assistant Core release's `components/conversation/manifest.json`.
