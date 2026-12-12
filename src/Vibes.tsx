import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { CSSProperties } from 'react';
import { Icon, type IconProps } from './Icons';
import snapshot from 'virtual:benchmarks-vibes';
import { ChoiceMenu } from './ChoiceMenu';
import { formatUtcDate } from './formatDate';
import { Selection } from './Selection';
import { SiteHeader } from './SiteHeader';
import { usePage } from './usePage';
import { useMediaQuery } from './useMediaQuery';
import { VibesChart, type VibesLayoutSnapshot } from './VibesChart';
import { axisDefinitions, reasoningGuidance, resolveVibes, type UseCaseIcon } from './data/vibes';
import { modelColor, shortName } from './model-presentation';
import './extra-colors';
import { segment, segments } from './segments';
import type { Model } from './models';
import './vibes.css';

type VibeCardModule = typeof import('./charts/vibe-card');
let loadedVibeCard: VibeCardModule | null = null;
let vibeCardPromise: Promise<VibeCardModule> | null = null;
function loadVibeCard() {
  if (loadedVibeCard) return Promise.resolve(loadedVibeCard);
  if (!vibeCardPromise) {
    vibeCardPromise = import('./charts/vibe-card').then(
      (mod) => {
        loadedVibeCard = mod;
        return mod;
      },
      (error) => {
        vibeCardPromise = null;
        throw error;
      },
    );
  }
  return vibeCardPromise;
}

type VibeSelection = {
  family: string;
  useCaseId: string | null;
};

function shallowStyleEqual(a: CSSProperties, b: CSSProperties) {
  const keysA = Object.keys(a) as (keyof CSSProperties)[];
  const keysB = Object.keys(b) as (keyof CSSProperties)[];
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i]!;
    if (a[key] !== b[key]) return false;
  }
  return true;
}

const iconMap: Record<UseCaseIcon, (p: IconProps) => ReturnType<typeof Icon>> = {
  coding: (p) => <Icon {...p}><path d="m18 16 4-4-4-4M6 8l-4 4 4 4m8.5-12-5 16" /></Icon>,
  copywriting: (p) => <Icon {...p}><path d="M13 21h8M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /></Icon>,
  'digging-deep': (p) => <Icon {...p}><path d="m13 13.5 2-2.5-2-2.5m8 12.5-4.3-4.3M9 8.5 7 11l2 2.5" /><circle cx="11" cy="11" r="8" /></Icon>,
  cheap: (p) => <Icon {...p}><path d="M13.744 17.736a6 6 0 1 1-7.48-7.48M15 6h1v4m-9.866 4.768.866-.5 2 3.464" /><circle cx="16" cy="8" r="6" /></Icon>,
  'computer-use': (p) => <Icon {...p}><rect width="20" height="14" x="2" y="3" rx="2" /><path d="M8 21h8m-4-4v4" /></Icon>,
};

export function Vibes() {
  const vibes = useMemo(() => resolveVibes(snapshot.models), []);
  const phone = useMediaQuery('(max-width: 600px)');
  const [hovered, setHovered] = useState<VibeSelection | null>(null);
  const [pinned, setPinned] = useState<VibeSelection | null>(null);
  const [showBenchmarks, setShowBenchmarks] = useState(false);
  const [showCost, setShowCost] = useState(false);
  const [cardMod, setCardMod] = useState<VibeCardModule | null>(() => loadedVibeCard);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [plotSize, setPlotSize] = useState({ width: 960, height: 520 });
  const chartRef = useRef<HTMLDivElement>(null);
  const picksRef = useRef<HTMLDivElement>(null);
  const pickMenuRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLElement>(null);
  const belowCardRef = useRef<HTMLElement>(null);
  const layoutRef = useRef<VibesLayoutSnapshot | null>(null);

  usePage('Atlas · Vibes');

  // Single ResizeObserver shared with VibesChart to avoid duplicate layout observations.
  useLayoutEffect(() => {
    const element = chartRef.current;
    if (!element) return;
    const resize = () => {
      const width = Math.round(element.clientWidth);
      const height = Math.round(element.clientHeight);
      if (width > 0 && height > 0) {
        setPlotSize((current) => (current.width === width && current.height === height ? current : { width, height }));
      }
    };
    resize();
    document.fonts?.addEventListener('loadingdone', resize);
    if (typeof ResizeObserver === 'undefined') {
      return () => document.fonts?.removeEventListener('loadingdone', resize);
    }
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => {
      observer.disconnect();
      document.fonts?.removeEventListener('loadingdone', resize);
    };
  }, []);

  // Pin takes precedence over hover, matching Benchmarks and Efficiency.
  const active = pinned ?? hovered;
  const activeEntry = active ? vibes.byFamily.get(active.family) ?? null : null;
  const activeUseCase = active?.useCaseId
    ? vibes.recommendations.find((item) => item.id === active.useCaseId) ?? null
    : null;
  const isPinned = pinned !== null;
  const pinnedPick = pinned?.useCaseId ? vibes.recommendations.find((item) => item.id === pinned.useCaseId) ?? null : null;
  const detailsBelow = phone;

  const compactCard = useMemo<CSSProperties>(() => (plotSize.width < 760 ? { width: 200, padding: 12 } : {}), [plotSize.width]);
  const corners = useMemo(
    () => ({
      'bottom-right': { right: 20, bottom: 62, maxHeight: 'calc(100% - 70px)', ...compactCard },
      'top-left': { left: 48, top: 44, maxHeight: 'calc(100% - 52px)', ...compactCard },
      'top-right': {
        right: 20,
        top: showCost ? 52 : 44,
        maxHeight: `calc(100% - ${showCost ? 60 : 52}px)`,
        ...compactCard,
      },
      'bottom-left': { left: 48, bottom: 62, maxHeight: 'calc(100% - 70px)', ...compactCard },
    }) satisfies Record<string, CSSProperties>,
    [showCost, compactCard],
  );
  const [placement, setPlacement] = useState<CSSProperties>(corners['bottom-right']);

  useEffect(() => {
    if (!activeEntry || cardMod) return;
    let live = true;
    void loadVibeCard().then((mod) => {
      if (live) setCardMod(mod);
    }).catch(() => {});
    return () => {
      live = false;
    };
  }, [activeEntry, cardMod]);

  useEffect(() => {
    // Focus follows a pin from the chart or the picks into its card, which sits after them in tab order.
    // On phones the card is below the fold, so it scrolls into view too.
    const card = detailsBelow ? belowCardRef.current : overlayRef.current;
    if (!isPinned || !card) return;
    if (detailsBelow) card.scrollIntoView({ block: 'nearest' });
    const from = document.activeElement;
    if ([chartRef, picksRef, pickMenuRef].some((ref) => ref.current?.contains(from))) card.focus({ preventScroll: true });
  }, [detailsBelow, isPinned, pinned?.family, pinned?.useCaseId, cardMod]);

  useLayoutEffect(() => {
    const card = overlayRef.current;
    const layout = layoutRef.current;
    if (detailsBelow || !card || !layout || !activeEntry || !cardMod || plotSize.width <= 0 || plotSize.height <= 0) return;

    // Reuse projected coordinates and label obstacle boxes from VibesChart instead of querying SVG DOM rects.
    const points = layout.points.map((point) => ({
      x: point.x,
      y: point.y,
      selected: point.family === activeEntry.family,
    }));
    const next = cardMod.placeCard({
      blocked: layout.blocked,
      corners: Object.values(corners),
      points,
      labels: layout.labels,
      plot: plotSize,
      card: { width: card.offsetWidth, height: card.offsetHeight },
      compact: compactCard,
    });
    setPlacement((current) => (shallowStyleEqual(current, next) ? current : next));
  }, [detailsBelow, activeEntry?.family, activeUseCase?.id, isPinned, showCost, showBenchmarks, plotSize, corners, compactCard, layoutVersion, cardMod]);

  const activeFamilyRef = useRef(activeEntry?.family ?? null);
  activeFamilyRef.current = activeEntry?.family ?? null;
  const handleLayoutSettled = useCallback(() => {
    if (activeFamilyRef.current !== null) setLayoutVersion((version) => version + 1);
  }, []);

  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;
  const detailsBelowRef = useRef(detailsBelow);
  detailsBelowRef.current = detailsBelow;

  const clearSelection = useCallback((restoreFocus = false) => {
    const previous = pinnedRef.current;
    const below = detailsBelowRef.current;
    const detailsElement = below ? belowCardRef.current : overlayRef.current;
    const focusInDetails =
      typeof document !== 'undefined' &&
      detailsElement !== null &&
      detailsElement.contains(document.activeElement);
    // Restore focus before clearing state so synchronous onFocus on the SVG point doesn't re-open a preview.
    if (previous && (restoreFocus || focusInDetails)) {
      if (previous.useCaseId) {
        // Phones pick use cases from a menu instead of the row, so focus returns to its button.
        const pick = picksRef.current?.querySelector<HTMLButtonElement>(`button[data-use-case="${previous.useCaseId}"]`);
        const trigger = pick?.checkVisibility() ? pick : pickMenuRef.current?.querySelector('summary');
        trigger?.focus({ preventScroll: true });
        if (below) trigger?.scrollIntoView({ block: 'nearest' });
      } else {
        const trigger = chartRef.current?.querySelector<SVGGElement>(`g[data-vibe-family="${previous.family}"]`);
        trigger?.focus({ preventScroll: true });
        if (below) trigger?.scrollIntoView({ block: 'center' });
      }
    }
    setPinned(null);
    setHovered(null);
  }, []);

  const handlePreview = useCallback((family: string | null) => {
    setHovered((current) =>
      family
        ? current?.family === family && current.useCaseId === null
          ? current
          : { family, useCaseId: null }
        : current === null
          ? current
          : null,
    );
  }, []);

  const togglePinModel = useCallback((family: string) => {
    setHovered(null);
    setPinned((current) => (current?.family === family ? null : { family, useCaseId: null }));
  }, []);

  const handleClear = useCallback(() => clearSelection(false), [clearSelection]);

  function togglePinUseCase(id: string, family: string) {
    setHovered(null);
    setPinned((current) => (current?.useCaseId === id ? null : { family, useCaseId: id }));
  }

  const DetailsCard = cardMod?.ConfigurationDetails;
  const detailsContent = activeEntry && DetailsCard && (
    <DetailsCard
      model={activeEntry.model}
      metric="cost"
      pinned={isPinned}
      onClose={() => clearSelection(true)}
      summary={
        <>
          {activeEntry.useCases.length > 0 && (
            <p className="mt-2.5 mb-0 text-[12px] leading-5 text-fg-2">
              Best for{' '}
              {activeEntry.useCases.map((useCase, index) => (
                <span key={useCase.id}>
                  {index > 0 && ', '}
                  <span className={activeUseCase?.id === useCase.id ? 'font-[600] text-accent' : 'text-fg'}>{useCase.label}</span>
                </span>
              ))}
            </p>
          )}
          <p className="mt-2.5 mb-0 text-[12px] leading-5 text-fg">
            {activeUseCase ? activeUseCase.note : activeEntry.summary}
          </p>
        </>
      }
    />
  );

  return (
    // Short windows, such as a phone held sideways, keep a 640px layout and scroll, so the chart never crushes its captions.
    <div className="grid h-dvh min-h-[640px] grid-rows-[var(--header-height)_minmax(0,1fr)_auto] phone:block phone:h-auto phone:min-h-0">
      <a
        href="#vibes-workspace"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-40 focus:rounded-md focus:bg-panel focus:p-3"
      >
        Skip to vibes
      </a>
      <SiteHeader current="vibes" />

      <main
        id="vibes-workspace"
        tabIndex={-1}
        className="vibes-workspace mx-7 mt-6 mb-2 min-h-0 min-w-0 rounded-[14px] bg-panel [outline:none] short:mt-3 compact:mx-5 mobile:mx-4 mobile:mt-3 mobile:mb-0 phone:mx-0 phone:mt-0 phone:rounded-none"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && pinned !== null) clearSelection(false);
        }}
      >
        <h1 id="vibes-title" className="sr-only">
          Vibes
        </h1>
        <section
          aria-labelledby="vibes-title"
          className="flex h-full flex-col px-6 pt-4 pb-3 short:pt-3 short:pb-2 phone:h-auto mobile:px-4 mobile:pt-3 mobile:pb-2.5 phone:pt-4 phone:pb-5"
        >
          <div className="vibes-toolbar flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
            {/* The picks fit one row from 730px; narrower windows use the single Best for menu below instead of wrapping. */}
            <div
              ref={picksRef}
              role="group"
              aria-label="Best for"
              className="flex min-w-0 items-center gap-1.5 max-[729px]:hidden"
            >
              {vibes.recommendations.map((item) => {
                const Icon = iconMap[item.icon];
                const selected = pinned?.useCaseId === item.id;
                const highlighted =
                  active?.useCaseId === item.id || (!active?.useCaseId && active?.family === item.family);
                const color = modelColor(item.entry.model);
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-use-case={item.id}
                    aria-pressed={selected}
                    onClick={() => togglePinUseCase(item.id, item.family)}
                    onPointerEnter={(event) => {
                      // On phones, details mount below the plot; skip hover previews on touch or phone widths.
                      if (event.pointerType === 'touch' || phone || pinned !== null) return;
                      setHovered((current) =>
                        current?.family === item.family && current.useCaseId === item.id
                          ? current
                          : { family: item.family, useCaseId: item.id },
                      );
                    }}
                    onPointerLeave={() => { if (pinned === null) setHovered(null); }}
                    className={`group flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-2.5 py-1 text-left mobile:px-2 phone:min-h-11 ${
                      selected
                        ? 'bg-accent-soft text-accent shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent)_28%,transparent)]'
                        : highlighted
                          ? 'bg-hover text-fg shadow-[inset_0_0_0_1px_var(--line-2)]'
                          : 'bg-surface text-fg-2 hover:bg-hover hover:text-fg'
                    }`}
                  >
                    <Icon
                      size={13}
                      className="shrink-0 text-fg-3 group-hover:text-accent group-aria-pressed:text-accent"
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block text-[10.5px] leading-tight text-fg-2 group-aria-pressed:text-accent">
                        {item.label}
                      </span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-[12px] leading-tight font-[560] text-fg">
                        <span
                          aria-hidden="true"
                          className="size-[7px] shrink-0 rounded-full"
                          style={{ background: color }}
                        />
                        <span className="whitespace-nowrap">{shortName(item.entry.model)}</span>
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Five cards would push the plot down by about 170px on phones, so they collapse into one menu. */}
            <div ref={pickMenuRef} className="hidden w-full max-[729px]:block">
              <ChoiceMenu
                name="Best for"
                label={pinnedPick ? `${pinnedPick.label}, ${shortName(pinnedPick.entry.model)}` : 'Pick a use case'}
                options={vibes.recommendations.map((item) => {
                  const Icon = iconMap[item.icon];
                  return {
                    id: item.id,
                    label: item.label,
                    icon: <Icon size={14} aria-hidden="true" className="shrink-0 text-fg-3 group-aria-pressed:text-accent" />,
                    detail: <ModelName model={item.entry.model} />,
                  };
                })}
                current={pinnedPick?.id ?? null}
                choose={(id) => {
                  const item = vibes.recommendations.find((pick) => pick.id === id);
                  if (!item) return;
                  togglePinUseCase(id, item.family);
                }}
                side="below"
                align="start"
                full
              >
                <span className="shrink-0 whitespace-nowrap text-[11px] font-[450] text-fg-2">Best for</span>
                {pinnedPick ? (
                  <>
                    <span className="min-w-0 truncate text-accent">{pinnedPick.label}</span>
                    <span className="ml-auto shrink-0"><ModelName model={pinnedPick.entry.model} /></span>
                  </>
                ) : (
                  <span className="text-fg-2">Pick a use case</span>
                )}
              </ChoiceMenu>
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-4 phone:ml-0 phone:w-full phone:justify-between phone:gap-3">
              <button
                type="button"
                className="inline-flex min-h-9 items-center gap-2 rounded-md px-1 text-[13px] text-fg hover:text-accent aria-pressed:text-accent phone:min-h-10"
                aria-pressed={showCost}
                title="Tilt into a 3D view with a log-scaled high-effort API cost per task axis."
                onClick={() => setShowCost((current) => !current)}
              >
                <Selection checked={showCost} />
                Cost axis
              </button>
              <div className={segments} role="group" aria-label="Chart labels">
                <button
                  type="button"
                  className={segment}
                  aria-pressed={!showBenchmarks}
                  onClick={() => setShowBenchmarks(false)}
                >
                  Clean
                </button>
                <button
                  type="button"
                  className={segment}
                  aria-pressed={showBenchmarks}
                  onClick={() => setShowBenchmarks(true)}
                >
                  + Benchmarks
                </button>
              </div>
            </div>
          </div>

          <div ref={chartRef} className="vibes-plot relative mt-2 short:mt-1 mobile:mt-1 flex min-h-0 flex-1 flex-col">
            <VibesChart
              models={vibes.models}
              size={plotSize}
              activeFamily={active?.family ?? null}
              pinnedFamily={pinned?.family ?? null}
              showBenchmarks={showBenchmarks}
              showCost={showCost}
              layoutRef={layoutRef}
              onLayoutSettled={handleLayoutSettled}
              onPreview={handlePreview}
              onTogglePin={togglePinModel}
              onClear={handleClear}
            />
            {!detailsBelow && activeEntry && DetailsCard && (
              <aside
                ref={overlayRef}
                className={`configuration-details scroll-fade${isPinned ? '' : ' pointer-events-none'}`}
                style={placement}
                aria-label="Selected model details"
                tabIndex={isPinned ? 0 : undefined}
              >
                {detailsContent}
              </aside>
            )}
          </div>

          <div className="flex shrink-0 flex-col pt-0.5 phone:gap-1.5 phone:pt-3">
            <p className="m-0 text-[12px] leading-[18px] text-fg-2">
              <strong className="font-[600] text-fg">Capability:</strong> {axisDefinitions.capability}
            </p>
            <p className="m-0 text-[12px] leading-[18px] text-fg-2">
              <strong className="font-[600] text-fg">Coherency:</strong> {axisDefinitions.coherency}
            </p>
            {showCost && (
              <p className="m-0 text-[12px] leading-[18px] text-fg-2">
                <strong className="font-[600] text-fg">Cost:</strong> high-effort API cost per task, log scale
              </p>
            )}
            <p className="m-0 text-[12px] leading-[18px] text-fg-2">
              <strong className="font-[600] text-fg">{reasoningGuidance.title}:</strong> default to{' '}
              <strong className="font-[550] text-fg">high</strong>. Never use{' '}
              <strong className="font-[550] text-fg">max</strong>: {reasoningGuidance.quote.toLowerCase()}
            </p>
          </div>

          {/* Narrow phone plots have no free corner, so a pinned card sits below the plot and axis definitions instead of covering points. */}
          {detailsBelow && isPinned && activeEntry && DetailsCard && (
            <aside
              ref={belowCardRef}
              className="configuration-details scroll-mt-[calc(var(--header-height)+12px)]"
              data-placement="below"
              aria-label="Selected model details"
              tabIndex={0}
            >
              {detailsContent}
            </aside>
          )}
        </section>
      </main>

      <footer className="phone:border-t phone:border-line flex flex-wrap items-center justify-between gap-x-5 gap-y-1 px-7 py-3 short:py-2 text-[12px] leading-5 text-fg-3 compact:px-5 mobile:px-4 mobile:py-2 phone:pt-5 phone:pb-[calc(20px+env(safe-area-inset-bottom))]">
        <span>
          Benchmarks &amp; cost from{' '}
          <a
            className="underline-offset-4 hover:text-accent hover:underline"
            href="https://artificialanalysis.ai/"
            target="_blank"
            rel="noreferrer"
          >
            Artificial Analysis
          </a>
        </span>
        <span title={`Snapshot captured ${snapshot.fetchedAt}`}>
          Snapshot captured{' '}
          <time dateTime={snapshot.fetchedAt}>{formatUtcDate(snapshot.fetchedAt, 'short')}</time>
        </span>
      </footer>
    </div>
  );
}

/** A model's colour dot and short name, as the picks show it. */
function ModelName({ model }: { model: Model }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] font-[560] whitespace-nowrap text-fg">
      <span aria-hidden="true" className="size-[7px] shrink-0 rounded-full" style={{ background: modelColor(model) }} />
      {shortName(model)}
    </span>
  );
}
