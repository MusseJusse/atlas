import { ChartSettingsMenu, ChartSettingsSheet, FrontierToggle, ScaleToggle } from './ChartSettings';
import { ChoiceMenu } from './ChoiceMenu';
import { metrics } from './formatModel';
import { Search } from './Icons';
import type { Settings, UpdateSettings } from './settings';
import { views, type View, type ViewId } from './views';

const axisOptions = (mode: View['mode']) =>
  views.filter((view) => view.mode === mode).map((view): [ViewId, string] => [view.id, metrics[view.metric].label]);
const verticalOptions = axisOptions('bars');
const ranked = 'Models, ranked';
const horizontalOptions: [ViewId | 'models', string][] = [...axisOptions('scatter'), ['models', ranked]];

/** The chart's axis menus, which double as its title, and the controls that open the model picker and settings. */
export function Toolbar({ filtersOpen, showFilters, ...props }: {
  settings: Settings;
  update: UpdateSettings;
  view: View;
  phone: boolean;
  filtersOpen: boolean;
  showFilters: (focus: 'done' | 'search') => void;
}) {
  const { settings, update, view } = props;
  const scatter = view.mode === 'scatter';
  const label = metrics[view.metric].label;
  const scale = settings.linear.includes(view.id) ? 'linear' : 'log';
  const count = settings.selected.length;
  const opensFilters = { 'aria-haspopup': 'dialog', 'aria-controls': 'model-filters', 'aria-expanded': filtersOpen } as const;
  return (
    <div className="tb-row">
      <div className="tb-axes">
        <ChoiceMenu name="Vertical axis" label={scatter ? metrics.intelligence.label : label} options={verticalOptions} align="start"
          current={scatter ? 'intelligence' : view.id} choose={(id) => { if (!scatter || id !== 'intelligence') update({ view: id }); }} />
        {scatter && <span className="axis-vs" aria-hidden="true">vs</span>}
        <ChoiceMenu name="Horizontal axis" label={scatter ? `${label}, ${scale}` : ranked} short={scatter ? label : undefined}
          options={horizontalOptions} align="end" current={scatter ? view.id : 'models'}
          choose={(id) => { if (id !== 'models') update({ view: id }); else if (scatter) update({ view: 'intelligence' }); }} />
      </div>
      {scatter && (
        <div className="tb-scatter">
          <FrontierToggle settings={settings} update={update} className="frontier-btn" />
          <ScaleToggle settings={settings} update={update} view={view} />
        </div>
      )}
      <div className={scatter ? 'tb-actions' : 'tb-actions tb-actions-end'}>
        <button className="models-btn" {...opensFilters} aria-keyshortcuts="/" onClick={() => showFilters('done')}>
          <Search size={14} aria-hidden="true" />
          <span><span className="models-btn-n">{count}</span> {count === 1 ? 'model' : 'models'}</span>
          <kbd aria-hidden="true" className="kbd-hint">/</kbd>
        </button>
        <ChartSettingsMenu {...props} />
      </div>
      <div className="tb-phone-row">
        <button className="phone-search" {...opensFilters} onClick={() => showFilters('search')}>
          <Search size={16} aria-hidden="true" />
          <span className="phone-search-t">Search models</span>
          <span className="phone-search-n">{count} selected</span>
        </button>
        <ChartSettingsSheet {...props} />
      </div>
    </div>
  );
}
