import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, ShieldCheck } from 'lucide-react';
import { BRAND } from '@fixora/shared';
import { BrandLogo } from '@/components/BrandLogo';

interface AuthLayoutProps {
  title: string;
  subtitle: string;
  children: ReactNode;
}

export function AuthLayout({ title, subtitle, children }: AuthLayoutProps) {
  return (
    <div className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-12">
      {/* Left Brand Panel (Desktop) */}
      <aside className="hidden bg-slate-900 p-10 text-white lg:col-span-5 lg:flex lg:flex-col lg:justify-between xl:p-14">
        <div>
          <Link to="/" className="inline-block">
            <BrandLogo inverted showTagline size="lg" />
          </Link>

          <div className="mt-14 max-w-md">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-300 ring-1 ring-cyan-400/20">
              <ShieldCheck className="h-3.5 w-3.5" />
              Agentic Support Platform
            </span>
            <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-white">
              {BRAND.headline}
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-slate-300">
              {BRAND.description}
            </p>
          </div>
        </div>

        <div className="space-y-3 border-t border-slate-800 pt-6 text-sm text-slate-300">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-cyan-400" />
            <span>5-agent LangGraph triage, duplicate detection &amp; escalation</span>
          </div>
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-cyan-400" />
            <span>ChromaDB RAG troubleshooting backed by appliance manuals</span>
          </div>
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-cyan-400" />
            <span>Dedicated Customer, Admin &amp; Technician portals</span>
          </div>
        </div>
      </aside>

      {/* Right Auth Card Area */}
      <main className="flex min-h-screen flex-col justify-center px-4 py-10 sm:px-6 lg:col-span-7 lg:px-12">
        <div className="mx-auto w-full max-w-md">
          <div className="mb-6 flex items-center justify-between">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-brand-700"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Home
            </Link>
            <div className="lg:hidden">
              <BrandLogo size="sm" />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-card sm:p-8">
            <div className="mb-6">
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{title}</h1>
              <p className="mt-1.5 text-sm text-slate-600">{subtitle}</p>
            </div>
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
