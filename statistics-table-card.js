/**
 * Statistics Table Card
 *
 * Home Assistant Lovelace card for monthly recorder statistics. Configuration
 * and usage examples are documented in README.md.
 *
 * Data flow:
 * 1. setConfig normalizes source columns, manual readings, and derived formulas.
 * 2. _fetchAndRender discovers the year range when needed, then requests
 *    recorder changes and any missing boundary states. Results from superseded
 *    requests are ignored.
 * 3. _buildRows combines recorder data, manual overrides, and derived columns
 *    for the selected year or all years. The display mode selects monthly
 *    changes, month-start readings, or change per calendar day.
 * 4. _update renders comparisons, the appropriate footer, and export controls.
 *
 * Month boundaries use Home Assistant's time zone. Recorded boundary readings
 * are the latest hourly states ending at or before the boundary; their
 * timestamps represent statistics-period ends, not exact device report times.
 * A manual endpoint replaces the recorder change with endpoint subtraction:
 * missing or decreasing endpoints are unavailable, and a reset between
 * endpoints cannot be reconstructed. The latest-reading footer never uses
 * manual overrides; it uses live states for the current year or All, and
 * recorded hourly states for a past year.
 *
 * Based on Statistics Table Card by Zarvinx. MIT license; see LICENSE.
 */
const VERSION = '0.4.0-local8';

console.info(
  `%c STATISTICS-TABLE-CARD %c v${VERSION} `,
  'color: white; background: #1976d2; font-weight: bold; padding: 2px 4px;',
  'color: #1976d2; background: white; font-weight: bold; padding: 2px 4px;'
);

const SUPPORTED_FUNCTIONS = ['abs', 'min', 'max'];
const MONTH_FORMATS = ['short', 'long', 'numeric', '2-digit'];
const DISPLAY_MODES = ['change', 'start', 'daily'];
const MANUAL_LABELS = { en: 'Manual reading', de: 'Manueller Wert', fr: 'Relevé manuel', it: 'Lettura manuale', es: 'Lectura manual', nl: 'Handmatige stand' };

const TRANSLATIONS = {
  en: { month: 'Month', year: 'Year', all_years: 'All', total: 'Total', loading: 'Loading…', fetch_error: 'Failed to fetch statistics', export: 'Export', copy_tsv: 'Copy as TSV', copied: 'Copied!', download_csv: 'Download CSV', display_mode: 'Display', change: 'Monthly change', start: 'Month-start reading', daily: 'Change per day', recorded_at: 'Statistics period ended', last_reading: 'Latest reading', last_reported: 'Last reported', timestamp: 'Reading time', day: 'day' },
  de: { month: 'Monat', year: 'Jahr', all_years: 'Alle', total: 'Summe', loading: 'Lädt…', fetch_error: 'Statistiken konnten nicht geladen werden', export: 'Exportieren', copy_tsv: 'Als TSV kopieren', copied: 'Kopiert!', download_csv: 'CSV herunterladen', display_mode: 'Ansicht', change: 'Monatliche Änderung', start: 'Monatsanfangswert', daily: 'Änderung pro Tag', recorded_at: 'Statistikzeitraum endete', last_reading: 'Letzter Wert', last_reported: 'Zuletzt gemeldet', timestamp: 'Zeitpunkt', day: 'Tag' },
  fr: { month: 'Mois', year: 'Année', all_years: 'Toutes', total: 'Total', loading: 'Chargement…', fetch_error: 'Impossible de charger les statistiques', export: 'Exporter', copy_tsv: 'Copier en TSV', copied: 'Copié !', download_csv: 'Télécharger CSV', display_mode: 'Affichage', change: 'Variation mensuelle', start: 'Relevé de début de mois', daily: 'Variation par jour', recorded_at: 'Fin de période statistique', last_reading: 'Dernier relevé', last_reported: 'Dernier signalement', timestamp: 'Heure du relevé', day: 'jour' },
  it: { month: 'Mese', year: 'Anno', all_years: 'Tutti', total: 'Totale', loading: 'Caricamento…', fetch_error: 'Impossibile caricare le statistiche', export: 'Esporta', copy_tsv: 'Copia come TSV', copied: 'Copiato!', download_csv: 'Scarica CSV', display_mode: 'Visualizzazione', change: 'Variazione mensile', start: 'Lettura di inizio mese', daily: 'Variazione giornaliera', recorded_at: 'Fine del periodo statistico', last_reading: 'Ultima lettura', last_reported: 'Ultima segnalazione', timestamp: 'Ora della lettura', day: 'giorno' },
  es: { month: 'Mes', year: 'Año', all_years: 'Todos', total: 'Total', loading: 'Cargando…', fetch_error: 'No se pudieron cargar las estadísticas', export: 'Exportar', copy_tsv: 'Copiar como TSV', copied: '¡Copiado!', download_csv: 'Descargar CSV', display_mode: 'Vista', change: 'Cambio mensual', start: 'Lectura de inicio de mes', daily: 'Cambio diario', recorded_at: 'Fin del período estadístico', last_reading: 'Última lectura', last_reported: 'Último informe', timestamp: 'Hora de lectura', day: 'día' },
  nl: { month: 'Maand', year: 'Jaar', all_years: 'Alle', total: 'Totaal', loading: 'Laden…', fetch_error: 'Statistieken konden niet worden geladen', export: 'Exporteren', copy_tsv: 'Kopiëren als TSV', copied: 'Gekopieerd!', download_csv: 'CSV downloaden', display_mode: 'Weergave', change: 'Maandelijkse wijziging', start: 'Beginstand van de maand', daily: 'Wijziging per dag', recorded_at: 'Einde statistiekperiode', last_reading: 'Laatste stand', last_reported: 'Laatst gemeld', timestamp: 'Tijdstip', day: 'dag' },
};

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

class StatisticsTableCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._year = new Date().getFullYear();
    this._hass = null;
    this._config = null;
    this._loading = false;
    this._error = null;
    this._data = null;
    this._mode = 'change';
    this._requestId = 0;
    this._startData = null;
    this._startYear = null;
  }

  disconnectedCallback() {
    if (this._closeExportMenu) {
      document.removeEventListener('click', this._closeExportMenu);
      this._closeExportMenu = null;
    }
  }

  // Home Assistant supplies fresh state objects; only the live footer is updated
  // in place, preserving scroll position and the open export menu.
  set hass(hass) {
    const firstSet = !this._hass;
    const previous = this._hass;
    this._hass = hass;
    if (firstSet && !this._configuredYear) this._year = this._dateParts(new Date()).year;
    if (firstSet && this._config) {
      this._fetchAndRender();
    } else if (this._config && this._mode === 'start' && !this._loading && !this._error
      && (this._year === 'all' || this._year === this._dateParts(new Date()).year)
      && this._config.entities.some(entity => {
        if (entity.type !== 'entity') return false;
        const oldState = previous?.states?.[entity.entity];
        const newState = hass.states?.[entity.entity];
        return oldState?.state !== newState?.state
          || oldState?.last_reported !== newState?.last_reported
          || oldState?.last_updated !== newState?.last_updated;
      })) {
      this._updateLastReading();
    }
  }

  /** Validate configuration and bind derived-column references before fetching. */
  setConfig(config) {
    if (!config.entities || !Array.isArray(config.entities) || config.entities.length === 0) {
      throw new Error('statistics-table-card: entities array is required');
    }
    const missing = config.missing ?? 'zero';
    if (!['zero', 'strict'].includes(missing)) {
      throw new Error('statistics-table-card: missing must be "zero" or "strict"');
    }
    const normalizedEntities = config.entities.map((entry, index) => this._normalizeEntity(entry, index, missing));
    normalizedEntities.forEach((entity) => {
      if (entity.type !== 'derived') return;
      entity.formulaAst = this._parseFormula(entity.formula);
      this._bindFormulaReferences(entity.formulaAst, normalizedEntities);
    });
    this._validateDerivedGraph(normalizedEntities);
    if (config.month_format !== undefined && !MONTH_FORMATS.includes(config.month_format)) {
      throw new Error(`statistics-table-card: month_format must be one of ${MONTH_FORMATS.join(', ')}`);
    }
    if (config.display_mode !== undefined && !DISPLAY_MODES.includes(config.display_mode)) {
      throw new Error(`statistics-table-card: display_mode must be one of ${DISPLAY_MODES.join(', ')}`);
    }
    if (config.start_year !== undefined
      && (!/^\d{4}$/.test(String(config.start_year)) || Number(config.start_year) < 2)) {
      throw new Error('statistics-table-card: start_year must be a four-digit year');
    }
    this._config = {
      title: config.title || 'Monthly Statistics',
      hide_empty: config.hide_empty ?? false,
      language: config.language || null,
      month_format: config.month_format || 'short',
      labels: config.labels || {},
      entities: normalizedEntities,
    };
    if (config.display_mode !== undefined) this._mode = config.display_mode;
    this._startData = null;
    this._startYear = config.start_year === undefined ? null : Number(config.start_year);
    this._configuredYear = config.year !== undefined;
    if (config.year !== undefined) {
      const parsedYear = Number.parseInt(config.year, 10);
      if (!Number.isNaN(parsedYear)) {
        this._year = parsedYear;
      }
    } else {
      this._year = this._hass ? this._dateParts(new Date()).year : new Date().getFullYear();
    }
    if (this._startYear !== null && this._configuredYear && this._year < this._startYear) {
      throw new Error('statistics-table-card: year cannot be earlier than start_year');
    }
    if (this._hass) {
      this._fetchAndRender();
    }
  }

  _normalizeEntity(entry, index, missing) {
    if (typeof entry === 'string') entry = { entity: entry };

    const isDerived = entry.type === 'derived' || !!entry.formula;
    const entity = {
      unit: '',
      decimals: 1,
      yoy: false,
      mom: false,
      invert_delta: false,
      hidden: false,
      ...entry,
    };

    if (entity.yoy === true) entity.yoy = 'percent';
    if (entity.mom === true) entity.mom = 'percent';

    if (isDerived) {
      if (entity.manual_readings !== undefined) {
        throw new Error('statistics-table-card: manual_readings can only be used with source entities');
      }
      if (!entity.formula || typeof entity.formula !== 'string') {
        throw new Error('statistics-table-card: derived columns require a formula string');
      }
      const missingMode = entity.missing ?? missing;
      if (!['zero', 'strict'].includes(missingMode)) {
        throw new Error('statistics-table-card: missing must be "zero" or "strict"');
      }
      return {
        ...entity,
        type: 'derived',
        missing: missingMode,
        id: entity.id || `derived_${index}`,
        name: entity.name || entity.id || `Derived ${index + 1}`,
      };
    }

    if (!entity.entity) {
      throw new Error('statistics-table-card: entity is required for non-derived columns');
    }

    if (entity.manual_readings !== undefined && !Array.isArray(entity.manual_readings)) {
      throw new Error('statistics-table-card: manual_readings must be a list');
    }
    // Keep per-column overrides keyed by local calendar date, including zeroes.
    const manualReadings = {};
    for (const reading of entity.manual_readings || []) {
      if (!reading || typeof reading.timestamp !== 'string'
        || !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(reading.timestamp)
        || Number(reading.timestamp.slice(0, 4)) < 2
        || Number(reading.timestamp.slice(0, 4)) > 9998
        || typeof reading.value !== 'number' || !Number.isFinite(reading.value)) {
        throw new Error('statistics-table-card: manual readings require a month-start date (YYYY-MM-01) and a finite numeric value');
      }
      if (Object.hasOwn(manualReadings, reading.timestamp)) {
        throw new Error(`statistics-table-card: duplicate manual reading for ${reading.timestamp}`);
      }
      manualReadings[reading.timestamp] = reading.value;
    }
    return {
      ...entity,
      type: 'entity',
      id: entity.id || entity.entity,
      name: entity.name || entity.entity,
      manualReadings,
    };
  }

  /**
   * Discover the first year if necessary and fetch data for the current view.
   * The request id prevents an older async response from replacing a newer view.
   */
  async _fetchAndRender() {
    if (!this._hass || !this._config) return;

    const requestId = ++this._requestId;
    this._loading = true;
    this._error = null;
    this._update();

    try {
      const statIds = [...new Set(this._config.entities
        .filter(e => e.type === 'entity' && e.entity !== 'none')
        .map(e => e.entity))];
      const currentYear = this._dateParts(new Date()).year;
      if (this._startYear === null) {
        const years = [];
        for (const entity of this._config.entities) {
          if (entity.type !== 'entity') continue;
          years.push(...Object.keys(entity.manualReadings)
            .map(date => Number(date.slice(0, 4))).filter(year => year <= currentYear));
        }
        if (this._configuredYear && typeof this._year === 'number') years.push(this._year);
        // Only earlier recorder years can extend the range already known.
        const earliestKnown = Math.min(currentYear, ...years);
        if (statIds.length && earliestKnown > 2) {
          const history = await this._hass.callWS({
            type: 'recorder/statistics_during_period',
            start_time: '0002-01-01T00:00:00Z',
            end_time: new Date(this._monthStart(earliestKnown, 0).getTime() - 1).toISOString(),
            period: 'year',
            statistic_ids: statIds,
            types: ['state'],
          });
          if (requestId !== this._requestId) return;
          years.push(...Object.values(history).flat()
            .filter(point => Number.isFinite(point.start))
            .map(point => this._dateParts(new Date(point.start)).year)
            .filter(year => year < earliestKnown));
        }
        this._startYear = years.length ? Math.min(...years) : currentYear;
      }
      if (this._startYear > currentYear || (this._year !== 'all'
        && (this._year < this._startYear || this._year > currentYear))) {
        throw new Error('statistics-table-card: selected year and start_year must be within the available year range');
      }
      const [firstYear, lastYear] = this._yearRange();
      const needsPrevious = this._config.entities.some(e => e.yoy || e.mom);
      const [data, startData] = await Promise.all([
        this._fetchChanges(needsPrevious ? firstYear - 1 : firstYear, lastYear),
        this._needsBoundaryData() ? this._fetchStartData(statIds) : Promise.resolve(null),
      ]);
      if (requestId !== this._requestId) return;
      this._data = data;
      this._startData = startData;
    } catch (err) {
      if (requestId !== this._requestId) return;
      this._error = err.message || this._t('fetch_error');
    }

    this._loading = false;
    this._update();
  }

  _timeZone() {
    return this._hass.config.time_zone;
  }

  _yearRange() {
    return this._year === 'all'
      ? [this._startYear, this._dateParts(new Date()).year]
      : [this._year, this._year];
  }

  _monthKey(year, month) {
    const date = new Date(0);
    date.setUTCFullYear(year, month, 1);
    return `${date.getUTCFullYear().toString().padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-01`;
  }

  _hasManualReadings(firstYear, lastYear) {
    const start = this._monthKey(firstYear, 0);
    const end = this._monthKey(lastYear + 1, 0);
    return this._config.entities.some(entity => entity.type === 'entity'
      && Object.keys(entity.manualReadings).some(date => date >= start && date <= end));
  }

  /**
   * Request recorder changes only for months/IDs needed by at least one column.
   * Adjacent months with the same ID set share a request; duplicate source IDs
   * remain included if any of their columns lacks manual endpoints.
   */
  async _fetchChanges(firstYear, lastYear) {
    const sources = this._config.entities.filter(entity => entity.type === 'entity' && entity.entity !== 'none');
    const groups = [];
    for (let year = firstYear; year <= lastYear; year++) {
      for (let month = 0; month < 12; month++) {
        const startKey = this._monthKey(year, month);
        const endKey = this._monthKey(year, month + 1);
        const ids = [...new Set(sources.filter(entity =>
          !Object.hasOwn(entity.manualReadings, startKey) && !Object.hasOwn(entity.manualReadings, endKey)
        ).map(entity => entity.entity))].sort();
        const start = this._monthStart(year, month).getTime();
        const end = this._monthStart(year, month + 1).getTime();
        const previous = groups[groups.length - 1];
        const idKey = JSON.stringify(ids);
        if (previous && previous.end === start && previous.idKey === idKey) {
          previous.end = end;
        } else {
          groups.push({ start, end, ids, idKey });
        }
      }
    }
    const result = {};
    await Promise.all(groups.filter(group => group.ids.length).map(async group => {
      const data = await this._hass.callWS({
        type: 'recorder/statistics_during_period',
        start_time: new Date(group.start).toISOString(),
        // Recorder expands the end to the end of its containing month.
        end_time: new Date(group.end - 1).toISOString(),
        period: 'month',
        statistic_ids: group.ids,
        types: ['change'],
      });
      for (const id of group.ids) {
        const points = (data[id] || []).filter(point => point.start >= group.start && point.start < group.end);
        if (points.length) (result[id] ||= []).push(...points);
      }
    }));
    for (const points of Object.values(result)) points.sort((a, b) => a.start - b.start);
    return result;
  }

  _boundaryFirstYear(firstYear) {
    const needsPrevious = this._config.entities.some(entity => entity.yoy || entity.mom);
    return this._mode !== 'start' && needsPrevious && this._hasManualReadings(firstYear - 1, firstYear - 1)
      ? firstYear - 1 : firstYear;
  }

  _needsBoundaryData() {
    const [firstYear, lastYear] = this._yearRange();
    return this._mode === 'start' || this._hasManualReadings(this._boundaryFirstYear(firstYear), lastYear);
  }

  _dateParts(date) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: this._timeZone(), year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23',
    }).formatToParts(date);
    return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
  }

  /**
   * Resolve a zero-based calendar month to its midnight instant in HA's zone.
   * Iterative corrections handle offsets and daylight-saving transitions.
   */
  _monthStart(year, month) {
    const nominal = new Date(0);
    nominal.setUTCFullYear(year, month, 1);
    nominal.setUTCHours(0, 0, 0, 0);
    const target = nominal.getTime();
    let timestamp = target;
    for (let i = 0; i < 4; i++) {
      const parts = this._dateParts(new Date(timestamp));
      const local = new Date(0);
      local.setUTCFullYear(parts.year, parts.month - 1, parts.day);
      local.setUTCHours(parts.hour, parts.minute, parts.second, 0);
      const correction = target - local.getTime();
      if (!correction) return new Date(timestamp);
      timestamp += correction;
    }
    throw new Error('statistics-table-card: could not resolve month boundary in Home Assistant time zone');
  }

  /**
   * Fetch missing boundary readings and, for past-year start mode, the latest
   * reading within that year. The result holds year/month/ID readings, `last`
   * readings, and coverage metadata for deciding whether a mode needs a reload.
   *
   * Monthly states identify candidate periods; bounded hourly queries then find
   * the newest usable state at or before each boundary, falling back through
   * earlier candidates when needed. Manual boundaries are not scheduled.
   */
  async _fetchStartData(statIds) {
    const [rangeStart, lastYear] = this._yearRange();
    const firstYear = this._boundaryFirstYear(rangeStart);
    const endTime = this._monthStart(lastYear + 1, 0);
    const sources = this._config.entities.filter(entity =>
      entity.type === 'entity' && statIds.includes(entity.entity) && entity.entity !== 'none');
    const result = { last: {}, firstYear, completeStarts: this._mode === 'start' };
    const now = Date.now();
    const tasks = new Map();
    const boundaries = new Map();
    for (let year = firstYear; year <= lastYear; year++) {
      result[year] = Array.from({ length: 12 }, () => ({}));
    }
    if (endTime.getTime() <= now) result[lastYear + 1] = [{}];

    const schedule = (entity, year, month, last = false) => {
      const monthKey = this._monthKey(year, month);
      if (!last && Object.hasOwn(entity.manualReadings, monthKey)) return;
      if (!boundaries.has(monthKey)) boundaries.set(monthKey, this._monthStart(year, month).getTime());
      const boundary = boundaries.get(monthKey);
      if (boundary > now) return;
      const [targetYear, targetMonth] = monthKey.split('-').map(Number);
      const target = last ? result.last : result[targetYear]?.[targetMonth - 1];
      if (!target) return;
      const lowerBound = last ? this._monthStart(lastYear, 0).getTime() : -Infinity;
      const key = `${entity.entity}|${boundary}|${lowerBound}`;
      if (!tasks.has(key)) tasks.set(key, { id: entity.entity, boundary, lowerBound, target });
    };

    for (let year = firstYear; year <= lastYear; year++) {
      for (let month = 0; month < 12; month++) {
        for (const entity of sources) {
          if (this._mode === 'start') {
            schedule(entity, year, month);
          }
          if (Object.hasOwn(entity.manualReadings, this._monthKey(year, month))
            || Object.hasOwn(entity.manualReadings, this._monthKey(year, month + 1))) {
            schedule(entity, year, month);
            schedule(entity, year, month + 1);
          }
        }
      }
    }
    if (this._mode === 'start' && endTime.getTime() <= now) {
      for (const entity of sources) schedule(entity, lastYear + 1, 0, true);
    }
    if (!tasks.size) return result;

    // Aggregate the required search ranges per ID before querying candidates.
    const ranges = new Map();
    for (const task of tasks.values()) {
      const range = ranges.get(task.id) || { lowerBound: Infinity, boundary: -Infinity };
      range.lowerBound = Math.min(range.lowerBound, task.lowerBound);
      range.boundary = Math.max(range.boundary, task.boundary);
      ranges.set(task.id, range);
    }
    const monthGroups = new Map();
    for (const [id, range] of ranges) {
      const key = `${range.lowerBound}:${range.boundary}`;
      if (!monthGroups.has(key)) monthGroups.set(key, { ...range, ids: [] });
      monthGroups.get(key).ids.push(id);
    }
    const months = {};
    await Promise.all([...monthGroups.values()].map(async group => {
      const data = await this._hass.callWS({
        type: 'recorder/statistics_during_period',
        start_time: Number.isFinite(group.lowerBound)
          ? new Date(group.lowerBound).toISOString() : '0002-01-01T00:00:00Z',
        end_time: new Date(group.boundary - 1).toISOString(),
        period: 'month',
        statistic_ids: group.ids,
        types: ['state'],
      });
      for (const id of group.ids) months[id] = data[id] || [];
    }));
    for (const task of tasks.values()) {
      task.candidates = (months[task.id] || [])
        .filter(point => point.start < task.boundary && point.end > task.lowerBound)
        .sort((a, b) => b.start - a.start);
      task.index = 0;
    }

    // Batch matching hourly windows while each task searches newest to oldest.
    let pending = [...tasks.values()];
    while (pending.length) {
      const groups = new Map();
      for (const task of pending) {
        const candidate = task.candidates[task.index];
        if (!candidate) continue;
        const end = Math.min(candidate.end + 3600000, task.boundary);
        const key = `${candidate.start}:${end}`;
        if (!groups.has(key)) groups.set(key, { start: candidate.start, end, tasks: [] });
        groups.get(key).tasks.push(task);
      }
      if (!groups.size) break;
      await Promise.all([...groups.values()].map(async group => {
        const hourly = await this._hass.callWS({
          type: 'recorder/statistics_during_period',
          start_time: new Date(group.start - 3600000).toISOString(),
          end_time: new Date(group.end).toISOString(),
          period: 'hour',
          statistic_ids: [...new Set(group.tasks.map(task => task.id))],
          types: ['state'],
        });
        for (const task of group.tasks) {
          const point = (hourly[task.id] || [])
            .filter(item => Number.isFinite(item.state) && item.end <= task.boundary && item.end > task.lowerBound)
            .sort((a, b) => b.end - a.end)[0];
          if (point) {
            task.target[task.id] = { value: point.state, timestamp: point.end };
            task.done = true;
          } else {
            task.index++;
          }
        }
      }));
      pending = pending.filter(task => !task.done && task.index < task.candidates.length);
    }
    return result;
  }

  _resolveSourceIndex(ref, entities) {
    const sourceIndex = entities.findIndex(entity => entity.id === ref || entity.entity === ref);
    if (sourceIndex === -1) {
      throw new Error(`statistics-table-card: unknown source "${ref}"`);
    }
    return sourceIndex;
  }

  _tokenizeFormula(formula) {
    const tokens = [];
    let index = 0;

    while (index < formula.length) {
      const char = formula[index];

      if (/\s/.test(char)) {
        index++;
        continue;
      }

      if ('+-*/(),'.includes(char)) {
        tokens.push({ type: char, value: char });
        index++;
        continue;
      }

      if (/\d/.test(char) || (char === '.' && /\d/.test(formula[index + 1] || ''))) {
        let end = index + 1;
        while (end < formula.length && /[\d.]/.test(formula[end])) end++;
        const value = Number(formula.slice(index, end));
        if (Number.isNaN(value)) {
          throw new Error(`statistics-table-card: invalid number in formula "${formula}"`);
        }
        tokens.push({ type: 'number', value });
        index = end;
        continue;
      }

      if (/[A-Za-z_]/.test(char)) {
        let end = index + 1;
        while (end < formula.length && /[A-Za-z0-9_.:-]/.test(formula[end])) end++;
        tokens.push({ type: 'identifier', value: formula.slice(index, end) });
        index = end;
        continue;
      }

      throw new Error(`statistics-table-card: invalid token "${char}" in formula "${formula}"`);
    }

    return tokens;
  }

  /**
   * Parse the supported arithmetic and functions into an AST rather than
   * evaluating JavaScript. Multiplication/division bind tighter than addition.
   */
  _parseFormula(formula) {
    const tokens = this._tokenizeFormula(formula);
    let position = 0;

    const peek = () => tokens[position];
    const consume = (type) => {
      const token = tokens[position];
      if (!token || token.type !== type) {
        throw new Error(`statistics-table-card: expected "${type}" in formula "${formula}"`);
      }
      position++;
      return token;
    };

    const parsePrimary = () => {
      const token = peek();
      if (!token) {
        throw new Error(`statistics-table-card: unexpected end of formula "${formula}"`);
      }

      if (token.type === 'number') {
        position++;
        return { type: 'number', value: token.value };
      }

      if (token.type === 'identifier') {
        position++;
        if (peek() && peek().type === '(') {
          const functionName = token.value;
          if (!SUPPORTED_FUNCTIONS.includes(functionName)) {
            throw new Error(`statistics-table-card: unsupported function "${functionName}"`);
          }
          consume('(');
          const args = [];
          if (peek() && peek().type !== ')') {
            while (true) {
              args.push(parseExpression());
              if (!peek() || peek().type !== ',') break;
              consume(',');
            }
          }
          consume(')');
          return { type: 'function', name: functionName, args };
        }
        return { type: 'ref', ref: token.value };
      }

      if (token.type === '(') {
        consume('(');
        const expression = parseExpression();
        consume(')');
        return expression;
      }

      if (token.type === '+' || token.type === '-') {
        position++;
        return { type: 'unary', op: token.type, arg: parsePrimary() };
      }

      throw new Error(`statistics-table-card: unexpected token "${token.value}" in formula "${formula}"`);
    };

    const parseMultiplicative = () => {
      let node = parsePrimary();
      while (peek() && (peek().type === '*' || peek().type === '/')) {
        const op = consume(peek().type).type;
        node = { type: 'binary', op, left: node, right: parsePrimary() };
      }
      return node;
    };

    const parseExpression = () => {
      let node = parseMultiplicative();
      while (peek() && (peek().type === '+' || peek().type === '-')) {
        const op = consume(peek().type).type;
        node = { type: 'binary', op, left: node, right: parseMultiplicative() };
      }
      return node;
    };

    const ast = parseExpression();
    if (position !== tokens.length) {
      throw new Error(`statistics-table-card: unexpected token "${tokens[position].value}" in formula "${formula}"`);
    }
    return ast;
  }

  _bindFormulaReferences(node, entities) {
    if (node.type === 'ref') {
      node.index = this._resolveSourceIndex(node.ref, entities);
      return;
    }

    if (node.type === 'binary') {
      this._bindFormulaReferences(node.left, entities);
      this._bindFormulaReferences(node.right, entities);
      return;
    }

    if (node.type === 'unary') {
      this._bindFormulaReferences(node.arg, entities);
      return;
    }

    if (node.type === 'function') {
      node.args.forEach((arg) => this._bindFormulaReferences(arg, entities));
    }
  }

  // Zero substitution applies to missing source readings, not failed derived
  // expressions. Division by zero and invalid operands remain unavailable.
  _evalFormulaNode(node, entities, values, visiting, missing) {
    if (node.type === 'number') return node.value;

    if (node.type === 'ref') {
      const value = this._resolveEntityValue(entities, node.index, values, visiting);
      if (missing === 'zero' && entities[node.index].type === 'entity' && value == null) {
        return 0;
      }
      return value;
    }

    if (node.type === 'unary') {
      const value = this._evalFormulaNode(node.arg, entities, values, visiting, missing);
      if (value === null || value === undefined || isNaN(value)) return null;
      return node.op === '-' ? -value : value;
    }

    if (node.type === 'binary') {
      const left = this._evalFormulaNode(node.left, entities, values, visiting, missing);
      const right = this._evalFormulaNode(node.right, entities, values, visiting, missing);
      if (left === null || left === undefined || isNaN(left) || right === null || right === undefined || isNaN(right)) {
        return null;
      }
      if (node.op === '+') return left + right;
      if (node.op === '-') return left - right;
      if (node.op === '*') return left * right;
      if (node.op === '/') return right === 0 ? null : left / right;
    }

    if (node.type === 'function') {
      const args = node.args.map((arg) => this._evalFormulaNode(arg, entities, values, visiting, missing));
      if (args.some((value) => value === null || value === undefined || isNaN(value))) return null;
      if (node.name === 'abs') return args.length === 1 ? Math.abs(args[0]) : null;
      if (node.name === 'min') return args.length > 0 ? Math.min(...args) : null;
      if (node.name === 'max') return args.length > 0 ? Math.max(...args) : null;
    }

    return null;
  }

  // Resolve forward references lazily, memoizing values and detecting cycles.
  _resolveEntityValue(entities, entityIndex, values, visiting = new Set()) {
    const currentValue = values[entityIndex];
    if (currentValue !== undefined) return currentValue;

    const entity = entities[entityIndex];
    if (entity.type !== 'derived') return currentValue;

    if (visiting.has(entityIndex)) {
      throw new Error(`statistics-table-card: circular dependency involving "${entity.id}"`);
    }

    visiting.add(entityIndex);
    const computed = this._evalFormulaNode(entity.formulaAst, entities, values, visiting, entity.missing);
    values[entityIndex] = computed;
    visiting.delete(entityIndex);
    return computed;
  }

  _validateDerivedGraph(entities) {
    entities.forEach((entity, index) => {
      if (entity.type !== 'derived') return;
      this._resolveEntityValue(entities, index, new Array(entities.length));
    });
  }

  // A formula, including a constant, must not create data in an empty month.
  _evaluateDerivedValues(entities, values) {
    const hasData = entities.some((entity, index) =>
      entity.type === 'entity' && Number.isFinite(values[index]));
    entities.forEach((entity, index) => {
      if (entity.type !== 'derived') return;
      values[index] = hasData ? this._resolveEntityValue(entities, index, values) : null;
    });
  }

  _language() {
    return this._config?.language
      || this._hass?.locale?.language
      || this._hass?.language
      || 'en';
  }

  _t(key) {
    const override = this._config?.labels[key];
    if (override !== undefined && override !== null) return String(override);
    const lang = this._language().toLowerCase();
    if (key === 'manual') return MANUAL_LABELS[lang] || MANUAL_LABELS[lang.split('-')[0]] || MANUAL_LABELS.en;
    const table = TRANSLATIONS[lang] || TRANSLATIONS[lang.split('-')[0]] || TRANSLATIONS.en;
    return table[key] ?? TRANSLATIONS.en[key];
  }

  _numberLocale() {
    if (this._config?.language) return { locale: this._config.language, grouping: true };
    const format = this._hass?.locale?.number_format;
    // Mirrors the "Number format" choice in the HA user profile
    if (format === 'comma_decimal') return { locale: 'en-US', grouping: true };
    if (format === 'decimal_comma') return { locale: 'de', grouping: true };
    if (format === 'space_comma') return { locale: 'fr', grouping: true };
    if (format === 'quote_decimal') return { locale: 'de-CH', grouping: true };
    if (format === 'none') return { locale: 'en-US', grouping: false };
    if (format === 'system') return { locale: undefined, grouping: true };
    return { locale: this._language(), grouping: true };
  }

  _formatNumber(value, decimals) {
    const { locale, grouping } = this._numberLocale();
    const key = `${locale}|${grouping}|${decimals}`;
    this._numberFormatters = this._numberFormatters || {};
    if (!this._numberFormatters[key]) {
      const options = { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouping };
      try {
        this._numberFormatters[key] = new Intl.NumberFormat(locale, options);
      } catch (_) {
        this._numberFormatters[key] = new Intl.NumberFormat('en', options);
      }
    }
    return this._numberFormatters[key].format(value);
  }

  _monthLabels() {
    const custom = this._config.labels.months;
    if (Array.isArray(custom) && custom.length === 12) return custom.map(String);

    const format = this._config.month_format;
    let formatter;
    try {
      formatter = new Intl.DateTimeFormat(this._language(), { month: format });
    } catch (_) {
      formatter = new Intl.DateTimeFormat('en', { month: format });
    }
    return Array.from({ length: 12 }, (_, m) => {
      const label = formatter.format(new Date(2000, m, 1));
      // Some locales abbreviate with a trailing dot (e.g. de "Jan."), which looks noisy in a table
      return format === 'short' ? label.replace(/\.$/, '') : label;
    });
  }

  /** Prefer a manual reading to fetched data; future boundaries are unavailable. */
  _boundaryReading(entity, year, month) {
    const boundary = this._monthStart(year, month).getTime();
    if (boundary > Date.now()) return null;
    const key = this._monthKey(year, month);
    if (Object.hasOwn(entity.manualReadings, key)) {
      return { value: entity.manualReadings[key], timestamp: boundary, manual: true };
    }
    const parts = this._dateParts(new Date(boundary));
    return this._startData?.[parts.year]?.[parts.month - 1]?.[entity.entity] || null;
  }

  // Count today as a full calendar day in the current month; use full past months.
  _dailyAverageDays(year, month, today) {
    return year === today.year && month === today.month - 1
      ? today.day : new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  }

  /**
   * Build source and derived values for each month, then attach the prior
   * month/year values used by comparisons. The same rows feed table and export.
   */
  _buildRows() {
    const { entities } = this._config;
    const needsYoy = entities.some(e => e.yoy);
    const monthLabels = this._monthLabels();
    const today = this._mode === 'daily' ? this._dateParts(new Date()) : null;
    const years = new Map();
    const makeYear = year => {
      if (years.has(year)) return years.get(year);
      const rows = Array.from({ length: 12 }, (_, month) => ({
        year,
        monthIndex: month,
        label: `${this._mode === 'start'
          ? new Intl.DateTimeFormat(this._language(), { month: this._config.month_format, day: 'numeric', timeZone: 'UTC' })
            .format(new Date(Date.UTC(2000, month, 1)))
          : monthLabels[month]}${this._year === 'all' ? ` ${year}` : ''}`,
        values: new Array(entities.length).fill(undefined),
        timestamps: new Array(entities.length),
        manual: new Array(entities.length).fill(false),
      }));
      entities.forEach((entity, index) => {
        if (entity.type !== 'entity') return;
        if (this._mode === 'start') {
          // Manual endpoints take precedence over recorder changes. Subtraction
          // cannot account for a reset that occurred between the two readings.
          rows.forEach(row => {
            const point = this._boundaryReading(entity, year, row.monthIndex);
            row.values[index] = point?.value ?? null;
            row.timestamps[index] = point?.timestamp;
            row.manual[index] = point?.manual ?? false;
          });
          return;
        }
        (this._data[entity.entity] || []).forEach(point => {
          const parts = this._dateParts(new Date(point.start));
          if (parts.year !== year) return;
          const month = parts.month - 1;
          rows[month].values[index] = point.change == null ? null
            : this._mode === 'daily' ? point.change / this._dailyAverageDays(year, month, today) : point.change;
        });
        rows.forEach(row => {
          const month = row.monthIndex;
          if (!Object.hasOwn(entity.manualReadings, this._monthKey(year, month))
            && !Object.hasOwn(entity.manualReadings, this._monthKey(year, month + 1))) return;
          const start = this._boundaryReading(entity, year, month);
          const end = this._boundaryReading(entity, year, month + 1);
          const change = start && end && end.value >= start.value ? end.value - start.value : null;
          row.values[index] = change === null || this._mode !== 'daily' ? change
            : change / this._dailyAverageDays(year, month, today);
        });
      });
      rows.forEach(row => this._evaluateDerivedValues(entities, row.values));
      years.set(year, rows);
      return rows;
    };
    const [firstYear, lastYear] = this._yearRange();
    const allRows = [];
    for (let year = firstYear; year <= lastYear; year++) {
      const rows = makeYear(year);
      const previous = makeYear(year - 1);
      rows.forEach((row, month) => {
        row.prev = needsYoy ? previous[month].values : null;
        row.previousMonth = month === 0 ? previous[11].values : rows[month - 1].values;
      });
      allRows.push(...rows);
    }
    return allRows;
  }

  /** Build the start-mode footer from live states or the selected past year. */
  _lastReadingRow(currentYear) {
    const { entities } = this._config;
    const live = this._year === 'all' || this._year === currentYear;
    const row = {
      label: this._t('last_reading'),
      values: new Array(entities.length).fill(null),
      timestamps: new Array(entities.length),
      live,
    };
    entities.forEach((entity, index) => {
      if (entity.type !== 'entity') return;
      if (live) {
        const state = this._hass.states?.[entity.entity];
        const text = state?.state;
        const value = typeof text === 'string' && text.trim() ? Number(text) : NaN;
        if (!Number.isFinite(value)) return;
        row.values[index] = value;
        const timestamp = Date.parse(state.last_reported || state.last_updated || state.last_changed);
        if (Number.isFinite(timestamp)) row.timestamps[index] = timestamp;
      } else {
        const point = this._startData?.last?.[entity.entity];
        if (point) {
          row.values[index] = point.value;
          row.timestamps[index] = point.timestamp;
        }
      }
    });
    entities.forEach((entity, index) => {
      if (entity.type === 'derived') row.values[index] = undefined;
    });
    this._evaluateDerivedValues(entities, row.values);
    return row;
  }

  // Hide only the expected midnight; show stale midnight dates and other times.
  _readingTime(timestamp, boundary, live = false) {
    if (!Number.isFinite(timestamp)) return '';
    if (live) {
      const actual = this._dateParts(new Date(timestamp));
      const today = this._dateParts(new Date());
      if (actual.year === today.year && actual.month === today.month && actual.day === today.day
        && actual.hour === 0 && actual.minute === 0 && actual.second === 0) return '';
    } else if (timestamp === boundary) {
      return '';
    }
    const formatted = new Intl.DateTimeFormat(this._language(), {
      timeZone: this._timeZone(), dateStyle: 'short', timeStyle: 'short',
    }).format(new Date(timestamp));
    return `<div class="reading-time" title="${escapeHtml(this._t(live ? 'last_reported' : 'recorded_at'))}">${escapeHtml(formatted)}</div>`;
  }

  _lastReadingCell(row, index) {
    const boundary = row.live ? null : this._monthStart(this._year + 1, 0).getTime();
    return `${this._fmt(row.values[index], this._config.entities[index].decimals)}${this._readingTime(row.timestamps[index], boundary, row.live)}`;
  }

  _updateLastReading() {
    const row = this._lastReadingRow(this._dateParts(new Date()).year);
    this.shadowRoot.querySelectorAll('[data-last-index]').forEach(cell => {
      cell.innerHTML = this._lastReadingCell(row, Number(cell.dataset.lastIndex));
    });
  }

  _deltaHtml(current, prev, entity, mode) {
    if (!mode || current === null || isNaN(current) || prev === null || isNaN(prev)) return '';
    const delta = current - prev;
    const sign = delta >= 0 ? '+' : '';
    const arrow = delta > 0 ? '▲' : delta < 0 ? '▼' : '▸';
    const positive = entity.invert_delta ? delta < 0 : delta > 0;
    const negative = entity.invert_delta ? delta > 0 : delta < 0;
    const cls = positive ? 'yoy-up' : negative ? 'yoy-dn' : 'yoy-flat';
    const rawDelta = `${sign}${this._formatNumber(delta, entity.decimals)}`;
    const pctDelta = prev === 0 ? null : `${sign}${this._formatNumber(delta / Math.abs(prev) * 100, 1)}%`;

    let text = `${arrow} ${rawDelta}`;
    if (mode === 'both') {
      if (pctDelta !== null) text = `${text} (${pctDelta})`;
    } else if (mode !== 'raw') {
      if (pctDelta === null) return `<div class="yoy yoy-flat">▸ n/a</div>`;
      text = `${arrow} ${pctDelta}`;
    }
    return `<div class="yoy ${cls}">${text}</div>`;
  }

  _yoyHtml(current, prev, entity) {
    return this._deltaHtml(current, prev, entity, entity.yoy);
  }

  _fmt(value, decimals) {
    if (value === null || value === undefined || isNaN(value)) return '—';
    return this._formatNumber(value, decimals);
  }

  /**
   * Sum monthly changes or calculate day-weighted daily averages for each
   * source, excluding missing rows. Derived totals use those source aggregates.
   */
  _buildTotals(rows, entities, key) {
    const totals = new Array(entities.length);
    const today = this._mode === 'daily' ? this._dateParts(new Date()) : null;

    entities.forEach((entity, index) => {
      if (entity.type === 'entity') {
        const validRows = rows.filter(row => Number.isFinite(row[key][index]));
        if (!validRows.length) {
          totals[index] = null;
        } else if (this._mode === 'daily') {
          const yearOffset = key === 'prev' ? -1 : 0;
          const days = row => this._dailyAverageDays(row.year + yearOffset, row.monthIndex, today);
          totals[index] = validRows.reduce((sum, row) => sum + row[key][index] * days(row), 0)
            / validRows.reduce((sum, row) => sum + days(row), 0);
        } else {
          totals[index] = validRows.reduce((sum, row) => sum + row[key][index], 0);
        }
      }
    });

    this._evaluateDerivedValues(entities, totals);

    return totals;
  }

  _modeSelector() {
    return `<select class="display-mode" id="display-mode" aria-label="${escapeHtml(this._t('display_mode'))}">
      ${DISPLAY_MODES.map(mode => `<option value="${mode}" ${this._mode === mode ? 'selected' : ''}>${escapeHtml(this._t(mode))}</option>`).join('')}
    </select>`;
  }

  _yearSelector(currentYear) {
    const options = [];
    for (let year = this._startYear; year <= currentYear; year++) {
      options.push(`<option value="${year}" ${this._year === year ? 'selected' : ''}>${year}</option>`);
    }
    return `<select class="display-mode" id="year-select" aria-label="${escapeHtml(this._t('year'))}">
      ${options.join('')}
      <option value="all" ${this._year === 'all' ? 'selected' : ''}>${escapeHtml(this._t('all_years'))}</option>
    </select>`;
  }

  _bindYearSelector(root) {
    root.getElementById('year-select').addEventListener('change', event => {
      this._year = event.target.value === 'all' ? 'all' : Number(event.target.value);
      this._fetchAndRender();
    });
  }

  // Boundary data fetched for change mode may not cover the full start view.
  _bindModeSelector(root) {
    root.getElementById('display-mode').addEventListener('change', event => {
      this._mode = event.target.value;
      const [firstYear] = this._yearRange();
      if (this._error || (this._needsBoundaryData()
        && (!this._startData || this._startData.firstYear > this._boundaryFirstYear(firstYear)
          || (this._mode === 'start' && !this._startData.completeStarts)))) {
        this._fetchAndRender();
      } else {
        this._update();
      }
    });
  }

  /** Render the current state and rebind controls after replacing the shadow DOM. */
  _update() {
    const root = this.shadowRoot;

    if (this._loading) {
      root.innerHTML = `
        <style>
          :host { display: block; }
          .loading {
            padding: 40px 16px;
            text-align: center;
            color: var(--secondary-text-color);
            font-size: 13px;
            letter-spacing: 0.3px;
            opacity: 0.7;
          }
        </style>
        <ha-card><div class="loading">${escapeHtml(this._t('loading'))}</div></ha-card>
      `;
      return;
    }

    if (this._error) {
      const currentYear = this._dateParts(new Date()).year;
      const canChooseYear = this._startYear !== null && this._startYear <= currentYear;
      root.innerHTML = `
        <style>
          :host { display: block; }
          .error {
            padding: 16px;
            color: var(--error-color);
            font-size: 13px;
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 8px;
          }
          .display-mode { max-width: 100%; }
        </style>
        <ha-card><div class="error">&#9888; ${escapeHtml(this._error)} ${this._modeSelector()} ${canChooseYear ? this._yearSelector(currentYear) : ''}</div></ha-card>
      `;
      this._bindModeSelector(root);
      if (canChooseYear) this._bindYearSelector(root);
      return;
    }

    const { entities, title, hide_empty } = this._config;
    const allRows = this._buildRows();
    const rows = hide_empty
      ? allRows.filter(row => row.values.some(v => v !== null && !isNaN(v)))
      : allRows;
    const current = this._dateParts(new Date());
    const currentYear = current.year;

    const totals = this._mode === 'start' ? null : this._buildTotals(rows, entities, 'values');
    const lastRow = this._mode === 'start' ? this._lastReadingRow(currentYear) : null;
    const prevTotals = totals && allRows[0].prev
      ? this._buildTotals(rows, entities, 'prev')
      : null;

    const currentMonth = current.month - 1;
    // Hidden columns stay in values/totals so formulas can use them; they are only skipped when rendering/exporting
    const visibleCols = entities.map((_, i) => i).filter(i => !entities[i].hidden);

    root.innerHTML = `
      <style>
        :host { display: block; }
        ha-card { overflow: hidden; }

        .card-header {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          align-items: center;
          justify-content: space-between;
          padding: 14px 16px 10px;
          font-size: 15px;
          font-weight: 600;
          color: var(--primary-text-color);
          letter-spacing: 0.2px;
        }
        .display-mode {
          max-width: 100%;
          color: var(--primary-text-color);
          background: var(--card-background-color);
          border: 1px solid var(--divider-color);
          border-radius: 4px;
          padding: 5px;
        }

        .table-wrap {
          position: relative;
        }
        .table-scroll {
          overflow-x: auto;
          -webkit-overflow-scrolling: touch;
        }
        .table-scroll::-webkit-scrollbar { height: 4px; }
        .table-scroll::-webkit-scrollbar-track { background: transparent; }
        .table-scroll::-webkit-scrollbar-thumb {
          background: var(--divider-color, rgba(255,255,255,0.15));
          border-radius: 2px;
        }

        table {
          --table-surface: var(--ha-card-background, var(--card-background-color, #fff));
          --table-stripe: color-mix(in srgb, var(--primary-text-color, #212121) 3%, var(--table-surface));
          --table-hover: color-mix(in srgb, var(--primary-text-color, #212121) 6%, var(--table-surface));
          --table-current: color-mix(in srgb, var(--primary-color, #1976d2) 8%, var(--table-surface));
          --table-current-hover: color-mix(in srgb, var(--primary-color, #1976d2) 12%, var(--table-surface));
          border-collapse: separate;
          border-spacing: 0;
          font-size: 13px;
          width: max-content;
          min-width: 100%;
        }
        th {
          background: var(--table-surface);
          border-bottom: 1px solid var(--divider-color);
          padding: 6px 12px 8px;
          text-align: right;
          color: var(--secondary-text-color);
          font-size: 10.5px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.7px;
          white-space: nowrap;
        }
        th:first-child {
          text-align: left;
          padding-left: 16px;
          position: sticky;
          left: 0;
          z-index: 2;
          background: var(--table-surface);
        }
        th:last-child { padding-right: 16px; }
        th:first-child, td:first-child {
          border-right: 1px solid var(--divider-color);
        }

        tbody tr {
          --row-background: var(--table-surface);
        }
        tbody tr:nth-child(even) { --row-background: var(--table-stripe); }
        tbody tr:last-child td { border-bottom: none; }
        tbody tr:hover { --row-background: var(--table-hover); }

        tbody tr.current-month {
          --row-background: var(--table-current);
        }
        tbody tr.current-month:hover { --row-background: var(--table-current-hover); }
        tbody tr.current-month td:first-child {
          color: var(--primary-text-color);
          font-weight: 700;
          box-shadow: inset 3px 0 var(--primary-color, #1976d2);
        }

        td {
          background: var(--row-background, var(--table-surface));
          border-bottom: 1px solid var(--divider-color);
          transition: background-color 0.12s;
          padding: 7px 12px;
          text-align: right;
          color: var(--primary-text-color);
          white-space: nowrap;
          font-variant-numeric: tabular-nums;
        }
        td:first-child {
          text-align: left;
          padding-left: 16px;
          color: var(--secondary-text-color);
          font-size: 12.5px;
          font-weight: 500;
          position: sticky;
          left: 0;
          z-index: 1;
        }
        td:last-child { padding-right: 16px; }

        td.has-value {
          color: var(--primary-text-color);
          font-weight: 500;
        }
        td.no-value {
          color: var(--disabled-text-color, var(--secondary-text-color));
        }

        tfoot td {
          border-top: 2px solid var(--divider-color);
          border-bottom: none;
          padding: 9px 12px;
          text-align: right;
          font-weight: 600;
          font-size: 13px;
          color: var(--primary-text-color);
          font-variant-numeric: tabular-nums;
        }
        tfoot td:first-child {
          text-align: left;
          padding-left: 16px;
          color: var(--secondary-text-color);
          font-size: 12px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          position: sticky;
          left: 0;
          z-index: 1;
          background: var(--table-surface);
        }
        tfoot td:last-child { padding-right: 16px; }

        .unit {
          opacity: 0.5;
          font-size: 9.5px;
          margin-left: 1px;
          font-weight: 400;
          letter-spacing: 0;
          text-transform: none;
        }

        .export-wrap {
          position: relative;
        }
        .export-btn {
          background: none;
          border: none;
          cursor: pointer;
          color: var(--primary-text-color);
          opacity: 0.45;
          padding: 4px 6px;
          border-radius: 6px;
          font-size: 15px;
          line-height: 1;
          transition: opacity 0.15s, background 0.15s;
          display: flex;
          align-items: center;
        }
        .export-btn:hover { opacity: 0.9; background: var(--secondary-background-color, rgba(255,255,255,0.06)); }
        .export-menu {
          display: none;
          position: absolute;
          right: 0;
          top: calc(100% + 4px);
          background: var(--card-background-color, #1c1c1c);
          border: 1px solid var(--divider-color, rgba(255,255,255,0.12));
          border-radius: 8px;
          overflow: hidden;
          z-index: 10;
          min-width: 160px;
          box-shadow: 0 4px 16px rgba(0,0,0,0.4);
        }
        .export-menu.open { display: block; }
        .export-menu button {
          display: block;
          width: 100%;
          background: none;
          border: none;
          cursor: pointer;
          padding: 10px 14px;
          text-align: left;
          font-size: 13px;
          color: var(--primary-text-color);
          transition: background 0.1s;
          white-space: nowrap;
        }
        .export-menu button:hover { background: var(--secondary-background-color, rgba(255,255,255,0.06)); }

        .yoy {
          font-size: 10px;
          font-weight: 500;
          letter-spacing: 0.1px;
          margin-top: 1px;
          font-variant-numeric: tabular-nums;
        }
        .yoy-up   { color: var(--success-color, #4caf50); }
        .yoy-dn   { color: var(--error-color,   #f44336); }
        .yoy-flat { color: var(--secondary-text-color); opacity: 0.6; }
        .reading-time {
          color: var(--secondary-text-color);
          font-size: 10px;
          font-weight: 400;
          margin-top: 2px;
        }
      </style>
      <ha-card>
        <div class="card-header">
          <span>${escapeHtml(title)}</span>
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0;">
            ${this._modeSelector()}
            <div class="export-wrap">
              <button class="export-btn" id="btn-export" title="${escapeHtml(this._t('export'))}">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
                </svg>
              </button>
              <div class="export-menu" id="export-menu">
                <button id="btn-copy">${escapeHtml(this._t('copy_tsv'))}</button>
                <button id="btn-download">${escapeHtml(this._t('download_csv'))}</button>
              </div>
            </div>
            ${this._yearSelector(currentYear)}
          </div>
        </div>
        <div class="table-wrap">
          <div class="table-scroll" id="tscroll">
            <table>
              <thead>
                <tr>
                  <th>${escapeHtml(this._t('month'))}</th>
                  ${visibleCols.map(i => entities[i]).map(e => `<th>${escapeHtml(e.name)}${e.unit ? `<span class="unit">${escapeHtml(e.unit)}${this._mode === 'daily' ? `/${escapeHtml(this._t('day'))}` : ''}</span>` : ''}</th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${rows.map(row => `
                  <tr class="${row.year === currentYear && row.monthIndex === currentMonth ? 'current-month' : ''}">
                    <td>${escapeHtml(row.label)}</td>
                    ${visibleCols.map(i => {
                      const v = row.values[i];
                      const hasVal = v !== null && !isNaN(v);
                      const yoy = this._mode === 'start' ? '' : this._yoyHtml(v, row.prev ? row.prev[i] : null, entities[i]);
                      const momPrev = row.previousMonth[i];
                      const mom = this._mode !== 'start' && entities[i].mom ? this._deltaHtml(v, momPrev, entities[i], entities[i].mom) : '';
                      const boundary = this._mode === 'start' ? this._monthStart(row.year, row.monthIndex).getTime() : null;
                      const readingTime = this._readingTime(row.timestamps[i], boundary);
                      const manual = row.manual[i] ? `<sup title="${escapeHtml(this._t('manual'))}" aria-label="${escapeHtml(this._t('manual'))}">*</sup>` : '';
                      return `<td class="${hasVal ? 'has-value' : 'no-value'}">${this._fmt(v, entities[i].decimals)}${manual}${readingTime}${yoy}${mom}</td>`;
                    }).join('')}
                  </tr>
                `).join('')}
              </tbody>
              ${totals || lastRow ? `<tfoot>
                <tr>
                  <td>${escapeHtml(lastRow ? lastRow.label : this._t(this._mode === 'daily' ? 'daily' : 'total'))}</td>
                  ${visibleCols.map(i => {
                    if (lastRow) {
                      return `<td data-last-index="${i}">${this._lastReadingCell(lastRow, i)}</td>`;
                    }
                    const t = totals[i];
                    const yoy = prevTotals ? this._yoyHtml(t, prevTotals[i], entities[i]) : '';
                    return `<td>${this._fmt(t, entities[i].decimals)}${yoy}</td>`;
                  }).join('')}
                </tr>
              </tfoot>` : ''}
            </table>
          </div>
        </div>
      </ha-card>
    `;

    this._bindModeSelector(root);

    this._bindYearSelector(root);

    const fallbackCopy = (text, onDone) => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0;';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      // execCommand is deprecated but remains the only clipboard option on non-HTTPS origins
      try { document.execCommand('copy'); onDone(); } catch (_) {}
      document.body.removeChild(ta);
    };

    const exportBtn = root.getElementById('btn-export');
    const exportMenu = root.getElementById('export-menu');

    exportBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      exportMenu.classList.toggle('open');
    });

    if (this._closeExportMenu) document.removeEventListener('click', this._closeExportMenu);
    this._closeExportMenu = () => exportMenu.classList.remove('open');
    document.addEventListener('click', this._closeExportMenu);

    // Use the same displayed rows and footer, with separate timestamps in start mode.
    const buildExportData = () => {
      const header = [this._t('month'), ...visibleCols.flatMap(i => {
        const entity = entities[i];
        const unit = entity.unit ? ` (${entity.unit}${this._mode === 'daily' ? `/${this._t('day')}` : ''})` : '';
        return this._mode === 'start' ? [`${entity.name}${unit}`, `${entity.name} - ${this._t('timestamp')}`] : [`${entity.name}${unit}`];
      })];
      // Export keeps plain dot-decimal numbers so spreadsheets and scripts can parse them reliably
      const exportRow = (label, values, timestamps = []) => [label, ...visibleCols.flatMap(i => {
        const value = values[i];
        const formatted = Number.isFinite(value) ? value.toFixed(entities[i].decimals) : '';
        return this._mode === 'start'
          ? [formatted, timestamps[i] == null ? '' : new Date(timestamps[i]).toISOString()]
          : [formatted];
      })];
      const currentLastRow = lastRow?.live ? this._lastReadingRow(this._dateParts(new Date()).year) : lastRow;
      return [header, ...rows.map(row => exportRow(row.label, row.values, row.timestamps)),
        ...(currentLastRow ? [exportRow(currentLastRow.label, currentLastRow.values, currentLastRow.timestamps)]
          : totals ? [exportRow(this._t(this._mode === 'daily' ? 'daily' : 'total'), totals)] : [])];
    };

    root.getElementById('btn-copy').addEventListener('click', () => {
      const tsv = buildExportData().map(r => r.join('\t')).join('\n');
      const confirm = () => {
        const btn = root.getElementById('btn-copy');
        if (btn) { btn.textContent = this._t('copied'); setTimeout(() => { btn.textContent = this._t('copy_tsv'); }, 1500); }
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(tsv).then(confirm).catch(() => fallbackCopy(tsv, confirm));
      } else {
        fallbackCopy(tsv, confirm);
      }
      exportMenu.classList.remove('open');
    });

    root.getElementById('btn-download').addEventListener('click', () => {
      const csv = buildExportData().map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${title.replace(/\s+/g, '_')}_${this._year}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      exportMenu.classList.remove('open');
    });
  }

  getCardSize() {
    return 8;
  }

  getGridOptions() {
    return { columns: 18, rows: 'auto' };
  }

  static getStubConfig() {
    return {
      title: 'Monthly Statistics',
      entities: [
        { entity: 'sensor.example_energy', name: 'Import', unit: 'kWh', decimals: 1 },
      ],
    };
  }
}

customElements.define('statistics-table-card', StatisticsTableCard);

window.customCards = window.customCards || [];
window.customCards.push({
  type: 'statistics-table-card',
  name: 'Statistics Table Card',
  description: 'Monthly changes, month-start and latest readings, daily averages, manual readings, all-years view, comparisons, and TSV/CSV export',
  preview: false,
  documentationURL: 'https://github.com/vimu86/statistics-table-card',
});
