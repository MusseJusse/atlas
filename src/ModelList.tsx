import { useState } from 'preact/hooks';
import type { ReactNode } from 'react';
import { familyModel } from './catalog-store';
import type { Model } from './data/schema';
import { Logo } from './Logo';
import { defaultSelected, markerShape, modelColor, shortName } from './model-presentation';
import { Selection } from './Selection';

/** Keep unchecked rows in place so a comparison can be reversed in one click. */
export function ModelList({ selected, onChange, onHighlight, children }: {
  selected: string[];
  onChange: (ids: string[]) => void;
  onHighlight: (family: string | null) => void;
  children: ReactNode;
}) {
  const [retained, setRetained] = useState<string[]>([]);
  const checked = new Set(selected);
  const groups = new Map<string, Model[]>();
  const families = new Set([...defaultSelected, ...retained, ...selected]);
  for (const id of families) {
    const model = familyModel(id);
    if (!model) continue;
    const group = groups.get(model.lab) ?? [];
    group.push(model);
    groups.set(model.lab, group);
  }

  function toggle(id: string) {
    if (!checked.has(id)) return onChange([...selected, id]);
    if (!defaultSelected.includes(id)) setRetained([...families]);
    onChange(selected.filter((family) => family !== id));
  }

  return (
    <aside className="model-list" aria-label="Compare models">
      {children}
      <div className="model-groups">
        {[...groups].map(([lab, models]) => (
          <section key={lab}>
            <h2><Logo model={models[0]!} size={16} />{models[0]!.labName}</h2>
            {models.map((model) => (
              <button
                key={model.family}
                aria-pressed={checked.has(model.family)}
                title={model.name}
                onClick={() => toggle(model.family)}
                onPointerEnter={(event) => { if (event.pointerType === 'mouse') onHighlight(model.family); }}
                onPointerLeave={() => onHighlight(null)}
                onFocus={() => onHighlight(model.family)}
                onBlur={() => onHighlight(null)}
              >
                <span className="model-key" data-shape={markerShape(model)} style={{ background: modelColor(model) }} />
                <span className="model-name">{shortName(model)}</span>
                <Selection checked={checked.has(model.family)} />
              </button>
            ))}
          </section>
        ))}
      </div>
    </aside>
  );
}
