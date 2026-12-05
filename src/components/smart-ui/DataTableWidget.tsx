import React, { useState, useMemo, useRef } from 'react';
import { Search, Download, ChevronLeft, ChevronRight, ArrowUp, ArrowDown, X } from 'lucide-react';
import { DrawnRule, useRealisticDrawChoreography } from './DrawnStrokePrimitives';

export interface TableColumn {
  key: string;
  label: string;
  align?: 'left' | 'center' | 'right';
  format?: 'text' | 'number' | 'currency' | 'percent' | 'badge';
  sortable?: boolean;
}

export interface DataTableData {
  title?: string;
  description?: string;
  columns?: TableColumn[];
  rows?: Record<string, any>[];
  headers?: any[];
  data?: any[];
  items?: any[];
  pageSize?: number;
  highlightKey?: string;
  [key: string]: any;
}

export interface DataTableWidgetProps {
  title?: string;
  data: DataTableData;
  onAction?: (action: string, payload: any) => void;
  onClose?: () => void;
}

export function normalizeTableData(rawData: any): {
  title?: string;
  description?: string;
  columns: TableColumn[];
  rows: Record<string, any>[];
  pageSize?: number;
  highlightKey?: string;
} {
  let data = rawData;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      data = {};
    }
  }
  if (data && typeof data === 'object' && data.data && typeof data.data === 'object' && !Array.isArray(data.data)) {
    data = { ...data, ...data.data };
  }
  if (!data || typeof data !== 'object') {
    data = {};
  }

  const title = data.title || data.name || data.widgetTitle;
  const description = data.description || data.summary;
  const pageSize = data.pageSize || 6;
  const highlightKey = data.highlightKey;

  // Case A: Comparison format sent to Table ({ options, features })
  if (Array.isArray(data.options) && (Array.isArray(data.features) || Array.isArray(data.rows))) {
    const rawOptions = data.options;
    const rawFeatures = data.features || data.rows || [];

    const columns: TableColumn[] = [
      { key: 'feature', label: 'Feature', sortable: true },
      ...rawOptions.map((opt: any, idx: number) => {
        const id =
          typeof opt === 'string'
            ? opt.toLowerCase().replace(/\s+/g, '_')
            : opt.id || opt.key || `opt_${idx}`;
        const label = typeof opt === 'string' ? opt : opt.title || opt.name || opt.label || id;
        return { key: id, label, sortable: true };
      }),
    ];

    const rows: Record<string, any>[] = rawFeatures.map((feat: any, idx: number) => {
      const row: Record<string, any> = {
        feature: feat.name || feat.feature || feat.aspect || `Feature ${idx + 1}`,
      };
      for (const col of columns.slice(1)) {
        const val =
          feat.values?.[col.key] ??
          feat.values?.[col.label] ??
          feat[col.key] ??
          feat[col.label] ??
          feat[col.key.toLowerCase()] ??
          feat[col.label.toLowerCase()];
        row[col.key] = val !== undefined ? val : '—';
      }
      return row;
    });

    return { title, description, columns, rows, pageSize, highlightKey };
  }

  // Case B: Entity dictionary (e.g. { "Cats": [...], "Dogs": [...] })
  const metaKeys = new Set(['title', 'description', 'name', 'summary', 'widgettitle', 'type', 'widgettype', 'id']);
  const rootKeys = Object.keys(data).filter((k) => !metaKeys.has(k.toLowerCase()));
  if (
    rootKeys.length >= 2 &&
    rootKeys.every((k) => Array.isArray(data[k])) &&
    !data.columns &&
    !data.headers &&
    !data.rows
  ) {
    const columns: TableColumn[] = [
      { key: 'index', label: '#', sortable: true, align: 'center' },
      ...rootKeys.map((k) => ({ key: k.toLowerCase().replace(/\s+/g, '_'), label: k, sortable: true })),
    ];
    const maxLen = Math.max(...rootKeys.map((k) => (data[k] as any[]).length));
    const rows: Record<string, any>[] = [];
    for (let i = 0; i < maxLen; i++) {
      const row: Record<string, any> = { index: i + 1 };
      rootKeys.forEach((k) => {
        const val = data[k][i];
        row[k.toLowerCase().replace(/\s+/g, '_')] = val != null ? String(val) : '—';
      });
      rows.push(row);
    }
    return { title, description, columns, rows, pageSize, highlightKey };
  }

  // Case C: Standard table format
  let rawCols = Array.isArray(data.columns)
    ? data.columns
    : Array.isArray(data.headers)
      ? data.headers
      : [];

  let rawRows = Array.isArray(data.rows)
    ? data.rows
    : Array.isArray(data.data)
      ? data.data
      : Array.isArray(data.items)
        ? data.items
        : [];

  // If columns is empty but rows exist, infer columns from row keys
  if (rawCols.length === 0 && rawRows.length > 0) {
    const keys = new Set<string>();
    for (const r of rawRows) {
      if (r && typeof r === 'object' && !Array.isArray(r)) {
        Object.keys(r).forEach((k) => keys.add(k));
      }
    }
    rawCols = Array.from(keys);
  }

  // If columns is still empty (e.g. list of primitives), create a single value column
  if (rawCols.length === 0) {
    rawCols = ['Value'];
  }

  // Normalize columns
  const columns: TableColumn[] = rawCols.map((c: any, idx: number) => {
    if (typeof c === 'string') {
      const key = c.toLowerCase().replace(/\s+/g, '_');
      return { key, label: c, sortable: true };
    }
    const key = c.key || c.id || c.name || `col_${idx}`;
    const label = c.label || c.title || c.name || key;
    return {
      key: String(key),
      label: String(label),
      align: c.align || 'left',
      format: c.format || 'text',
      sortable: c.sortable !== false,
    };
  });

  // Normalize rows
  const rows: Record<string, any>[] = rawRows.map((r: any, rIdx: number) => {
    if (Array.isArray(r)) {
      const rowObj: Record<string, any> = {};
      columns.forEach((col, cIdx) => {
        rowObj[col.key] = r[cIdx] ?? '';
      });
      return rowObj;
    }
    if (r && typeof r === 'object') {
      const rowObj: Record<string, any> = { ...r };
      for (const col of columns) {
        if (rowObj[col.key] === undefined) {
          const altVal =
            r[col.label] ??
            r[col.key.toLowerCase()] ??
            r[col.label.toLowerCase()];
          if (altVal !== undefined) {
            rowObj[col.key] = altVal;
          }
        }
      }
      return rowObj;
    }
    // Primitive item fallback
    const firstKey = columns[0]?.key || 'value';
    return { [firstKey]: String(r ?? `Row ${rIdx + 1}`) };
  });

  return { title, description, columns, rows, pageSize, highlightKey };
}

export function DataTableWidget({
  title = 'Data Table',
  data,
  onAction,
  onClose,
}: DataTableWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const {
    title: resolvedTitle,
    description: resolvedDescription,
    columns,
    rows: rawRows,
    pageSize = 6,
    highlightKey,
  } = useMemo(() => normalizeTableData(data), [data]);

  useRealisticDrawChoreography(containerRef, `${resolvedTitle || title}:${columns.length}:${rawRows.length}`);

  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  const filteredRows = useMemo(() => {
    if (!search.trim()) return rawRows;
    const q = search.toLowerCase();
    return rawRows.filter((row) =>
      Object.values(row).some((val) =>
        String(val ?? '').toLowerCase().includes(q)
      )
    );
  }, [rawRows, search]);

  const sortedRows = useMemo(() => {
    if (!sortKey) return filteredRows;
    return [...filteredRows].sort((a, b) => {
      const aVal = a[sortKey];
      const bVal = b[sortKey];
      if (aVal === bVal) return 0;
      if (aVal == null) return 1;
      if (bVal == null) return -1;
      const cmp = aVal < bVal ? -1 : 1;
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [filteredRows, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pagedRows = sortedRows.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  const handleSort = (key: string) => {
    if (sortKey === key) {
      if (sortDir === 'asc') setSortDir('desc');
      else {
        setSortKey(null);
        setSortDir('asc');
      }
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const handleExportCsv = () => {
    const headers = columns.map((c) => c.label).join(',');
    const rows = sortedRows
      .map((r) =>
        columns
          .map((c) => {
            const val = r[c.key];
            const str = val == null ? '' : String(val);
            return `"${str.replace(/"/g, '""')}"`;
          })
          .join(',')
      )
      .join('\n');
    const blob = new Blob([`${headers}\n${rows}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${(resolvedTitle || title).toLowerCase().replace(/\s+/g, '_')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div ref={containerRef} className="w-full py-1 text-[#eef9fb]">
      {/* Minimal Open Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1">
        <div className="flex items-baseline gap-2.5">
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
              className="font-handwriting text-[15px] text-[#8ab0c2]"
            >
              — {resolvedDescription}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 opacity-0 group-hover/card:opacity-100 transition-opacity duration-150">
          {rawRows.length > 4 && (
            <div className="relative w-32 sm:w-40">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-[#5f8691]" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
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

      {/* Hand-drawn header baseline */}
      <DrawnRule order={2} durationMs={260} opacity={0.45} wobble={1.3} />

      {/* Minimal Unboxed Table with Choreographed Pen Drawing */}
      <div className="mt-1 overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr data-draw-order={3} data-draw-ms={240}>
              {columns.map((col) => (
                <th
                  key={col.key}
                  onClick={() => col.sortable && handleSort(col.key)}
                  className={`py-2.5 px-2 font-handwriting text-[18px] font-semibold tracking-wide text-[#9ee8f5] select-none ${
                    col.sortable ? 'cursor-pointer hover:text-[#78ffe2]' : ''
                  } ${
                    col.align === 'right'
                      ? 'text-right'
                      : col.align === 'center'
                        ? 'text-center'
                        : 'text-left'
                  }`}
                >
                  <span className="inline-flex items-center gap-1">
                    <span>{col.label}</span>
                    {col.sortable && sortKey === col.key && (
                      sortDir === 'asc' ? (
                        <ArrowUp className="h-3 w-3 text-[#78ffe2]" />
                      ) : (
                        <ArrowDown className="h-3 w-3 text-[#78ffe2]" />
                      )
                    )}
                  </span>
                </th>
              ))}
            </tr>
            <tr>
              <td colSpan={columns.length} className="p-0">
                <DrawnRule order={4} durationMs={240} color="#78ffe2" opacity={0.25} wobble={0.9} />
              </td>
            </tr>
          </thead>
          <tbody>
            {pagedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="py-5 text-center font-handwriting text-[17px] text-[#7ea1ad]"
                >
                  No matching records found.
                </td>
              </tr>
            ) : (
              pagedRows.map((row, rIdx) => {
                const isHighlighted = highlightKey && row[highlightKey];
                const baseOrder = 5 + rIdx * 2;
                return (
                  <React.Fragment key={rIdx}>
                    <tr
                      data-draw-order={baseOrder}
                      data-draw-ms={200}
                      onClick={() => onAction && onAction('select_row', { row, index: rIdx })}
                      className={`transition-colors hover:bg-[#78ffe2]/[0.04] ${
                        isHighlighted ? 'bg-[#78ffe2]/[0.06]' : ''
                      } ${onAction ? 'cursor-pointer' : ''}`}
                    >
                      {columns.map((col) => {
                        const val = row[col.key];
                        return (
                          <td
                            key={col.key}
                            className={`py-2.5 px-2 text-[13px] leading-relaxed text-[#dff4f8] ${
                              col.align === 'right'
                                ? 'text-right font-mono text-xs'
                                : col.align === 'center'
                                  ? 'text-center'
                                  : 'text-left'
                            }`}
                          >
                            {col.format === 'badge' ? (
                              <span className="inline-block border border-[#78ffe2]/35 rounded-full px-2 py-0.5 font-handwriting text-[15px] text-[#78ffe2]">
                                {String(val ?? '—')}
                              </span>
                            ) : (
                              <span>{String(val ?? '—')}</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                    <tr>
                      <td colSpan={columns.length} className="p-0">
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

      {/* Minimal Pagination only if multiple pages exist */}
      {totalPages > 1 && (
        <div className="mt-2 flex items-center justify-end gap-2 text-xs text-[#7ea1ad]">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="p-1 hover:text-[#78ffe2] disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="font-mono text-[10px] text-[#78ffe2]">
            {currentPage} / {totalPages}
          </span>
          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="p-1 hover:text-[#78ffe2] disabled:opacity-30 cursor-pointer"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
