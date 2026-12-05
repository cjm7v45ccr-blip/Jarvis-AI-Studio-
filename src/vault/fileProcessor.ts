import type { CsvColumnStat, CsvStats, VaultItem } from '../types/jarvis';
import { extractWikilinks } from './seedNotes';

export const ACCEPTED_UPLOAD_EXTENSIONS = [
  '.pdf',
  '.md',
  '.txt',
  '.csv',
  '.json',
  '.py',
  '.ino',
  '.h',
  '.js',
  '.html',
  '.css',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.stl',
  '.glb',
];

const TEXT_EXTENSIONS = new Set([
  '.md', '.txt', '.csv', '.json', '.py', '.ino', '.h', '.hpp', '.c', '.cpp',
  '.js', '.jsx', '.ts', '.tsx', '.html', '.htm', '.css', '.scss', '.yaml',
  '.yml', '.toml', '.xml', '.svg', '.sh', '.sql', '.rs', '.go', '.java', '.log', '.env',
]);
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.heic', '.avif']);
const MEDIA_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.mp3', '.wav', '.m4a', '.ogg']);

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

export function parseCsvContent(csvText: string): {
  stats: CsvStats;
  rows: Record<string, string>[];
} {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) {
    return {
      stats: { rowCount: 0, columns: [], columnStats: [], sampleRows: [] },
      rows: [],
    };
  }

  const headers = parseCsvLine(lines[0]).map((h, idx) => h || `column_${idx + 1}`);
  const rows: Record<string, string>[] = [];

  for (let i = 1; i < lines.length; i++) {
    const values = parseCsvLine(lines[i]);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = values[idx] ?? '';
    });
    rows.push(row);
  }

  const columnStats: CsvColumnStat[] = headers.map((col) => {
    const vals = rows.map((r) => r[col]).filter((v) => v !== '');
    const nums: number[] = [];
    for (const v of vals) {
      const cleaned = v.replace(/[$,%\s]/g, '');
      const n = Number(cleaned);
      if (cleaned !== '' && Number.isFinite(n)) {
        nums.push(n);
      }
    }

    if (vals.length > 0 && nums.length >= vals.length * 0.8) {
      let min = Infinity;
      let max = -Infinity;
      let sum = 0;
      for (const n of nums) {
        if (n < min) min = n;
        if (n > max) max = n;
        sum += n;
      }
      return {
        name: col,
        numeric: true,
        count: nums.length,
        min: Number(min.toFixed(4)),
        max: Number(max.toFixed(4)),
        mean: Number((sum / nums.length).toFixed(4)),
        sum: Number(sum.toFixed(4)),
      };
    }

    const freq = new Map<string, number>();
    for (const v of vals) {
      freq.set(v, (freq.get(v) ?? 0) + 1);
    }
    const topValues = Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([value, count]) => ({ value, count }));

    return {
      name: col,
      numeric: false,
      count: vals.length,
      uniqueCount: freq.size,
      topValues,
    };
  });

  return {
    stats: {
      rowCount: rows.length,
      columns: headers,
      columnStats,
      sampleRows: rows.slice(0, 8),
    },
    rows,
  };
}

function parseStlMetadata(buffer: ArrayBuffer, filename: string): { summary: string; content: string } {
  const bytes = new Uint8Array(buffer);
  const headText = new TextDecoder().decode(bytes.subarray(0, Math.min(256, bytes.length)));
  if (headText.trimStart().startsWith('solid ') && buffer.byteLength < 5_000_000) {
    const full = new TextDecoder().decode(bytes);
    const facets = (full.match(/\bfacet\s+normal\b/gi) ?? []).length;
    if (facets > 0) {
      const summary = `ASCII STL 3D mesh (${facets.toLocaleString()} triangles, ${(buffer.byteLength / 1024).toFixed(1)} KB).`;
      return {
        summary,
        content: `# 3D Mesh: ${filename}\n\n- Format: ASCII STL\n- Triangle count: ${facets.toLocaleString()}\n- File size: ${buffer.byteLength.toLocaleString()} bytes\n`,
      };
    }
  }

  if (buffer.byteLength >= 84) {
    const view = new DataView(buffer);
    const triCount = view.getUint32(80, true);
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const maxSample = Math.min(triCount, 50_000);
    for (let i = 0; i < maxSample; i++) {
      const base = 84 + i * 50;
      if (base + 48 > buffer.byteLength) break;
      for (let v = 0; v < 3; v++) {
        const vx = view.getFloat32(base + 12 + v * 12, true);
        const vy = view.getFloat32(base + 16 + v * 12, true);
        const vz = view.getFloat32(base + 20 + v * 12, true);
        if (Number.isFinite(vx) && Number.isFinite(vy) && Number.isFinite(vz)) {
          if (vx < minX) minX = vx;
          if (vy < minY) minY = vy;
          if (vz < minZ) minZ = vz;
          if (vx > maxX) maxX = vx;
          if (vy > maxY) maxY = vy;
          if (vz > maxZ) maxZ = vz;
        }
      }
    }
    const dims =
      Number.isFinite(minX)
        ? `${(maxX - minX).toFixed(2)} × ${(maxY - minY).toFixed(2)} × ${(maxZ - minZ).toFixed(2)} units`
        : 'unknown';
    const summary = `Binary STL 3D mesh (${triCount.toLocaleString()} triangles, bbox ${dims}).`;
    return {
      summary,
      content: `# 3D Mesh: ${filename}\n\n- Format: Binary STL\n- Triangle count: ${triCount.toLocaleString()}\n- Bounding dimensions: ${dims}\n- File size: ${buffer.byteLength.toLocaleString()} bytes\n`,
    };
  }

  return {
    summary: `STL mesh file (${buffer.byteLength} bytes).`,
    content: `# 3D Mesh: ${filename}\n\n- File size: ${buffer.byteLength} bytes`,
  };
}

function parseGlbMetadata(buffer: ArrayBuffer, filename: string): { summary: string; content: string } {
  if (buffer.byteLength >= 20) {
    const view = new DataView(buffer);
    const magic = view.getUint32(0, true);
    const version = view.getUint32(4, true);
    const totalLength = view.getUint32(8, true);
    const jsonChunkLen = view.getUint32(12, true);
    const jsonChunkType = view.getUint32(16, true);
    if (magic === 0x46546c67 && jsonChunkType === 0x4e4f534a && 20 + jsonChunkLen <= buffer.byteLength) {
      try {
        const jsonStr = new TextDecoder().decode(new Uint8Array(buffer, 20, jsonChunkLen));
        const gltf = JSON.parse(jsonStr);
        const meshes = Array.isArray(gltf.meshes) ? gltf.meshes.length : 0;
        const nodes = Array.isArray(gltf.nodes) ? gltf.nodes.length : 0;
        const materials = Array.isArray(gltf.materials) ? gltf.materials.length : 0;
        const meshNames = (gltf.meshes ?? [])
          .map((m: { name?: string }) => m.name)
          .filter(Boolean)
          .slice(0, 12);
        const summary = `glTF ${version}.0 binary (.glb) with ${meshes} meshes, ${nodes} nodes, ${materials} materials.`;
        return {
          summary,
          content: `# 3D Asset: ${filename}\n\n- Format: Binary glTF v${version}\n- Total bytes: ${totalLength.toLocaleString()}\n- Meshes: ${meshes}\n- Nodes: ${nodes}\n- Materials: ${materials}\n${meshNames.length ? `- Named meshes: ${meshNames.join(', ')}\n` : ''}`,
        };
      } catch {
        // fallback below
      }
    }
  }
  return {
    summary: `GLB 3D asset (${(buffer.byteLength / 1024).toFixed(1)} KB).`,
    content: `# 3D Asset: ${filename}\n\n- File size: ${buffer.byteLength.toLocaleString()} bytes`,
  };
}

async function createImageThumbnail(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 480;
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(undefined);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.onerror = () => resolve(undefined);
      img.src = String(reader.result);
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

export async function processUploadedFile(file: File): Promise<VaultItem> {
  const ext = getExtension(file.name);
  const now = Date.now();
  const safeName = file.name.replace(/[^a-zA-Z0-9._ -]/g, '_');
  const id = `upload:${now}-${Math.random().toString(36).slice(2, 7)}`;
  const path = `uploads/${safeName}`;
  const mimeType = file.type || 'application/octet-stream';

  let content = '';
  let summary = '';
  let tags: string[] = ['upload', ext.replace('.', '') || 'file'];
  let csvStats: CsvStats | undefined;
  let previewDataUrl: string | undefined;

  if (ext === '.csv') {
    content = await file.text();
    const { stats } = parseCsvContent(content);
    csvStats = stats;
    const numericCols = stats.columnStats.filter((c) => c.numeric).map((c) => c.name);
    summary = `CSV dataset with ${stats.rowCount.toLocaleString()} rows and ${stats.columns.length} columns (${stats.columns.slice(0, 6).join(', ')}).${numericCols.length ? ` Numeric columns: ${numericCols.slice(0, 4).join(', ')}.` : ''}`;
    tags = ['csv', 'dataset', ...stats.columns.slice(0, 3).map((c) => c.toLowerCase())];
  } else if (TEXT_EXTENSIONS.has(ext)) {
    content = await file.text();
    const lineCount = content.split('\n').length;
    summary = `${ext.toUpperCase().slice(1)} file (${lineCount} lines, ${(file.size / 1024).toFixed(1)} KB).`;
    // Optionally enrich summary via Gemini fast model if sizable
    try {
      const resp = await fetch('/api/analyze-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          mimeType: mimeType || 'text/plain',
          textSnippet: content.slice(0, 12000),
        }),
      });
      if (resp.ok) {
        const parsed = await resp.json();
        if (parsed.summary) summary = parsed.summary;
        if (Array.isArray(parsed.tags) && parsed.tags.length > 0) tags = parsed.tags;
      }
    } catch {
      // Keep local summary if server offline
    }
  } else if (ext === '.stl') {
    const buffer = await file.arrayBuffer();
    const parsed = parseStlMetadata(buffer, file.name);
    summary = parsed.summary;
    content = parsed.content;
    tags = ['3d', 'stl', 'mesh'];
  } else if (ext === '.glb') {
    const buffer = await file.arrayBuffer();
    const parsed = parseGlbMetadata(buffer, file.name);
    summary = parsed.summary;
    content = parsed.content;
    tags = ['3d', 'glb', 'gltf'];
  } else if (
    IMAGE_EXTENSIONS.has(ext) ||
    mimeType.startsWith('image/') ||
    ext === '.pdf' ||
    ((MEDIA_EXTENSIONS.has(ext) || mimeType.startsWith('video/') || mimeType.startsWith('audio/')) &&
      file.size <= 15 * 1024 * 1024)
  ) {
    const buffer = await file.arrayBuffer();
    const base64Data = arrayBufferToBase64(buffer);
    const isImg = IMAGE_EXTENSIONS.has(ext) || mimeType.startsWith('image/');
    if (isImg) {
      previewDataUrl = await createImageThumbnail(file);
    }
    const effectiveMime =
      ext === '.pdf'
        ? 'application/pdf'
        : mimeType || (isImg ? 'image/png' : 'application/octet-stream');

    summary = `Uploaded ${ext.toUpperCase().slice(1)} file (${(file.size / 1024).toFixed(1)} KB).`;
    content = `# ${file.name}\n\nAnalyzing uploaded ${effectiveMime}…`;

    try {
      const resp = await fetch('/api/analyze-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          mimeType: effectiveMime,
          base64Data,
        }),
      });
      if (resp.ok) {
        const parsed = await resp.json();
        summary = parsed.summary || summary;
        content = `# ${file.name}\n\n## Summary\n${summary}\n\n## Extracted Content\n${parsed.extractedText || '(No text extracted)'}`;
        if (Array.isArray(parsed.tags) && parsed.tags.length > 0) tags = parsed.tags;
      } else {
        const errData = await resp.json().catch(() => ({}));
        content = `# ${file.name}\n\nFile stored (${(file.size / 1024).toFixed(1)} KB). Multimodal extraction error: ${errData.error || resp.statusText}`;
      }
    } catch (err) {
      content = `# ${file.name}\n\nFile stored (${(file.size / 1024).toFixed(1)} KB). Extraction unavailable: ${String(err)}`;
    }
  } else {
    content = await file.text().catch(() => `Binary file ${file.name} (${file.size} bytes)`);
    summary = `Uploaded file ${file.name} (${(file.size / 1024).toFixed(1)} KB).`;
  }

  return {
    id,
    path,
    title: file.name,
    folder: 'uploads',
    kind: 'upload',
    mimeType,
    ext,
    size: file.size,
    content,
    summary,
    links: extractWikilinks(content),
    tags,
    csvStats,
    previewDataUrl,
    createdAt: now,
    updatedAt: now,
  };
}
