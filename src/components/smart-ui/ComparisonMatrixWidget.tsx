import React, { useState, useMemo, useRef } from 'react';
import { Check, X, Search, Download } from 'lucide-react';
import { DrawnHighlightLoop, DrawnRule, useRealisticDrawChoreography } from './DrawnStrokePrimitives';

export interface ComparisonFeature {
  name: string;
  category?: string;
  values: Record<string, string | boolean | number>;
}

export interface ComparisonOption {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  isRecommended?: boolean;
  price?: string;
}

export interface ComparisonData {
  title?: string;
  description?: string;
  options?: any[];
  features?: any[];
  columns?: any[];
  rows?: any[];
  headers?: any[];
  [key: string]: any;
}

export interface ComparisonMatrixWidgetProps {
  title?: string;
  data: ComparisonData;
  onAction?: (action: string, payload: any) => void;
  onClose?: () => void;
}

export function normalizeComparisonData(rawData: any): {
  title?: string;
  description?: string;
  options: ComparisonOption[];
  features: ComparisonFeature[];
} {
  let data = rawData;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      data = {};
    }
  }
  if (data && typeof data === 'object' && data.data && typeof data.data === 'object') {
    data = { ...data, ...data.data };
  }
  if (!data || typeof data !== 'object') {
    data = {};
  }

  const title = data.title || data.name || data.widgetTitle;
  const description = data.description || data.summary;

  // Case 0: Data passed as a map of entity options (e.g. { "Cats": [...], "Dogs": [...] } or { "Cats": {...}, "Dogs": {...} })
  const metaKeys = new Set(['title', 'description', 'name', 'summary', 'widgettitle', 'type', 'widgettype', 'id']);
  const rootKeys = Object.keys(data).filter((k) => !metaKeys.has(k.toLowerCase()));

  const looksLikeEntityMap =
    rootKeys.length >= 2 &&
    rootKeys.every((k) => typeof data[k] === 'object' && data[k] !== null);

  if (looksLikeEntityMap && !data.columns && !data.headers && !data.options && !data.features) {
    const options: ComparisonOption[] = rootKeys.map((k, idx) => ({
      id: k.toLowerCase().replace(/\s+/g, '_'),
      title: k,
      isRecommended: idx === 0,
    }));

    const isArrayMap = rootKeys.every((k) => Array.isArray(data[k]));
    const features: ComparisonFeature[] = [];

    if (isArrayMap) {
      const maxLen = Math.max(...rootKeys.map((k) => (data[k] as any[]).length));
      for (let i = 0; i < maxLen; i++) {
        const values: Record<string, any> = {};
        for (const opt of options) {
          const originalKey = rootKeys.find((k) => k.toLowerCase().replace(/\s+/g, '_') === opt.id) || opt.title;
          const list = data[originalKey] || [];
          const item = list[i];
          if (typeof item === 'object' && item !== null) {
            values[opt.id] = item.value ?? item.text ?? item.name ?? JSON.stringify(item);
          } else {
            values[opt.id] = item != null ? String(item) : '—';
          }
        }
        features.push({
          name: `Comparison Point ${i + 1}`,
          values,
        });
      }
      return { title, description, options, features };
    } else {
      // Map of objects: { Cats: { Lifespan: "15 yrs", Size: "Small" }, Dogs: { Lifespan: "12 yrs", Size: "Medium" } }
      const allSubkeys = new Set<string>();
      rootKeys.forEach((k) => {
        if (data[k] && typeof data[k] === 'object') {
          Object.keys(data[k]).forEach((sk) => allSubkeys.add(sk));
        }
      });

      allSubkeys.forEach((subkey) => {
        const values: Record<string, any> = {};
        options.forEach((opt) => {
          const originalKey = rootKeys.find((k) => k.toLowerCase().replace(/\s+/g, '_') === opt.id) || opt.title;
          const val = data[originalKey]?.[subkey];
          values[opt.id] = val != null ? val : '—';
        });
        features.push({
          name: subkey,
          values,
        });
      });
      return { title, description, options, features };
    }
  }

  // Case 1: Data was passed as a table (columns + rows or headers + rows)
  if (
    (data.columns && Array.isArray(data.columns) && data.columns.length > 0) ||
    (data.headers && Array.isArray(data.headers) && data.headers.length > 0)
  ) {
    const rawCols = data.columns || data.headers || [];
    const colLabels: string[] = rawCols.map((c: any) =>
      typeof c === 'string' ? c : c.label || c.name || c.key || String(c)
    );
    const colKeys: string[] = rawCols.map((c: any) =>
      typeof c === 'string'
        ? c.toLowerCase().replace(/\s+/g, '_')
        : c.key || c.id || c.name || c.label
    );

    const featureColKey = colKeys[0] || 'feature';
    const featureColLabel = colLabels[0] || 'Feature';

    const options: ComparisonOption[] = [];
    for (let i = 1; i < colKeys.length; i++) {
      options.push({
        id: colKeys[i],
        title: colLabels[i],
      });
    }

    // If there was only 1 column, add a default second column
    if (options.length === 0 && colKeys.length > 0) {
      options.push({
        id: colKeys[0],
        title: colLabels[0],
      });
    }

    const rows = Array.isArray(data.rows) ? data.rows : [];
    const features: ComparisonFeature[] = rows.map((r: any, rIdx: number) => {
      let featureName = '';
      const values: Record<string, any> = {};

      if (Array.isArray(r)) {
        featureName = String(r[0] ?? `Feature ${rIdx + 1}`);
        for (let i = 1; i < r.length && i < colKeys.length; i++) {
          values[colKeys[i]] = r[i];
        }
      } else if (r && typeof r === 'object') {
        featureName = String(
          r[featureColKey] ??
          r[featureColLabel] ??
          r.feature ??
          r.name ??
          r.criteria ??
          r.aspect ??
          r.trait ??
          Object.values(r)[0] ??
          `Feature ${rIdx + 1}`
        );

        for (let i = 1; i < colKeys.length; i++) {
          const k = colKeys[i];
          const lbl = colLabels[i];
          const val =
            r[k] ??
            r[lbl] ??
            r[k.toLowerCase()] ??
            r[lbl.toLowerCase()] ??
            (typeof lbl === 'string' ? r[lbl.toLowerCase().replace(/\s+/g, '_')] : undefined);
          values[k] = val;
        }
      } else {
        featureName = String(r ?? `Feature ${rIdx + 1}`);
        if (options[0]) {
          values[options[0].id] = featureName;
        }
      }

      return {
        name: featureName || `Feature ${rIdx + 1}`,
        category: r?.category,
        values,
      };
    });

    return { title, description, options, features };
  }

  // Case 2: Comparison schema (options + features/rows)
  const rawOptions = Array.isArray(data.options) ? data.options : [];
  let rawFeatures = Array.isArray(data.features)
    ? data.features
    : Array.isArray(data.rows)
      ? data.rows
      : Array.isArray(data.items)
        ? data.items
        : [];

  // Normalize options
  let options: ComparisonOption[] = rawOptions.map((opt: any, idx: number) => {
    if (typeof opt === 'string') {
      const id = opt.toLowerCase().replace(/\s+/g, '_');
      return { id, title: opt };
    }
    const id = opt.id || opt.key || opt.name || opt.title || `opt_${idx}`;
    const optTitle = opt.title || opt.name || opt.label || opt.id || `Option ${idx + 1}`;
    return {
      ...opt,
      id: String(id),
      title: String(optTitle),
    };
  });

  // If options is empty but features has objects, auto-detect options from keys
  if (options.length === 0 && rawFeatures.length > 0) {
    const keysFound = new Set<string>();
    const ignoreKeys = new Set([
      'name',
      'feature',
      'aspect',
      'trait',
      'category',
      'title',
      'criteria',
      'id',
      'values',
      'type',
      'label',
    ]);

    for (const f of rawFeatures) {
      if (f && typeof f === 'object') {
        if (f.values && typeof f.values === 'object') {
          Object.keys(f.values).forEach((k) => keysFound.add(k));
        } else {
          Object.keys(f).forEach((k) => {
            if (!ignoreKeys.has(k.toLowerCase())) {
              keysFound.add(k);
            }
          });
        }
      }
    }

    options = Array.from(keysFound).map((k) => ({
      id: k,
      title: k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' '),
    }));
  }

  // Fallback if options is still empty: provide 2 default columns
  if (options.length === 0) {
    options = [
      { id: 'details', title: 'Details' },
    ];
  }

  // Normalize features
  const features: ComparisonFeature[] = rawFeatures.map((feat: any, idx: number) => {
    if (!feat || typeof feat !== 'object') {
      const textVal = String(feat ?? `Aspect ${idx + 1}`);
      const fallbackValues: Record<string, any> = {};
      options.forEach((opt) => {
        fallbackValues[opt.id] = textVal;
      });
      return {
        name: textVal,
        values: fallbackValues,
      };
    }

    let featureName = String(
      feat.name ||
      feat.feature ||
      feat.aspect ||
      feat.trait ||
      feat.title ||
      feat.criteria ||
      feat.label ||
      ''
    );

    const values: Record<string, any> = {};

    for (const opt of options) {
      let val: any = undefined;

      if (feat.values && typeof feat.values === 'object') {
        val =
          feat.values[opt.id] ??
          feat.values[opt.title] ??
          feat.values[opt.id.toLowerCase()] ??
          feat.values[opt.title.toLowerCase()] ??
          feat.values[opt.title.toLowerCase().replace(/\s+/g, '_')];
      }

      if (val === undefined) {
        val =
          feat[opt.id] ??
          feat[opt.title] ??
          feat[opt.id.toLowerCase()] ??
          feat[opt.title.toLowerCase()] ??
          feat[opt.title.toLowerCase().replace(/\s+/g, '_')];
      }

      if (val !== undefined) {
        values[opt.id] = val;
      }
    }

    // If featureName was empty, try the first non-option key or value
    if (!featureName || featureName === 'undefined') {
      const remainingVals = Object.values(values).filter((v) => v != null && v !== '');
      featureName = remainingVals.length > 0 ? String(remainingVals[0]) : `Aspect ${idx + 1}`;
    }

    return {
      name: featureName,
      category: feat.category,
      values,
    };
  });

  return { title, description, options, features };
}

export function ComparisonMatrixWidget({
  title = 'Comparison Matrix',
  data,
  onAction,
  onClose,
}: ComparisonMatrixWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { title: resolvedTitle, description: resolvedDescription, options, features } = useMemo(
    () => normalizeComparisonData(data),
    [data]
  );

  useRealisticDrawChoreography(containerRef, `${resolvedTitle || title}:${options.length}:${features.length}`);

  const [search, setSearch] = useState('');

  const filteredFeatures = useMemo(() => {
    if (!search.trim()) return features;
    const q = search.toLowerCase();
    return features.filter((feat) => {
      if (feat.name.toLowerCase().includes(q)) return true;
      if (feat.category && feat.category.toLowerCase().includes(q)) return true;
      return Object.values(feat.values || {}).some((v) =>
        String(v).toLowerCase().includes(q)
      );
    });
  }, [features, search]);

  const handleExportCsv = () => {
    const headers = ['Features & Specs', ...options.map((o) => o.title)];
    const rows = filteredFeatures.map((f) => [
      `"${f.name.replace(/"/g, '""')}"`,
      ...options.map((o) => {
        const val = f.values ? f.values[o.id] : '';
        return `"${String(val ?? '').replace(/"/g, '""')}"`;
      }),
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${(resolvedTitle || title).toLowerCase().replace(/\s+/g, '_')}_comparison.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div ref={containerRef} className="w-full py-1 text-[#eef9fb]">
      {/* Minimal Open Title */}
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h3
            data-draw-order={1}
            data-draw-ms={220}
            className="font-handwriting text-[22px] leading-none font-semibold text-[#78ffe2]"
          >
            {resolvedTitle || title}
          </h3>
          {resolvedDescription && (
            <span
              data-draw-order={1}
              data-draw-fade
              data-draw-ms={200}
              className="font-handwriting text-[15px] text-[#8ab0c2] truncate"
            >
              — {resolvedDescription}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 opacity-0 group-hover/card:opacity-100 transition-opacity duration-150">
          {features.length > 5 && (
            <div className="relative w-32 sm:w-40">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-[#5f8691]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter..."
                className="w-full border-b border-[#78ffe2]/25 bg-transparent pl-6 pr-2 py-0.5 text-[11px] text-[#eef9fb] placeholder-[#5f8691] outline-none focus:border-[#78ffe2]/70 transition-colors"
              />
            </div>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            title="Export CSV"
            className="flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-mono text-[#7ea1ad] hover:text-[#78ffe2] transition-colors cursor-pointer"
          >
            <Download className="h-3 w-3" />
            <span className="hidden sm:inline">csv</span>
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close"
              className="p-0.5 text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <DrawnRule order={2} durationMs={260} opacity={0.45} wobble={1.3} />

      {/* Minimal Unboxed Comparison Table with Choreographed Pen Drawing */}
      <div className="mt-1 overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr data-draw-order={3} data-draw-ms={240}>
              <th className="py-2.5 px-2 font-handwriting text-[17px] font-medium text-[#7ea1ad] sm:min-w-[120px]">
                Criteria
              </th>
              {options.map((opt) => {
                const isActionable = Boolean(opt.price || data?.selectable);
                return (
                  <th
                    key={opt.id}
                    className="py-2.5 px-2.5 sm:px-3 text-center align-top sm:min-w-[110px]"
                  >
                    <div className="flex flex-col items-center gap-1">
                      <div className="relative inline-flex items-center px-3 py-0.5">
                        {opt.isRecommended && <DrawnHighlightLoop order={4} durationMs={280} />}
                        <span className={`font-handwriting text-[20px] font-semibold ${opt.isRecommended ? 'text-[#78ffe2]' : 'text-[#eef9fb]'}`}>
                          {opt.title}
                        </span>
                      </div>
                      {opt.subtitle && (
                        <div className="text-[11px] font-normal text-[#7ea1ad]">{opt.subtitle}</div>
                      )}
                      {opt.price && (
                        <div className="font-mono text-xs font-bold text-[#78ffe2]">{opt.price}</div>
                      )}
                      {onAction && isActionable && (
                        <button
                          type="button"
                          onClick={() => onAction('select_comparison_option', { option: opt })}
                          className="mt-1 px-2.5 py-0.5 rounded-full border border-[#78ffe2]/35 text-[10px] font-mono text-[#78ffe2] hover:bg-[#78ffe2]/15 cursor-pointer"
                        >
                          Select
                        </button>
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
            <tr>
              <td colSpan={options.length + 1} className="p-0">
                <DrawnRule order={5} durationMs={240} color="#78ffe2" opacity={0.25} wobble={0.9} />
              </td>
            </tr>
          </thead>
          <tbody>
            {filteredFeatures.length === 0 ? (
              <tr>
                <td
                  colSpan={options.length + 1}
                  className="py-5 text-center font-handwriting text-[17px] text-[#7ea1ad]"
                >
                  No matching criteria found.
                </td>
              </tr>
            ) : (
              filteredFeatures.map((feat, fIdx) => {
                const baseOrder = 6 + fIdx * 2;
                return (
                  <React.Fragment key={fIdx}>
                    <tr
                      data-draw-order={baseOrder}
                      data-draw-ms={200}
                      className="hover:bg-[#78ffe2]/[0.04] transition-colors"
                    >
                      <td className="py-2.5 px-2 font-medium text-[#eef9fb]">
                        <div className="leading-snug text-[13px]">{feat.name}</div>
                        {feat.category && (
                          <span className="font-handwriting text-[14px] text-[#78ffe2]/75">
                            {feat.category}
                          </span>
                        )}
                      </td>
                      {options.map((opt) => {
                        const val = feat.values ? feat.values[opt.id] : undefined;
                        return (
                          <td key={opt.id} className="py-2.5 px-3 text-center leading-relaxed">
                            {typeof val === 'boolean' ? (
                              val ? (
                                <Check className="mx-auto h-4 w-4 text-emerald-400" />
                              ) : (
                                <X className="mx-auto h-4 w-4 text-rose-500/70" />
                              )
                            ) : val != null && String(val).trim() !== '' ? (
                              <span className="text-[13px] text-[#dff4f8] whitespace-pre-wrap">
                                {String(val)}
                              </span>
                            ) : (
                              <span className="text-[#4b6a75]">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                    <tr>
                      <td colSpan={options.length + 1} className="p-0">
                        <DrawnRule
                          order={baseOrder + 1}
                          durationMs={170}
                          color="#94b3c6"
                          opacity={0.14}
                          wobble={0.6}
                        />
                      </td>
                    </tr>
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
