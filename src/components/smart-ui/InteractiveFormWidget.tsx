import { useState, useMemo } from 'react';
import { FormInput, Server, Cpu, Check, RefreshCw, Send, Sparkles, X } from 'lucide-react';

export interface FormField {
  name: string;
  label: string;
  type?: 'text' | 'select' | 'number' | 'slider' | 'switch' | 'textarea';
  value?: any;
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
}

export interface InteractiveFormData {
  title?: string;
  description?: string;
  fields?: FormField[];
  submitLabel?: string;
  [key: string]: any;
}

export interface InteractiveFormWidgetProps {
  title?: string;
  data: InteractiveFormData;
  onAction?: (action: string, payload: any) => void;
  onClose?: () => void;
}

export function InteractiveFormWidget({
  title = 'System Deployment Configuration',
  data,
  onAction,
  onClose,
}: InteractiveFormWidgetProps) {
  const rawData = useMemo(() => {
    let d = data;
    if (typeof d === 'string') {
      try {
        d = JSON.parse(d);
      } catch {
        d = {};
      }
    }
    if (d && typeof d === 'object' && d.data && typeof d.data === 'object' && !Array.isArray(d.data)) {
      d = { ...d, ...d.data };
    }
    return d || {};
  }, [data]);

  // Initial field states
  const [appName, setAppName] = useState('jarvis-hyper-core-mk7');
  const [clusterRegion, setClusterRegion] = useState('us-east-virginia');
  const [cpuCores, setCpuCores] = useState(8);
  const [autoSync, setAutoSync] = useState(true);
  const [deployStatus, setDeployStatus] = useState<'idle' | 'deploying' | 'deployed'>('idle');

  const handleDeploy = () => {
    setDeployStatus('deploying');
    if (onAction) {
      onAction('submit_deployment_form', {
        appName,
        clusterRegion,
        cpuCores,
        autoSync,
      });
    }
    setTimeout(() => {
      setDeployStatus('deployed');
    }, 1200);
  };

  const handleReset = () => {
    setAppName('jarvis-hyper-core-mk7');
    setClusterRegion('us-east-virginia');
    setCpuCores(8);
    setAutoSync(true);
    setDeployStatus('idle');
  };

  return (
    <div className="w-full text-[#eef9fb]">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[#38d4e0]/15">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#38d4e0]/30 bg-[#38d4e0]/10 text-[#46e8f6] shadow-[0_0_12px_rgba(56,212,224,0.25)]">
            <FormInput className="h-4 w-4" />
          </div>
          <div>
            <h3 className="font-semibold text-sm tracking-tight text-[#eef9fb]">
              {rawData.title || title}
            </h3>
            <p className="text-[11px] text-[#a8c7d0]">
              {rawData.description || 'Target cluster deployment, memory quota & scaling config'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Status Pill */}
          <div className="flex items-center gap-1.5 rounded-full border border-[#38d4e0]/20 bg-[#08131e]/70 px-3 py-1 font-mono text-xs text-[#46e8f6]">
            <Server className="h-3 w-3" />
            <span>PRODUCTION CLUSTER</span>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close panel"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700/60 bg-slate-900/60 text-slate-400 hover:border-rose-400/80 hover:bg-rose-500/20 hover:text-rose-200 transition-colors cursor-pointer ml-1"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Deployment Form Fields */}
      <div className="mt-3.5 space-y-3.5">
        {/* App Deployment Name */}
        <div className="rounded-xl border border-[#38d4e0]/12 bg-[#08131e]/60 p-3 sm:p-3.5">
          <label className="block text-xs text-[#a8c7d0] mb-1.5">
            Deployment Identifier / App Tag
          </label>
          <input
            type="text"
            value={appName}
            onChange={(e) => setAppName(e.target.value)}
            className="w-full rounded-lg border border-[#38d4e0]/20 bg-[#040910]/80 px-3 py-1.5 font-mono text-xs text-[#eef9fb] outline-none focus:border-[#46e8f6]/60 transition-colors"
          />
        </div>

        {/* Region & Environment Selects */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-[#38d4e0]/12 bg-[#08131e]/60 p-3 sm:p-3.5">
            <label className="block text-xs text-[#a8c7d0] mb-1.5">Primary Target Region</label>
            <select
              value={clusterRegion}
              onChange={(e) => setClusterRegion(e.target.value)}
              className="w-full rounded-lg border border-[#38d4e0]/20 bg-[#040910]/80 px-3 py-1.5 font-mono text-xs text-[#eef9fb] outline-none focus:border-[#46e8f6]/60 cursor-pointer"
            >
              <option value="us-east-virginia">us-east-1 (N. Virginia)</option>
              <option value="us-west-oregon">us-west-2 (Oregon)</option>
              <option value="eu-central-frankfurt">eu-central-1 (Frankfurt)</option>
              <option value="ap-southeast-tokyo">ap-northeast-1 (Tokyo)</option>
            </select>
          </div>

          <div className="rounded-xl border border-[#38d4e0]/12 bg-[#08131e]/60 p-3 sm:p-3.5">
            <label className="block text-xs text-[#a8c7d0] mb-1.5">Redundancy Strategy</label>
            <select
              defaultValue="multi-az"
              className="w-full rounded-lg border border-[#38d4e0]/20 bg-[#040910]/80 px-3 py-1.5 font-mono text-xs text-[#eef9fb] outline-none focus:border-[#46e8f6]/60 cursor-pointer"
            >
              <option value="multi-az">Multi-AZ High Availability (99.99%)</option>
              <option value="single-az">Single-AZ Rapid Burst</option>
              <option value="global-mesh">Global Anycast Synaptic Mesh</option>
            </select>
          </div>
        </div>

        {/* CPU Cores Slider */}
        <div className="rounded-xl border border-[#38d4e0]/12 bg-[#08131e]/60 p-3 sm:p-3.5">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="flex items-center gap-1.5 text-[#a8c7d0]">
              <Cpu className="h-3.5 w-3.5 text-[#46e8f6]" />
              <span>Dedicated Quantum Cores</span>
            </span>
            <span className="font-mono font-bold text-[#46e8f6]">{cpuCores} vCPUs</span>
          </div>
          <input
            type="range"
            min={2}
            max={32}
            step={2}
            value={cpuCores}
            onChange={(e) => setCpuCores(Number(e.target.value))}
            className="w-full h-1.5 bg-[#0e2230] rounded-lg appearance-none cursor-pointer accent-[#46e8f6]"
          />
          <div className="flex justify-between text-[9px] font-mono text-[#5f8691] mt-1">
            <span>2 vCPUs</span>
            <span>16 vCPUs</span>
            <span>32 vCPUs</span>
          </div>
        </div>

        {/* Auto-Sync Switch */}
        <div className="flex items-center justify-between rounded-xl border border-[#38d4e0]/12 bg-[#08131e]/60 p-3 sm:p-3.5">
          <div>
            <div className="text-xs font-medium text-[#eef9fb]">Auto-Sync State Replicas</div>
            <div className="text-[11px] text-[#5f8691]">Continuously mirror IndexedDB knowledge graph</div>
          </div>
          <button
            type="button"
            onClick={() => setAutoSync(!autoSync)}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
              autoSync ? 'bg-[#38d4e0]' : 'bg-[#0a1824]'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                autoSync ? 'translate-x-4' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="mt-4 flex items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={handleReset}
          className="flex items-center gap-1.5 rounded-lg border border-[#38d4e0]/20 bg-transparent px-3 py-1.5 text-xs text-[#a8c7d0] hover:border-[#38d4e0]/40 hover:text-white transition-colors cursor-pointer"
        >
          <RefreshCw className="h-3 w-3" />
          <span>Reset</span>
        </button>

        <button
          type="button"
          onClick={handleDeploy}
          disabled={deployStatus === 'deploying'}
          className="flex items-center gap-1.5 rounded-lg bg-[#38d4e0] px-4 py-1.5 font-medium text-xs text-slate-950 hover:bg-[#5ff3ff] shadow-[0_0_14px_rgba(56,212,224,0.35)] transition-all cursor-pointer disabled:opacity-50"
        >
          {deployStatus === 'deployed' ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-950" />
              <span>Deployment Active</span>
            </>
          ) : deployStatus === 'deploying' ? (
            <>
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              <span>Allocating Cluster...</span>
            </>
          ) : (
            <>
              <Send className="h-3.5 w-3.5" />
              <span>{rawData.submitLabel || 'Deploy Configuration'}</span>
            </>
          )}
        </button>
      </div>

      {/* Confirmation Feedback Drawer */}
      {deployStatus === 'deployed' && (
        <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200 flex items-center gap-2.5 animate-in fade-in duration-200">
          <Sparkles className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>
            Cluster configuration confirmed. <strong>{appName}</strong> provisioned with {cpuCores} cores on {clusterRegion}, sir.
          </span>
        </div>
      )}
    </div>
  );
}
