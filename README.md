# casa-cards

Home Assistant cards with a **native look**: they use the same metrics as the built-in tile card
(36 px round tinted icon, 14/12 px text) and only theme variables, so they work with the default theme
(light and dark) and with custom themes. UI text follows the user's language (Portuguese and English
included; English is the fallback).

Any string option can be a **Jinja template**. Templates are rendered by Home Assistant (one
`render_template` subscription per card, all fields in one go), so there is no JavaScript in the YAML.

| Element | What it is |
|---|---|
| `custom:casa-card` | Summary card: header (icon, name, info line, state) + blocks: `line`, `heading`, `bar`, `bars`, `tiles`, `image`, `actions`, `text` |
| `custom:casa-rooms-card` | What is on or open, by floor → area → category chips (lights, covers, doors, windows, gates, presence), with quick actions |
| `custom:casa-weather-card` | Weather now + next hours + next days (compact strip, tap for the detailed list), with optional IPMA (Portugal) warnings: one slim line each (in force first, most severe first), tap for the full text and their management |
| `custom:casa-badge` | View badge like the native one, with a templated text |
| `custom:casa-log-card` | Logbook of relevant events (entities + labels) without the unknown/unavailable noise (restarts, radio hiccups) |
| `custom:casa-top-card` | Full-width top bar: alarm (shield coloured by state), people (avatars: home / away / zone icon) and notification pills (casa-badge configs with native `visibility` conditions) |

## Installation

**HACS** (custom repository): HACS → ⋮ → Custom repositories → `https://github.com/zbuh/ha-casa-cards`, type *Dashboard* → install *Casa Cards*.
HACS adds the resource `/hacsfiles/ha-casa-cards/casa-cards.js` for you.

**Manual**: download `casa-cards.js` from the latest release to `/config/www/casa-cards/` and add the resource
`/local/casa-cards/casa-cards.js` (type *JavaScript module*) in Settings → Dashboards → ⋮ → Resources.

**Build from source**: `npm install && npm run build` → `dist/casa-cards.js` (`npm test`, `npm run typecheck`).

## Performance

Each card renders all its templates in **one** `render_template` subscription, and re-renders only when an entity it
shows changes (config, template text and rendered results are scanned for entity ids) — not on every state change in
the house. The rooms card checks only the entities of its categories' domains, cached until the entity registry changes.

## casa-card

```yaml
type: custom:casa-card
entity: sensor.tesla_battery          # default target for more-info
name: Tesla
icon: mdi:car-electric                # or a template
color: cyan                           # theme colour name, "R,G,B", hex, var(--x) or a template
info: "{{ states('device_tracker.tesla') }}"
state: "{{ states('sensor.tesla_battery') | int }} %"
state_info: "{{ states('sensor.tesla_range') | int }} km"
info_wrap: false                      # one-line info (default) keeps cards side by side aligned
badge: mdi:power-plug                 # small round badge on the icon (+ badge_color)
whole_card: true                      # tap/hold anywhere on the card (blocks with their own action keep theirs)
tap_action: {action: navigate, navigation_path: /dashboard/car}
prelude: "{% from 'cars.jinja' import car %}"   # raw Jinja before everything (imports)
variables:                            # name → Jinja expression, usable in every field
  c: "car('tesla') | from_json"
blocks:
  - type: image
    url: /local/tesla.png
    height: 96px
    dim: "{{ not is_state('device_tracker.tesla', 'home') }}"   # faded
  - type: bar
    value: "{{ c.battery }}"
    marker: "{{ c.limit }}"
    label: "limit {{ c.limit }} %"
    animated: "{{ is_state('binary_sensor.tesla_charging', 'on') }}"   # moving stripes
  - type: tiles
    columns: 2
    compact: false                    # compact: icon + value only, name as tooltip
    bar: false                        # no bar row
    chevron: true                     # default: a › on tiles (and lines) that navigate
    items:
      - {name: This month, entity: sensor.tesla_km_month}
      - {name: Fan, icon: mdi:fan, value: 2, spin: 1.8, bar: 66}
  - type: bars                        # rows: list, or a template returning a JSON list
    min: 18
    max: 26
    rows:
      - {name: Living room, entity: sensor.living_temperature, marker: 22, secondary: "55 %"}
  - type: line
    icon: mdi:alert
    color: amber
    text: Something to know
    detail: details
    visible: "{{ is_state('binary_sensor.x', 'on') }}"
  - type: actions
    items:
      - {name: Start, icon: mdi:play, tap_action: {action: perform-action, perform_action: script.x, confirmation: true}}
```

Every block and item accepts `visible`, `entity`, `tap_action`, `hold_action` (handled by Home Assistant itself,
so every native action and `confirmation` work).

## casa-rooms-card

```yaml
type: custom:casa-rooms-card
info: "{{ states('sensor.house_mode') }}"
categories:            # optional: order, label filters, overrides; defaults cover the usual domains
  - {id: light, label: lights}
  - {id: cover, label: shutter, device_class: []}
  - {id: window}
  - {id: door}
  - {id: gate}
  - {id: presence, label: motion, device_class: []}
  - {id: media, entities: [media_player.tv, media_player.speaker]}   # playing/paused: play-pause + off
exclude: [light.some_light]
alarm: alarm_control_panel.home   # optional row at the top: state + arm (night/away) or disarm buttons, with confirmation
alarm_modes: [night, away]
area_path: /dashboard/room-{area}       # optional: "Room ›" button in an area's panel
closed_summary: All closed             # optional texts
quiet_text: all closed
```

## casa-weather-card

```yaml
type: custom:casa-weather-card
entity: weather.home
hours: 12
days: 6
ipma:                                  # optional, Portugal
  area: PTO
  area_name: Porto
  ignored_entity: input_text.ipma_ignored_types        # comma separated
  dismissed_entity: input_text.ipma_dismissed          # "Type|level|end;…"
  notify_entity: input_select.ipma_notify_from         # options shown as a segmented control
  refresh_entity: sensor.ipma_house_warning            # updated after a change
```

Tap the header: more-info. Hold the header (when no `hold_action` is set): open the warnings management, also when every warning is hidden.

## casa-badge

```yaml
badges:
  - type: custom:casa-badge
    icon: mdi:washing-machine
    text: "Washer · {{ states('sensor.washer_remaining') }} min"
    color: blue
    severity: info            # critical | warning | info
    visibility:
      - {condition: state, entity: binary_sensor.washer, state: 'on'}
```

## casa-top-card

```yaml
# in a sections view: a section with column_span = max_columns, so it takes the whole width
type: custom:casa-top-card
title: Energy                 # optional: view title on the left (+ icon)
icon: mdi:lightning-bolt
actions:                      # optional: round buttons on the right
  - {icon: mdi:cog, text: Settings, tap_action: {action: navigate, navigation_path: /dashboard/energy-settings}}
alarm: alarm_control_panel.home
alarm_tap_action: {action: navigate, navigation_path: /dashboard/security}
persons: [person.a, person.b]
pills:                       # icon, text, color, severity, tap_action, short; `visibility` = native conditions (state, numeric_state, and, or, not, user, screen)
                             # critical → banner with the text; others → round icon + small counter (short value taken from the text
                             # after the last " · ", or `short:`); hold → the full text in a toast
  - icon: mdi:washing-machine
    text: "Washer · {{ states('sensor.washer_remaining') }} min"
    visibility:
      - {condition: state, entity: binary_sensor.washer, state: 'on'}
```

## casa-log-card

```yaml
type: custom:casa-log-card
title: Log · 24 h
icon: mdi:history
hours: 24
max: 12
labels: [door]                # every entity with these labels (live)
entities: [alarm_control_panel.home, cover.gate, person.a]
```

## Development

```sh
npm install
npm test          # vitest
npm run typecheck
npm run build     # dist/casa-cards.js
```

Add `dist/casa-cards.js` as a dashboard resource (JavaScript module).
