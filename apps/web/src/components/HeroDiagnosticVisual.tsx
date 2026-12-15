import { AlertCircle, CheckCircle2, MapPin, ScanSearch, ShieldCheck, Wrench } from 'lucide-react';

export function HeroDiagnosticVisual() {
  return (
    <div className="relative mx-auto w-full max-w-lg lg:max-w-none">
      {/* Subtle ambient backdrop */}
      <div
        className="absolute -inset-4 rounded-3xl bg-cyan-50/70 blur-2xl"
        aria-hidden="true"
      />

      <div className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
        {/* Window top bar */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
            <span className="ml-2 text-xs font-semibold text-slate-500">
              Visual Fault Workspace
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-50 px-2.5 py-1 text-[11px] font-semibold text-cyan-700 ring-1 ring-cyan-200/70">
            <span className="h-1.5 w-1.5 rounded-full bg-cyan-500" />
            Inspection Ready
          </span>
        </div>

        <div className="p-5 sm:p-6">
          {/* Simulated appliance schematic + visual target box */}
          <div className="relative rounded-xl border border-slate-200 bg-slate-900 p-4 text-white">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <ScanSearch className="h-3.5 w-3.5 text-cyan-400" />
                Front-Load Washer • Motor & Drain Assembly
              </span>
              <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-cyan-300">
                CODE: E24
              </span>
            </div>

            <div className="mt-4 grid grid-cols-12 items-center gap-4">
              {/* Crisp appliance vector diagram */}
              <div className="col-span-5 flex items-center justify-center rounded-lg bg-slate-800/80 p-3 ring-1 ring-white/10">
                <svg viewBox="0 0 120 120" className="h-24 w-24" fill="none" aria-hidden="true">
                  <rect
                    x="18"
                    y="12"
                    width="84"
                    height="96"
                    rx="10"
                    stroke="#94A3B8"
                    strokeWidth="2.5"
                    fill="#0F172A"
                  />
                  <line x1="18" y1="32" x2="102" y2="32" stroke="#334155" strokeWidth="2" />
                  <circle cx="32" cy="22" r="3.5" fill="#22D3EE" />
                  <rect x="68" y="19" width="22" height="6" rx="2" fill="#3B82F6" />
                  <circle cx="60" cy="64" r="23" stroke="#64748B" strokeWidth="2.5" />
                  <circle cx="60" cy="64" r="15" stroke="#22D3EE" strokeWidth="1.8" strokeDasharray="3 3" />
                  {/* Target bounding reticle on lower drain housing */}
                  <rect
                    x="72"
                    y="82"
                    width="24"
                    height="20"
                    rx="4"
                    stroke="#F59E0B"
                    strokeWidth="2"
                    fill="rgba(245, 158, 11, 0.14)"
                  />
                  <circle cx="84" cy="92" r="3" fill="#F59E0B" />
                </svg>
              </div>

              <div className="col-span-7 space-y-2.5">
                <div className="rounded-lg bg-slate-800/90 p-2.5 ring-1 ring-amber-400/30">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    Drain Pump Housing Flagged
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                    Probable debris obstruction or impeller stall detected in lower service bay.
                  </p>
                </div>

                <div className="rounded-lg bg-slate-800/70 p-2.5 ring-1 ring-emerald-400/20">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    Safety Pre-Check
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-300">
                    Disconnect AC mains &amp; close cold intake valve first.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom diagnostic summary cards */}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <Wrench className="h-4 w-4 text-brand-700" />
                Safe First Inspection
              </div>
              <ul className="mt-2 space-y-1.5 text-xs text-slate-600">
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  Clear lower coin-trap filter
                </li>
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  Check drain hose kink clearance
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-brand-100 bg-brand-50/50 p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-brand-900">
                <MapPin className="h-4 w-4 text-brand-700" />
                Verified Shop Match
              </div>
              <p className="mt-2 text-xs font-semibold text-slate-900">
                Apex Precision Appliance Care
              </p>
              <p className="mt-0.5 text-[11px] text-slate-600">
                1.4 km away • 4.9 rating • Available today
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
