import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Image as ImageIcon, Maximize2, X } from 'lucide-react';

export interface GalleryImageItem {
  title: string;
  imageUrl: string;
  thumbnailUrl?: string;
  sourceUrl?: string;
  width?: number;
  height?: number;
}

export function ImageGalleryWidget({
  title,
  data,
  onClose,
}: {
  title: string;
  data: { query?: string; images?: GalleryImageItem[] };
  onAction?: (action: string, payload: any) => void;
  onClose?: () => void;
}) {
  const images = Array.isArray(data?.images) ? data.images : [];
  const [selected, setSelected] = useState<GalleryImageItem | null>(null);
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});

  const visibleImages = images.filter((img) => img.imageUrl && !failedUrls[img.imageUrl]);

  return (
    <div className="w-full py-1 text-[#eef9fb]">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#38d4e0]/20">
        <div className="flex items-center gap-2 min-w-0">
          <ImageIcon className="h-4 w-4 shrink-0 text-[#46e8f6]" />
          <h4 className="truncate font-display text-sm font-semibold text-[#eef9fb]">
            {title || (data?.query ? `Images: ${data.query}` : 'Visual Results')}
          </h4>
          <span className="shrink-0 rounded-full border border-[#38d4e0]/30 bg-[#38d4e0]/10 px-2 py-0.5 font-mono text-[10px] text-[#7ceeff]">
            {visibleImages.length}
          </span>
        </div>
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

      {visibleImages.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-400">No loadable images returned.</div>
      ) : (
        <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[420px] overflow-y-auto pr-1">
          {visibleImages.map((img, i) => (
            <div
              key={`${img.imageUrl}-${i}`}
              onClick={() => setSelected(img)}
              className="group relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#040914] cursor-pointer hover:border-[#38d9f5]/50 transition-all"
            >
              <img
                src={img.thumbnailUrl || img.imageUrl}
                alt={img.title || 'Result'}
                loading="lazy"
                onError={() => setFailedUrls((prev) => ({ ...prev, [img.imageUrl]: true }))}
                className="h-28 w-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent p-2">
                <div className="truncate text-[10.5px] font-medium text-slate-100">
                  {img.title || 'Image'}
                </div>
              </div>
              <div className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition-opacity rounded-md bg-black/70 p-1 text-[#7ceeff]">
                <Maximize2 className="h-3 w-3" />
              </div>
            </div>
          ))}
        </div>
      )}

      {selected &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            onClick={() => setSelected(null)}
            className="fixed inset-0 z-[130] flex items-center justify-center bg-black/85 backdrop-blur-md p-6"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-[#38d4e0]/35 bg-[#050b16] p-3 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-3 pb-2 border-b border-white/[0.08]">
                <span className="truncate text-xs font-medium text-slate-200">{selected.title}</span>
                <div className="flex items-center gap-2 shrink-0">
                  {selected.sourceUrl && (
                    <a
                      href={selected.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-[#38d4e0]/35 bg-[#38d4e0]/12 px-2.5 py-1 text-[11px] text-[#7ceeff] hover:bg-[#38d4e0]/25"
                    >
                      <ExternalLink className="h-3 w-3" />
                      <span>Source</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    className="rounded-lg border border-white/[0.1] p-1 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <img
                src={selected.imageUrl}
                alt={selected.title}
                className="mt-2 max-h-[75vh] w-auto rounded-xl object-contain mx-auto"
              />
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
