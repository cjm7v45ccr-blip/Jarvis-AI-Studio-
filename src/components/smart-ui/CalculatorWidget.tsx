import { useState, useMemo } from 'react';
import { Calculator, DollarSign, Percent, Calendar, Sparkles, ChevronDown, X } from 'lucide-react';

export interface CalculatorData {
  title?: string;
  description?: string;
  type?: 'mortgage' | 'loan' | 'roi' | 'compound';
  principal?: number;
  rate?: number;
  termYears?: number;
  monthlyPayment?: number;
  [key: string]: any;
}

export interface CalculatorWidgetProps {
  title?: string;
  data: CalculatorData;
  onAction?: (action: string, payload: any) => void;
  onClose?: () => void;
}

export function CalculatorWidget({
  title = 'Loan & Mortgage Financial Engine',
  data,
  onAction,
  onClose,
}: CalculatorWidgetProps) {
  // Normalize initial data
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

  const [principal, setPrincipal] = useState<number>(() => {
    return Number(rawData.principal || rawData.amount || 450000);
  });
  const [rate, setRate] = useState<number>(() => {
    return Number(rawData.rate || rawData.interestRate || 6.5);
  });
  const [termYears, setTermYears] = useState<number>(() => {
    return Number(rawData.termYears || rawData.term || 30);
  });
  const [showInsight, setShowInsight] = useState(false);

  // Financial amortization math
  const calculations = useMemo(() => {
    const p = Math.max(1000, principal);
    const r = Math.max(0.1, rate) / 100 / 12;
    const n = Math.max(1, termYears) * 12;

    const monthlyPayment = (p * (r * Math.pow(1 + r, n))) / (Math.pow(1 + r, n) - 1);
    const totalRepayment = monthlyPayment * n;
    const totalInterest = totalRepayment - p;
    const principalPct = Math.round((p / totalRepayment) * 100);
    const interestPct = 100 - principalPct;

    return {
      monthlyPayment: Math.round(monthlyPayment),
      totalRepayment: Math.round(totalRepayment),
      totalInterest: Math.round(totalInterest),
      principalPct,
      interestPct,
    };
  }, [principal, rate, termYears]);

  const handlePrincipalChange = (val: number) => {
    setPrincipal(val);
    if (onAction) onAction('calc_param_change', { principal: val, rate, termYears });
  };

  const handleRateChange = (val: number) => {
    setRate(val);
    if (onAction) onAction('calc_param_change', { principal, rate: val, termYears });
  };

  const handleTermChange = (years: number) => {
    setTermYears(years);
    if (onAction) onAction('calc_param_change', { principal, rate, termYears: years });
  };

  return (
    <div className="w-full text-[#eef9fb]">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[#38d4e0]/15">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#38d4e0]/30 bg-[#38d4e0]/10 text-[#46e8f6] shadow-[0_0_12px_rgba(56,212,224,0.25)]">
            <Calculator className="h-4 w-4" />
          </div>
          <div>
            <h3 className="font-semibold text-sm tracking-tight text-[#eef9fb]">
              {rawData.title || title}
            </h3>
            <p className="text-[11px] text-[#a8c7d0]">
              {rawData.description || 'Amortization schedule, monthly payment & interest modeling'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Currency Badge */}
          <div className="flex items-center gap-1.5 rounded-full border border-[#38d4e0]/20 bg-[#08131e]/70 px-3 py-1 font-mono text-xs text-[#46e8f6]">
            <DollarSign className="h-3 w-3" />
            <span>USD AMORTIZATION</span>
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

      {/* Recessed Monthly Payment Hero Display */}
      <div className="mt-3.5 rounded-xl border border-[#38d4e0]/20 bg-[#040910]/85 p-4 sm:p-5 text-center shadow-inner">
        <div className="text-[10px] font-mono uppercase tracking-widest text-[#5f8691]">
          ESTIMATED MONTHLY PAYMENT
        </div>
        <div className="mt-2 font-mono text-3xl sm:text-4xl font-bold text-[#eef9fb] tracking-tight">
          ${calculations.monthlyPayment.toLocaleString()}{' '}
          <span className="text-xs font-normal text-[#6f8e9b]">/ month</span>
        </div>

        {/* 3px Principal vs Interest Proportion Bar */}
        <div className="mt-4 max-w-md mx-auto">
          <div className="h-[4px] w-full rounded-full bg-[#0a1824] overflow-hidden flex">
            <div
              className="h-full bg-[#38d4e0] transition-all duration-200"
              style={{ width: `${calculations.principalPct}%` }}
            />
            <div
              className="h-full bg-[#f59e0b] transition-all duration-200"
              style={{ width: `${calculations.interestPct}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] font-mono text-[#a8c7d0]">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#38d4e0]" />
              Principal: {calculations.principalPct}%
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#f59e0b]" />
              Interest: {calculations.interestPct}%
            </span>
          </div>
        </div>
      </div>

      {/* Parameter Inputs & Sliders */}
      <div className="mt-3.5 space-y-3">
        {/* Principal Slider */}
        <div className="rounded-xl border border-[#38d4e0]/12 bg-[#08131e]/60 p-3 sm:p-3.5">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-[#a8c7d0]">Loan Principal Amount</span>
            <span className="font-mono font-bold text-[#eef9fb]">
              ${principal.toLocaleString()}
            </span>
          </div>
          <input
            type="range"
            min={20000}
            max={1500000}
            step={5000}
            value={principal}
            onChange={(e) => handlePrincipalChange(Number(e.target.value))}
            className="w-full h-1.5 bg-[#0e2230] rounded-lg appearance-none cursor-pointer accent-[#46e8f6]"
          />
          <div className="flex justify-between text-[9px] font-mono text-[#5f8691] mt-1">
            <span>$20,000</span>
            <span>$750,000</span>
            <span>$1,500,000</span>
          </div>
        </div>

        {/* Interest Rate Slider */}
        <div className="rounded-xl border border-[#38d4e0]/12 bg-[#08131e]/60 p-3 sm:p-3.5">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-[#a8c7d0]">Annual Interest Rate</span>
            <span className="font-mono font-bold text-[#46e8f6]">{rate}%</span>
          </div>
          <input
            type="range"
            min={1}
            max={14}
            step={0.1}
            value={rate}
            onChange={(e) => handleRateChange(Number(e.target.value))}
            className="w-full h-1.5 bg-[#0e2230] rounded-lg appearance-none cursor-pointer accent-[#46e8f6]"
          />
          <div className="flex justify-between text-[9px] font-mono text-[#5f8691] mt-1">
            <span>1.0%</span>
            <span>7.5%</span>
            <span>14.0%</span>
          </div>
        </div>

        {/* Loan Term Selection Pills */}
        <div className="rounded-xl border border-[#38d4e0]/12 bg-[#08131e]/60 p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5 text-xs text-[#a8c7d0]">
            <Calendar className="h-3.5 w-3.5 text-[#46e8f6]" />
            <span>Loan Term Duration:</span>
          </div>
          <div className="flex items-center gap-1.5">
            {[10, 15, 20, 30].map((years) => (
              <button
                key={years}
                type="button"
                onClick={() => handleTermChange(years)}
                className={`rounded-lg px-3 py-1 font-mono text-xs font-semibold transition-all cursor-pointer ${
                  termYears === years
                    ? 'bg-[#38d4e0] text-slate-950 shadow-[0_0_10px_rgba(56,212,224,0.4)]'
                    : 'border border-[#38d4e0]/20 bg-[#0a1824] text-[#a8c7d0] hover:border-[#38d4e0]/50 hover:text-white'
                }`}
              >
                {years} Years
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Summary Totals Tiles */}
      <div className="mt-3.5 grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-[#38d4e0]/15 bg-[#07131e]/80 p-3">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#6f8e9b]">
            Total Interest Paid
          </div>
          <div className="mt-1 font-mono text-sm sm:text-base font-semibold text-[#f59e0b]">
            ${calculations.totalInterest.toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-[#38d4e0]/15 bg-[#07131e]/80 p-3">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#6f8e9b]">
            Total Lifetime Repayment
          </div>
          <div className="mt-1 font-mono text-sm sm:text-base font-semibold text-[#34d399]">
            ${calculations.totalRepayment.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Expandable J.A.R.V.I.S. Insight Drawer */}
      <div className="mt-3">
        <button
          type="button"
          onClick={() => setShowInsight(!showInsight)}
          className="flex w-full items-center justify-between rounded-lg border border-[#38d4e0]/15 bg-[#08131e]/50 px-3.5 py-2 text-xs font-medium text-[#a8c7d0] hover:border-[#38d4e0]/30 hover:text-white transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-1.5">
            <Sparkles className="h-3 w-3 text-[#46e8f6]" />
            <span>J.A.R.V.I.S. Amortization Insight</span>
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-[#46e8f6] transition-transform duration-200 ${
              showInsight ? 'rotate-180' : ''
            }`}
          />
        </button>

        {showInsight && (
          <div className="mt-2 rounded-xl border border-[#38d4e0]/15 bg-[#040810]/90 p-3.5 text-xs text-[#cde6ec] leading-relaxed animate-in fade-in duration-200">
            Over a {termYears}-year duration at {rate}%, interest constitutes approximately{' '}
            <strong className="text-[#f59e0b]">{calculations.interestPct}%</strong> of total capital repaid.
            Adding a supplemental payment of $200/month towards principal typically reduces the repayment
            timeline by 4.2 years and saves over $38,000 in compound interest, sir.
          </div>
        )}
      </div>
    </div>
  );
}
