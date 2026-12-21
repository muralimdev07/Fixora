import { Bot, CheckCircle2, Database, FileSearch, ShieldAlert, Ticket } from 'lucide-react';

export function HeroDiagnosticVisual() {
  return (
    <div className="relative mx-auto w-full max-w-lg lg:max-w-none">
      <div
        className="absolute -inset-4 rounded-3xl bg-cyan-50/70 blur-2xl"
        aria-hidden="true"
      />

      <div className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
            <span className="ml-2 text-xs font-semibold text-slate-500">
              LangGraph 5-Agent Pipeline
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200/70">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            ChromaDB + MySQL Live
          </span>
        </div>

        <div className="space-y-3 p-5 sm:p-6">
          <div className="rounded-xl border border-slate-200 bg-slate-900 p-4 text-white">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-semibold text-cyan-300">
                <Bot className="h-4 w-4" />
                Complaint Orchestration Flow
              </span>
              <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-200">
                Ticket Lifecycle
              </span>
            </div>

            <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
              <div className="rounded-lg bg-slate-800/80 p-3 ring-1 ring-white/10">
                <p className="text-[11px] font-bold uppercase tracking-wider text-cyan-300">
                  1. Understand &amp; Match
                </p>
                <p className="mt-1 text-xs text-slate-200">
                  Extracts appliance, brand, model, safety cues &amp; checks MySQL repeat history.
                </p>
              </div>
              <div className="rounded-lg bg-slate-800/80 p-3 ring-1 ring-white/10">
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                  2. Manual RAG &amp; Confirm
                </p>
                <p className="mt-1 text-xs text-slate-200">
                  Retrieves cited error-code manuals via ChromaDB and verifies resolution.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <FileSearch className="h-4 w-4 text-brand-700" />
                RAG Citations
              </div>
              <p className="mt-1 text-[11px] text-slate-600">
                Samsung, LG, Whirlpool, Bosch &amp; RO guides indexed
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <Ticket className="h-4 w-4 text-brand-700" />
                Ticket Tracking
              </div>
              <p className="mt-1 text-[11px] text-slate-600">
                Open, In Progress, Escalated &amp; Resolved states
              </p>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                <ShieldAlert className="h-4 w-4 text-amber-700" />
                Smart Escalation
              </div>
              <p className="mt-1 text-[11px] text-amber-800">
                Auto-flags repeat, overdue &amp; high-risk tickets
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
              <Database className="h-3.5 w-3.5 text-brand-700" />
              Customer + Admin Ops + Technician Portals
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Ready
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
