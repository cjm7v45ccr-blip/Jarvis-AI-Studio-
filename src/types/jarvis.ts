export type VaultFolder = 'projects' | 'study' | 'routines' | 'captures' | 'uploads' | (string & {});

export interface CsvColumnStat {
  name: string;
  numeric: boolean;
  count: number;
  min?: number;
  max?: number;
  mean?: number;
  sum?: number;
  uniqueCount?: number;
  topValues?: Array<{ value: string; count: number }>;
}

export interface CsvStats {
  rowCount: number;
  columns: string[];
  columnStats: CsvColumnStat[];
  sampleRows: Record<string, string>[];
}

export interface VaultItem {
  id: string;
  path: string; // e.g. projects/bertopad-pcb-hardware.md or uploads/schematic.pdf
  title: string;
  folder: VaultFolder;
  kind: 'note' | 'upload';
  mimeType: string;
  ext: string;
  size: number;
  content: string; // Real markdown, extracted text, CSV raw, or header info
  summary: string;
  links: string[]; // Extracted [[wikilinks]]
  tags?: string[];
  csvStats?: CsvStats;
  previewDataUrl?: string; // Thumbnail for uploaded images
  createdAt: number;
  updatedAt: number;
}

export interface TaskItem {
  id: string;
  title: string;
  completed: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface DownloadableFile {
  id: string;
  filename: string;
  mimeType: string;
  content: string;
  size: number;
  createdAt: number;
}

export interface ToolReceipt {
  ok: boolean;
  tool: string;
  summary: string;
  data?: unknown;
  sourceIds?: string[];
  error?: string;
}

export interface AgentStepRecord {
  step: number;
  thought: string;
  toolCalls?: Array<{
    name: string;
    args: Record<string, unknown>;
    receipt: ToolReceipt;
  }>;
  finalAnswer?: string;
  timestamp: number;
}

export interface AgentRunState {
  id: string;
  goal: string;
  status: 'idle' | 'running' | 'completed' | 'error';
  steps: AgentStepRecord[];
  finalAnswer?: string;
  spokenSummary?: string;
  sourceIds: string[];
  startedAt: number;
  finishedAt?: number;
}

export type SmartUIWidgetType =
  | 'calculator'
  | 'chart'
  | 'table'
  | 'metrics'
  | 'form'
  | 'comparison'
  | 'sandbox'
  | 'sketch'
  | 'math'
  | 'code'
  | 'note'
  | 'notes'
  | 'task'
  | 'tasks'
  | 'gallery';

export interface SmartUIWidget {
  id: string;
  type: SmartUIWidgetType;
  title: string;
  description?: string;
  data: Record<string, any>;
}

export interface ChatAttachmentMeta {
  id: string;
  name: string;
  size: number;
  type: string;
  isImage?: boolean;
  isVideo?: boolean;
  previewUrl?: string;
}

export interface ChatAgentStep {
  id: string;
  label: string;
  status: 'running' | 'done' | 'error';
}

export interface ChatThread {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'jarvis' | 'system';
  persona?: string;
  text: string;
  source: 'voice' | 'text' | 'agent' | 'workshop';
  sourceIds?: string[];
  toolReceipts?: ToolReceipt[];
  agentSteps?: ChatAgentStep[];
  uiWidget?: SmartUIWidget;
  attachedFiles?: ChatAttachmentMeta[];
  youtubeVideoId?: string;
  youtubeTitle?: string;
  timestamp: number;
}

export interface VisionPrecheckResult {
  kind: 'plan' | 'object' | 'scene' | 'page' | 'nothing';
  title: string;
  spoken_line: string;
  bbox: {
    x: number;
    y: number;
    w: number;
    h: number;
  };
}

export interface WorkshopPart {
  name: string;
  status: string;
  code: string;
  state: 'building' | 'ready' | 'repairing' | 'error';
  repairAttempts: number;
  error?: string;
}

export type WorkshopCameraPreset = 'iso' | 'top' | 'front' | 'side' | 'zoom_in' | 'zoom_out';
export type WorkshopLightingPreset = 'studio' | 'day' | 'sunset' | 'night';

export interface WorkshopState {
  title: string;
  statusLine: string;
  isBuilding: boolean;
  isExploded: boolean;
  isSpinning: boolean;
  physicsEnabled: boolean;
  lighting: WorkshopLightingPreset;
  parts: WorkshopPart[];
  lastSay: string;
  lastError: string | null;
}

export interface CodeFile {
  path: string;
  language: string;
  content: string;
}

export interface CodeProject {
  id: string;
  title: string;
  prompt: string;
  summary: string;
  modelUsed: string;
  files: CodeFile[];
  isGenerating?: boolean;
  error?: string | null;
  createdAt: number;
  updatedAt: number;
}

export type ActiveWorkspaceView = 'home' | 'galaxy' | 'workshop' | 'code' | 'maps' | 'hardware' | 'vault' | 'agent' | 'settings';

export type LiveConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';
