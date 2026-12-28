# Statistics Table Card (Fork)

A custom Lovelace card for Home Assistant that displays long-term statistics grouped by month in a table, with year navigation.

[![hacs_badge](https://img.shields.io/badge/HACS-Custom-orange.svg)](https://github.com/hacs/integration)

This fork adds month-start readings, daily averages, manual readings, and an
all-years view. See the [changelog](CHANGELOG.md) for fork changes. It is
designed for energy meters and solar generation, but can also display other
sensors with suitable long-term statistics. The card shows month-start readings
(for example, in kWh), monthly changes (kWh), and the average daily change for
each month (kWh/day).

Manual month-start readings in the card's YAML can fill missing history or
provide a consistent cumulative series after a meter is replaced or reset.
They do not override the latest reading or reconstruct resets between
endpoints; see [Manual readings](#manual-readings) for details.

The fork's author uses the card to track household and air-conditioning
consumption, EV charging, grid energy, solar generation, and battery discharge.

<img src="images/ChangePerDay-SingleYear.png" width="680" alt="Change per day for a single year, with comparisons and a weighted daily average.">

*Change per day for a single year.*

## Features

- One row per month, one column per entity
- Derived columns with safe formulas
- Monthly changes, month-start readings, and change per calendar day
- Year dropdown and an all-years view with combined totals
- Manual month-start readings for missing history or replaced meters
- Latest live or historical reading in month-start mode
- Totals or weighted daily averages at the bottom
- Month-over-month and year-over-year change indicators per entity
- Horizontal scroll with sticky month column when many entities are configured
- Export data as TSV (copy to clipboard) or CSV download
- Reads from HA long-term statistics — survives recorder purges
- Uses long-term statistics from compatible sensors, typically with
  `state_class: total` or `total_increasing`

## Screenshots

### Month-start readings

Manual readings are marked with an asterisk; the footer shows the latest readings.

<img src="images/MonthlyStartValue-SingleYear.png" width="680" alt="Month-start readings for a single year, including manual readings and the latest-reading footer.">

### Monthly changes across all years

<img src="images/MonthlyChange-AllYears.png" width="680" alt="Monthly changes across multiple years, with year-labelled months and a combined total.">

### Display and year selectors

Choose a display mode and a single year or **All**:

![Display mode selector with monthly change, month-start reading, and change per day](images/Dropdown-Menu-Type.png)
![Year selector with individual years and All](images/DropdownMenuYears.png)

## Installation

### Marketplace / HACS (custom repository)

Once this fork has been pushed to GitHub and made public, it can be installed
as a custom dashboard repository using:

https://github.com/vimu86/statistics-table-card

**HACS:**

1. Open **HACS**, then choose **Custom repositories** from the three-dot menu.
2. Enter the GitHub URL above and select **Dashboard** as the type.
3. Add the repository, open **Statistics Table Card**, and install it.
4. Reload the browser.

**Home Assistant Marketplace:**

1. Open **Settings → Marketplace** and select **Add from link**.
2. Enter the GitHub URL above and select **Add**. Connect GitHub if prompted,
   and select **Dashboard** if asked for the type.
3. Open the added repository, install it, and reload the browser.

The repository includes `hacs.json` and the dashboard JavaScript file. A GitHub
release is optional in HACS: without releases, it uses the default branch. If
releases exist, check the selected version or choose the default branch when
installing another version.

If an upstream or manually installed copy is already loaded, remove its
dashboard resource or `frontend.extra_module_url` entry so only one copy of the
card is loaded. If dashboard resources are managed in YAML, add the resource
shown by the Marketplace install dialog to that configuration.

See the [HACS custom repository guide](https://hacs.xyz/docs/faq/custom_repositories/)
and the [Marketplace documentation](https://www.home-assistant.io/integrations/marketplace/#custom-repositories).

### Manual

1. Copy this fork's `statistics-table-card.js` to `/config/www/`
2. Add to `configuration.yaml`:
   ```yaml
   frontend:
     extra_module_url:
       - /local/statistics-table-card.js
   ```
3. Reload Home Assistant

When replacing a previously loaded file, update the resource URL's query string,
for example `/local/statistics-table-card.js?v=0.4.0-local8`, and reload the
browser. If the card is registered as a dashboard resource instead of
`extra_module_url`, update that resource URL rather than registering it twice.

## Configuration

```yaml
type: custom:statistics-table-card
title: Monthly Energy          # optional, default: "Monthly Statistics"
year: 2026                     # optional, initially selected year; omit to default to current year
start_year: 2024               # optional; earliest year in the selector
display_mode: change           # optional: change, start, or daily
hide_empty: true
grid_options:
  columns: 18
  rows: auto
entities:
  - entity: sensor.inverter_monthly_energy_import
    id: import_energy
    name: Import
    unit: kWh
    decimals: 1
    mom: percent
    invert_delta: true
  - entity: sensor.inverter_monthly_production
    id: solar_energy
    name: Solar
    unit: kWh
    decimals: 1
    mom: percent
  - entity: sensor.battery_to_load_monthly
    id: battery_to_load
    name: Bat→Load
    unit: kWh
    decimals: 1
    mom: percent
  - entity: sensor.total_savings
    id: total_savings
    name: Savings
    unit: "€"
    decimals: 2
    mom: both
  - type: derived
    id: savings_per_imported_kwh
    name: Savings per imported kWh
    formula: total_savings / import_energy
    unit: "€/kWh"
    decimals: 3
    mom: raw
  - type: derived
    id: self_powered_share
    name: Self Powered
    formula: 100 * (solar_energy + battery_to_load) / (solar_energy + battery_to_load + import_energy)
    unit: "%"
    decimals: 3
    yoy: percent
  - type: derived
    name: Absolute savings per imported kWh
    formula: abs(total_savings / import_energy)
    unit: "€/kWh"
    decimals: 3
```

In `daily` mode, the card appends `/day` to every configured unit, including
derived ratios. For example, the self-powered share remains a percentage even
though its displayed unit becomes `%/day`.

### Card options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `title` | string | `Monthly Statistics` | Card title |
| `year` | number | current year | Initial year; omit to default to current year |
| `start_year` | number | automatically discovered | Earliest selectable year; must not be later than `year` or the current year |
| `display_mode` | `change` \| `start` \| `daily` | `change` | Initial table view; the selector remains available for changing it |
| `hide_empty` | boolean | `false` | Hide months where all entity values are absent |
| `missing` | `zero` \| `strict` | `zero` | How derived formulas handle missing sensor inputs. Can be overridden per derived column. |
| `language` | string | HA user language | Language for month names, labels and number formatting (e.g. `de`, `fr`, `en-GB`). Defaults to the language and number format set in your HA profile. |
| `month_format` | `short` \| `long` \| `numeric` \| `2-digit` | `short` | How month names are displayed (`Jan` / `Januar` / `1` / `01`) |
| `labels` | map | — | Override individual texts, see [Localization](#localization) |
| `entities` | list | **required** | Columns to display |

### Entity options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `entity` | string | **required** | Entity ID |
| `id` | string | entity ID | Stable column ID. Helpful when another derived column needs to reference this column in a formula. Use letters, numbers, `_`, `.`, `:`, or `-`, and start with a letter or `_`. |
| `name` | string | entity ID | Column header label |
| `unit` | string | `''` | Unit shown in header |
| `decimals` | number | `1` | Decimal places |
| `yoy` | `false` \| `true` \| `'percent'` \| `'raw'` \| `'both'` | `false` | Year-over-year change vs the same month last year. `true` is an alias for `'percent'`. |
| `mom` | `false` \| `true` \| `'percent'` \| `'raw'` \| `'both'` | `false` | Month-over-month change vs the previous month. `true` is an alias for `'percent'`. |
| `invert_delta` | boolean | `false` | Invert change colors — decreases become green, increases red. Useful for consumption sensors where less is better. |
| `hidden` | boolean | `false` | Hide the column from the table and export. It can still be used in derived formulas. |
| `manual_readings` | list | none | Optional month-start timestamp/value overrides; see [Manual readings](#manual-readings). |

### Display modes and years

The **Display** selector applies to the whole table:

| `display_mode` | View | Footer |
|----------------|------|--------|
| `change` | Recorder monthly changes, with manual overrides where configured | Sum of available monthly changes |
| `start` | Cumulative reading at the start of each month | Latest reading |
| `daily` | Monthly change divided by the number of calendar days | Day-weighted average of available months |

For completed months, `daily` uses the full month length, including leap days.
For the current month, it counts calendar dates through today, **including
today**, in the Home Assistant time zone. The footer uses the same day counts
per source column; months without values are excluded. Derived footer values
are calculated from the source-column aggregates.

The year dropdown contains `start_year` through the current year, plus **All**.
If `start_year` is omitted, the card looks for the earliest available
statistics or manual reading, also including an explicitly configured initial
`year`. Setting `start_year` avoids that discovery query. **All** shows the
year in each month label and combines the displayed years in the footer.
Year-over-year and month-over-month indicators are not displayed in `start`
mode.

Month boundaries are interpreted in Home Assistant's configured time zone.
For a recorded month-start reading, the card uses the most recent available
hourly statistic ending at or before the boundary. If it is earlier than the
boundary, the statistic's period-end date and time are displayed, including
when the earlier reading is at midnight. This is the end of the statistics
period, not necessarily the exact time the device reported its state.

In `start` mode, the latest-reading footer uses the live numeric sensor state
for the current year or **All** and updates when that state changes. For a
past year, it uses the last available hourly statistic within that year. If
no suitable state exists, the cell is unavailable. Month-start TSV and CSV
exports include a timestamp column for each visible value and the latest row.

### Manual readings

Add readings to each **source** entity. The timestamp must be a quoted
`YYYY-MM-01` string, interpreted as midnight in Home Assistant's time zone.
Values must be finite numbers; zero is valid, and duplicate dates for the same
column are rejected.

```yaml
type: custom:statistics-table-card
start_year: 2025
display_mode: start
entities:
  - entity: sensor.grid_import
    name: Grid import
    unit: kWh
    manual_readings:
      - timestamp: '2025-01-01'
        value: 1000.0
      - timestamp: '2025-02-01'
        value: 1120.5
```

Manual readings override the corresponding month-start states and are marked
with an asterisk. If either endpoint of a month is manual, that month's change
is recalculated as the end reading minus the start reading. A missing endpoint
or a decrease makes the change unavailable. In particular, an overridden
current month remains unavailable until the next month-start boundary is
available. Manual readings do not override the latest-reading footer.

**Reset limitation:** endpoint subtraction cannot detect a reset between two
readings, even when the final value is higher. Supply a consistent cumulative
series when overriding readings. Months without manual endpoints retain Home
Assistant's recorder change, including its reset handling where supported.

For a column with only manual history and no Home Assistant entity, use
`entity: none`. The card does not query that placeholder, and its latest
live/recorded reading is unavailable.

The card skips unnecessary recorder requests for manually covered boundaries
and monthly changes. Queries can still be needed for missing readings,
previous-year comparisons, historical latest values, or year discovery;
searching for an earlier reading can cover periods that also contain manual
data.

### Derived column options

Use `type: derived` to define a calculated column from other columns.

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `type` | string | **required** | Must be `derived` |
| `id` | string | generated | Stable column ID for other derived columns. Use letters, numbers, `_`, `.`, `:`, or `-`, and start with a letter or `_` if you want to reference it in a formula. |
| `name` | string | generated | Column header label |
| `formula` | string | **required** | Safe math expression using column IDs or entity IDs |
| `missing` | `zero` \| `strict` | card setting | Override the card's policy for missing sensor inputs in this formula. |
| `unit` | string | `''` | Unit shown in header |
| `decimals` | number | `1` | Decimal places |
| `yoy` | `false` \| `true` \| `'percent'` \| `'raw'` \| `'both'` | `false` | Year-over-year change for the derived values |
| `mom` | `false` \| `true` \| `'percent'` \| `'raw'` \| `'both'` | `false` | Month-over-month change for the derived values |
| `invert_delta` | boolean | `false` | Invert change colors |
| `hidden` | boolean | `false` | Hide the column; it can still be referenced by other derived columns |

Derived columns can appear anywhere in the list. Circular references are rejected.

Supported formula syntax:

```text
+  -  *  /
(...)
column_id / entity_id references
unary + and unary -
abs(x)
min(a, b, ...)
max(a, b, ...)
```

### Missing data in formulas

By default, formulas use zero for a sensor that has no reading in a month.
For example, `total - appliance` returns `100` when `total` is `100` and
`appliance` has no data. The appliance's own cell still shows `—`.
This changes the behavior in v0.3.0 and earlier, where the formula also showed `—`.

Set `missing: strict` on the card to keep the previous behavior for every formula:

```yaml
type: custom:statistics-table-card
missing: strict
entities:
  - entity: sensor.total_energy
    id: total
  - entity: sensor.appliance_energy
    id: appliance
  - type: derived
    name: Untracked
    formula: total - appliance
```

You can also set `missing: strict` or `missing: zero` on an individual derived
column to override the card setting.

- Months with no recorded sensor values stay blank, including future months.
  A recorded zero counts as data, and `hide_empty` can hide entirely empty months.
- Division by zero stays unavailable. An unavailable derived result also stays
  unavailable when another formula references it, even with `missing: zero`.
- Both modes apply to previous-year values and annual totals. Totals still use
  aggregate source totals, rather than summing monthly formula results. Strict
  mode checks those aggregate inputs; it does not require complete monthly coverage.

### Change display modes (applies to both `yoy` and `mom`)

| Value | Shows |
|-------|-------|
| `percent` / `true` | `▲ +15.2%` |
| `raw` | `▲ +132.1` (uses `decimals`) |
| `both` | `▲ +132.1 (+15.2%)` |

Both `yoy` and `mom` can be set on the same entity and will stack as separate sub-lines.

### Localization

Month names are generated with the browser's `Intl` API, so every language is supported automatically.
Built-in translations for the remaining texts exist for `en`, `de`, `fr`, `it`, `es` and `nl`; other
languages fall back to English. The language follows your HA profile unless `language` is set.

Numbers in the table use the **Number format** from your HA profile (e.g. `1.234,5` in German).
If `language` is set on the card, numbers are formatted for that language instead.
TSV/CSV exports always use plain numbers with a dot as decimal separator (`1234.5`), so other tools can read them reliably.

Any text can be overridden with `labels`:

```yaml
type: custom:statistics-table-card
language: de
month_format: long
labels:
  total: Gesamt
  month: Zeitraum
  # optional: your own 12 month names
  months: [Jan, Feb, Mär, Apr, Mai, Jun, Jul, Aug, Sep, Okt, Nov, Dez]
```

Available label keys: `month`, `year`, `all_years`, `total`, `loading`,
`fetch_error`, `export`, `copy_tsv`, `copied`, `download_csv`, `display_mode`,
`change`, `start`, `daily`, `recorded_at`, `last_reading`, `last_reported`,
`timestamp`, `day`, `manual`, `months`.

## Notes

- Uses `recorder/statistics_during_period` for monthly changes and, when needed,
  monthly and hourly states to find boundary and historical latest readings
- Months with no recorded data show `—`
- Division returns `—` when the denominator is zero, or when it is missing in strict mode
- Formula-based totals are calculated from the totals of the referenced columns, not by summing the monthly formula results
- Derived columns can reference any column by `id` or by base `entity` ID
- Circular references between derived columns are rejected
- Future years are not navigable
- Copy to clipboard uses `execCommand` fallback on non-HTTPS origins

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development and browser checks.
