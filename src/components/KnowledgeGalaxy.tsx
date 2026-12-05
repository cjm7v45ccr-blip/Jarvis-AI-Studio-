import { useEffect, useMemo, useRef, useState } from 'react';
import ForceGraph3D, { type ForceGraph3DInstance } from '3d-force-graph';
import * as THREE from 'three';
import { Search, Sparkles, Target, X } from 'lucide-react';
import type { VaultFolder, VaultItem } from '../types/jarvis';
import { searchVaultItems } from '../vault/vaultDb';

interface GalaxyNode {
  id: string;
  item?: VaultItem;
  name: string;
  folder: VaultFolder;
  kind: 'note' | 'upload' | 'category';
  val: number;
  x?: number;
  y?: number;
  z?: number;
}

interface GalaxyLink {
  source: string;
  target: string;
  kind: 'wikilink' | 'folder';
}

const FOLDER_COLORS: Record<string, string> = {
  projects: '#38BDF8',
  study: '#A78BFA',
  routines: '#34D399',
  captures: '#FBBF24',
  uploads: '#FB7185',
};

const CUSTOM_PALETTE = ['#2EE6FF', '#F472B6', '#FB923C', '#2DD4BF', '#818CF8', '#A3E635'];

function getCategoryColor(folder: string): string {
  if (FOLDER_COLORS[folder]) return FOLDER_COLORS[folder];
  let hash = 0;
  for (let i = 0; i < folder.length; i++) {
    hash = (hash * 31 + folder.charCodeAt(i)) >>> 0;
  }
  return CUSTOM_PALETTE[hash % CUSTOM_PALETTE.length];
}

interface KnowledgeGalaxyProps {
  items: VaultItem[];
  focusedSourceIds: string[];
  focusNonce: number;
  selectedItemId: string | null;
  onSelectNode: (item: VaultItem) => void;
}

function createLabelSprite(text: string, color: string, highlighted: boolean): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const label = text.length > 34 ? text.slice(0, 32) + '…' : text;
    ctx.font = `${highlighted ? '600' : '500'} 26px "Plus Jakarta Sans", system-ui, sans-serif`;
    const metrics = ctx.measureText(label);
    const padX = 18;
    const boxW = Math.min(490, metrics.width + padX * 2);
    const boxH = 48;
    const bx = (canvas.width - boxW) / 2;
    const by = 24;

    ctx.fillStyle = highlighted ? 'rgba(14, 24, 42, 0.92)' : 'rgba(11, 13, 18, 0.72)';
    ctx.strokeStyle = highlighted ? color : 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = highlighted ? 2.5 : 1.2;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = highlighted ? '#F8FAFC' : '#CBD5E1';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, canvas.width / 2, by + boxH / 2 + 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(28, 5.2, 1);
  return sprite;
}

export function KnowledgeGalaxy({
  items,
  focusedSourceIds,
  focusNonce,
  selectedItemId,
  onSelectNode,
}: KnowledgeGalaxyProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const graphRef = useRef<ForceGraph3DInstance | null>(null);
  const onSelectRef = useRef(onSelectNode);
  onSelectRef.current = onSelectNode;

  const [webglError, setWebglError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    return searchVaultItems(items, searchQuery);
  }, [items, searchQuery]);

  const searchMatchedIds = useMemo(() => {
    return new Set<string>(searchResults.map((r) => r.item.id));
  }, [searchResults]);

  const highlightSet = useMemo(() => {
    const s = new Set<string>(focusedSourceIds);
    if (selectedItemId) s.add(selectedItemId);
    searchMatchedIds.forEach((id) => s.add(id));
    return s;
  }, [focusedSourceIds, selectedItemId, searchMatchedIds]);

  const highlightSetRef = useRef(highlightSet);
  highlightSetRef.current = highlightSet;

  const focusNodeById = (nodeId: string) => {
    const fg = graphRef.current;
    if (!fg) return;
    const currentData = fg.graphData() as unknown as { nodes: GalaxyNode[] };
    const target = currentData.nodes.find((n) => n.id === nodeId);
    if (
      target &&
      typeof target.x === 'number' &&
      typeof target.y === 'number' &&
      typeof target.z === 'number'
    ) {
      const dist = 60;
      const hyp = Math.hypot(target.x || 1, target.y || 1, target.z || 1);
      const ratio = 1 + dist / hyp;
      fg.cameraPosition(
        { x: target.x * ratio, y: target.y * ratio + 10, z: target.z * ratio },
        { x: target.x, y: target.y, z: target.z },
        900
      );
    }
  };

  // Build graph data from IndexedDB items, category hubs, and real [[wikilinks]]
  const graphData = useMemo(() => {
    const CATEGORY_LABELS: Record<string, string> = {
      projects: 'Projects',
      study: 'Study',
      routines: 'Routines',
      captures: 'Captures',
      uploads: 'Uploads',
    };

    const formatCategoryLabel = (folder: string) =>
      CATEGORY_LABELS[folder] ||
      folder
        .split(/[-_]+/)
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');

    const activeFolders = new Set<VaultFolder>();
    for (const item of items) {
      activeFolders.add(item.folder);
    }

    const categoryNodes: GalaxyNode[] = Array.from(activeFolders).map((folder) => ({
      id: `cat:${folder}`,
      name: formatCategoryLabel(folder),
      folder,
      kind: 'category',
      val: 14,
    }));

    const itemNodes: GalaxyNode[] = items.map((item) => ({
      id: item.id,
      item,
      name: item.title,
      folder: item.folder,
      kind: item.kind,
      val: item.kind === 'upload' ? 8 : 5 + Math.min(4, item.links.length),
    }));

    const nodes: GalaxyNode[] = [...categoryNodes, ...itemNodes];

    const byStem = new Map<string, string>();
    for (const item of items) {
      const stem = item.path
        .replace(/^.*\//, '')
        .replace(/\.[^.]+$/, '')
        .toLowerCase();
      byStem.set(stem, item.id);
      byStem.set(item.path.toLowerCase(), item.id);
      byStem.set(item.title.toLowerCase(), item.id);
    }

    const links: GalaxyLink[] = [];
    const seenEdge = new Set<string>();

    // Connect every note/upload to its main category hub
    for (const item of items) {
      const catId = `cat:${item.folder}`;
      const edgeKey = [catId, item.id].sort().join('::');
      if (!seenEdge.has(edgeKey)) {
        seenEdge.add(edgeKey);
        links.push({ source: item.id, target: catId, kind: 'folder' });
      }
    }

    // Connect explicit [[wikilinks]] between notes
    for (const item of items) {
      for (const rawLink of item.links) {
        const key = rawLink.replace(/\.md$/i, '').toLowerCase();
        const targetId = byStem.get(key) || byStem.get(rawLink.toLowerCase());
        if (targetId && targetId !== item.id) {
          const edgeKey = [item.id, targetId].sort().join('::');
          if (!seenEdge.has(edgeKey)) {
            seenEdge.add(edgeKey);
            links.push({ source: item.id, target: targetId, kind: 'wikilink' });
          }
        }
      }
    }

    return { nodes, links };
  }, [items]);

  // Mount 3d-force-graph once in isolated ref container
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    try {
      const fg = new ForceGraph3D(el, {
        controlType: 'orbit',
        rendererConfig: { antialias: true, alpha: false, powerPreference: 'high-performance' },
      });

      fg.backgroundColor('#03060B')
        .showNavInfo(false)
        .linkColor((link) => {
          const l = link as unknown as GalaxyLink;
          return l.kind === 'wikilink' ? 'rgba(56, 189, 248, 0.45)' : 'rgba(148, 163, 184, 0.24)';
        })
        .linkWidth((link) => {
          const l = link as unknown as GalaxyLink;
          return l.kind === 'wikilink' ? 1.3 : 0.8;
        })
        .linkDirectionalParticles(1)
        .linkDirectionalParticleWidth(1.4)
        .linkDirectionalParticleSpeed(0.004)
        .nodeLabel((node) => {
          const n = node as unknown as GalaxyNode;
          return n.item ? `${n.item.path}\n${n.item.summary}` : `${n.name} Category`;
        })
        .nodeThreeObject((node) => {
          const n = node as unknown as GalaxyNode;
          const isCategory = n.kind === 'category';
          const isHighlighted = isCategory || highlightSetRef.current.has(n.id);
          const colorHex = getCategoryColor(n.folder);
          const group = new THREE.Group();

          const radius = isCategory ? 6.4 : n.kind === 'upload' ? 4.6 : 3.6;
          const coreMat = new THREE.MeshStandardMaterial({
            color: colorHex,
            emissive: colorHex,
            emissiveIntensity: isCategory ? 0.95 : isHighlighted ? 1.35 : n.kind === 'upload' ? 0.72 : 0.38,
            roughness: 0.25,
            metalness: 0.2,
          });
          const geo = isCategory
            ? new THREE.OctahedronGeometry(radius, 1)
            : new THREE.SphereGeometry(radius, 20, 20);
          const sphere = new THREE.Mesh(geo, coreMat);
          group.add(sphere);

          // Glowing halo ring for category hubs, uploads, or highlighted/matched sources
          if (isCategory || isHighlighted || n.kind === 'upload') {
            const ringGeo = new THREE.RingGeometry(radius * 1.45, radius * 1.72, 32);
            const ringMat = new THREE.MeshBasicMaterial({
              color: isCategory ? colorHex : isHighlighted ? '#F8FAFC' : colorHex,
              side: THREE.DoubleSide,
              transparent: true,
              opacity: isCategory ? 0.75 : isHighlighted ? 0.92 : 0.55,
            });
            const ring = new THREE.Mesh(ringGeo, ringMat);
            group.add(ring);
          }

          const sprite = createLabelSprite(isCategory ? n.name.toUpperCase() : n.name, colorHex, isHighlighted);
          sprite.position.set(0, radius + 4.4, 0);
          group.add(sprite);

          return group;
        })
        .onNodeClick((node) => {
          const n = node as unknown as GalaxyNode;
          if (!n) return;
          if (n.item) {
            onSelectRef.current(n.item);
          }
          if (typeof n.x === 'number' && typeof n.y === 'number' && typeof n.z === 'number') {
            const dist = 62;
            const distRatio = 1 + dist / Math.hypot(n.x || 1, n.y || 1, n.z || 1);
            fg.cameraPosition(
              { x: n.x * distRatio, y: n.y * distRatio + 10, z: n.z * distRatio },
              { x: n.x, y: n.y, z: n.z },
              900
            );
          }
        });

      // Gentle subtle lighting inside 3D Galaxy
      const scene = fg.scene();
      scene.add(new THREE.AmbientLight(0xdbeafe, 0.85));
      const dir = new THREE.DirectionalLight(0xffffff, 1.1);
      dir.position.set(40, 80, 60);
      scene.add(dir);

      fg.cameraPosition({ x: 0, y: 24, z: 165 });
      graphRef.current = fg;

      const ro = new ResizeObserver(() => {
        if (!el || !graphRef.current) return;
        const w = Math.max(100, el.clientWidth);
        const h = Math.max(100, el.clientHeight);
        graphRef.current.width(w).height(h);
      });
      ro.observe(el);

      return () => {
        ro.disconnect();
        try {
          fg._destructor?.();
        } catch {
          // ignore
        }
        el.innerHTML = '';
        graphRef.current = null;
      };
    } catch (err) {
      setWebglError(String((err as { message?: string })?.message ?? err));
    }
  }, []);

  // Update graph nodes/links whenever real IndexedDB items change
  useEffect(() => {
    const fg = graphRef.current;
    if (!fg) return;
    fg.graphData(graphData);
  }, [graphData]);

  // Refresh node highlight appearance when focused/selected changes
  useEffect(() => {
    const fg = graphRef.current;
    if (!fg) return;
    fg.nodeThreeObject(fg.nodeThreeObject());
  }, [highlightSet]);

  // Source-Grounded Camera Focus:
  // - 1 to 3 matches: fly camera smoothly to top source node
  // - 4+ matches: light entire cluster WITHOUT flying camera
  // - 0 matches (small talk): hold camera still
  useEffect(() => {
    if (focusNonce === 0) return;
    const fg = graphRef.current;
    if (!fg) return;
    if (focusedSourceIds.length === 0 || focusedSourceIds.length >= 4) {
      return;
    }
    const topId = focusedSourceIds[0];
    const currentData = fg.graphData() as unknown as { nodes: GalaxyNode[] };
    const target = currentData.nodes.find((n) => n.id === topId);
    if (target && typeof target.x === 'number' && typeof target.y === 'number' && typeof target.z === 'number') {
      const dist = 64;
      const hyp = Math.hypot(target.x || 1, target.y || 1, target.z || 1);
      const ratio = 1 + dist / hyp;
      fg.cameraPosition(
        { x: target.x * ratio, y: target.y * ratio + 10, z: target.z * ratio },
        { x: target.x, y: target.y, z: target.z },
        1000
      );
    }
  }, [focusedSourceIds, focusNonce]);

  const folderCounts = useMemo(() => {
    const counts: Record<string, number> = {
      projects: 0,
      study: 0,
      routines: 0,
      captures: 0,
      uploads: 0,
    };
    for (const i of items) {
      counts[i.folder] = (counts[i.folder] ?? 0) + 1;
    }
    return counts;
  }, [items]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0B0D12]">
      {webglError ? (
        <div className="flex h-full w-full items-center justify-center p-8 text-sm text-slate-400">
          3D Knowledge Galaxy WebGL unavailable: {webglError}
        </div>
      ) : (
        <div ref={mountRef} className="relative z-0 h-full w-full" />
      )}

      {/* Top Floating Semantic Neural Search Bar */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-auto absolute top-4 left-1/2 -translate-x-1/2 z-30 w-full max-w-md px-4"
      >
        <div
          onClick={() => searchInputRef.current?.focus()}
          className="relative flex items-center rounded-2xl border border-white/[0.12] bg-[#070D18]/90 px-3 py-2 shadow-2xl backdrop-blur-md transition-all cursor-text focus-within:border-[#38d4e0]/60 focus-within:shadow-[0_0_20px_rgba(56,212,224,0.25)]"
        >
          <Search className="h-4 w-4 text-[#38d4e0] shrink-0 mr-2.5" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search neural vault (e.g. PCB copper pour, rotary encoder)..."
            className="w-full bg-transparent text-xs text-[#EEF4FC] placeholder:text-[#6F7C91] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="ml-1 rounded-full p-0.5 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Semantic Match Chips */}
        {searchResults.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 animate-in fade-in slide-in-from-top-2 duration-150">
            <span className="font-mono text-[10px] text-[#38d4e0] mr-1">
              {searchResults.length} match{searchResults.length > 1 ? 'es' : ''}:
            </span>
            {searchResults.slice(0, 3).map((res) => (
              <button
                key={res.item.id}
                type="button"
                onClick={() => {
                  focusNodeById(res.item.id);
                  onSelectNode(res.item);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#38d4e0]/30 bg-[#071322]/90 px-2 py-1 text-[11px] text-[#c9eff8] hover:border-[#38d4e0] hover:bg-[#38d4e0]/20 transition-all cursor-pointer"
              >
                <Target className="h-2.5 w-2.5 text-[#38d4e0]" />
                <span className="max-w-[130px] truncate">{res.item.title}</span>
                <span className="font-mono text-[9px] text-[#5aa8bf]">({res.score})</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Minimal unobtrusive legend overlay centered cleanly above the bottom command bar */}
      <div className="pointer-events-none absolute bottom-[84px] left-6 right-6 z-10 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-slate-400">
        <span className="font-mono tabular-nums text-slate-300">
          {items.length} real nodes · {graphData.links.length} wikilinks
        </span>
        {Object.keys(folderCounts).map((folder) => (
          <span key={folder} className="inline-flex items-center gap-1.5 capitalize">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{ backgroundColor: getCategoryColor(folder) }}
            />
            <span>{folder.replace(/[-_]+/g, ' ')}</span>
            <span className="font-mono tabular-nums text-slate-500">{folderCounts[folder]}</span>
          </span>
        ))}
      </div>

      {focusedSourceIds.length >= 4 && (
        <div className="pointer-events-none absolute top-4 left-5 z-10 rounded-md border border-sky-500/30 bg-[#111622]/90 px-3 py-1.5 text-xs text-sky-200">
          Highlighted cluster of {focusedSourceIds.length} matching vault nodes
        </div>
      )}
    </div>
  );
}
