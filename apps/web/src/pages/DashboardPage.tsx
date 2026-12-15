import { useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BadgeCheck,
  History,
  LayoutDashboard,
  LogOut,
  MapPin,
  Plus,
  ShieldCheck,
  Sparkles,
  Star,
  UploadCloud,
  User as UserIcon,
  Wrench,
} from 'lucide-react';
import {
  SAMPLE_DIAGNOSES,
  SAMPLE_REPAIR_HISTORY,
  SAMPLE_REPAIR_SHOPS,
  type ChatAttachment,
  type FaultSeverity,
} from '@fixora/shared';
import { AiAssistantPanel } from '@/components/AiAssistantPanel';
import { BrandLogo } from '@/components/BrandLogo';
import { useAuth } from '@/context/AuthContext';

type DashboardTab = 'overview' | 'assistant' | 'shops' | 'history' | 'profile';

const SEVERITY_BADGE: Record<FaultSeverity, { label: string; classes: string }> = {
  low: {
    label: 'Low Risk',
    classes: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
  moderate: {
    label: 'Moderate',
    classes: 'bg-amber-50 text-amber-700 ring-amber-200',
  },
  critical: {
    label: 'Safety Priority',
    classes: 'bg-red-50 text-red-700 ring-red-200',
  },
};

export function DashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [pendingAttachment, setPendingAttachment] = useState<ChatAttachment | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);

  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const assistantRef = useRef<HTMLDivElement | null>(null);

  const customerName = user?.displayName || 'Customer';
  const initials = customerName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setLoggingOut(false);
    }
  };

  const handleStartNewDiagnosis = () => {
    setResetSignal((prev) => prev + 1);
    setActiveTab('assistant');
    setTimeout(() => {
      assistantRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const handleDropzoneUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const previewUrl = URL.createObjectURL(file);
    setPendingAttachment({
      id: `upload-${Date.now()}`,
      uri: previewUrl,
      name: file.name,
    });
    setActiveTab('assistant');
    e.target.value = '';
  };

  const navItems: Array<{ id: DashboardTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'assistant', label: 'AI Assistant', icon: Sparkles },
    { id: 'shops', label: 'Repair Shops', icon: MapPin },
    { id: 'history', label: 'History', icon: History },
    { id: 'profile', label: 'Profile', icon: UserIcon },
  ];

  return (
    <div className="min-h-screen bg-slate-50 pb-20 lg:flex lg:pb-0">
      {/* Desktop Sidebar */}
      <aside className="hidden border-r border-slate-200 bg-white lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between">
        <div>
          <div className="flex h-16 items-center border-b border-slate-100 px-5">
            <BrandLogo showTagline size="sm" />
          </div>

          <div className="p-4">
            <button
              type="button"
              onClick={handleStartNewDiagnosis}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800"
            >
              <Plus className="h-4 w-4" />
              Start New Diagnosis
            </button>

            <nav className="mt-5 space-y-1" aria-label="Dashboard Navigation">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-brand-50 font-semibold text-brand-700'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>

        {/* Sidebar Customer Profile & Logout */}
        <div className="border-t border-slate-100 p-4">
          <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-2.5">
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={customerName}
                className="h-9 w-9 rounded-lg object-cover"
              />
            ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-700 text-xs font-bold text-white">
                {initials || 'C'}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-slate-900">{customerName}</p>
              <p className="truncate text-[11px] text-slate-500">{user?.email}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="mt-2.5 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-red-50 hover:border-red-200 hover:text-red-700"
          >
            <LogOut className="h-3.5 w-3.5" />
            {loggingOut ? 'Signing out...' : 'Log out'}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1">
        {/* Top Mobile/Tablet Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 lg:hidden">
            <BrandLogo size="sm" />
          </div>

          <div className="hidden lg:block">
            <h1 className="text-base font-bold text-slate-900">
              Welcome back, {customerName}
            </h1>
            <p className="text-xs text-slate-500">
              Customer Diagnostic Workspace • Phase 1 Preview
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleStartNewDiagnosis}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-brand-800 lg:hidden"
            >
              <Plus className="h-3.5 w-3.5" />
              New Diagnosis
            </button>
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              aria-label="Log out"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
          {/* Welcome Banner (Mobile & Overview) */}
          {(activeTab === 'overview' || activeTab === 'assistant') && (
            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-brand-100 bg-white p-5 shadow-soft sm:flex-row sm:items-center sm:p-6">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-50 px-2.5 py-1 text-[11px] font-semibold text-cyan-700 ring-1 ring-cyan-200/80">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  FIXORA AI Customer Portal
                </span>
                <h2 className="mt-2 text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
                  Welcome, {customerName}
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Upload an appliance photo or chat with the AI Repair Assistant to begin a safe fault review.
                </p>
              </div>
              <button
                type="button"
                onClick={handleStartNewDiagnosis}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800"
              >
                <Plus className="h-4 w-4" />
                Start New Diagnosis
              </button>
            </div>
          )}

          {/* Upload Appliance Image + AI Assistant Grid */}
          {(activeTab === 'overview' || activeTab === 'assistant') && (
            <div ref={assistantRef} className="grid gap-6 lg:grid-cols-12">
              {/* Upload Appliance Image Section */}
              <div className="space-y-6 lg:col-span-4">
                <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-soft">
                  <h3 className="text-sm font-bold text-slate-900">Upload Appliance Image</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Attach a photo of the control panel error, worn part, or leak to stage it in the assistant.
                  </p>

                  <input
                    ref={uploadInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleDropzoneUpload}
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={() => uploadInputRef.current?.click()}
                    className="mt-4 flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/70 px-4 py-7 text-center transition-colors hover:border-brand-400 hover:bg-brand-50/40"
                  >
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                      <UploadCloud className="h-5 w-5" />
                    </div>
                    <p className="mt-3 text-xs font-semibold text-slate-800">
                      Click to upload appliance image
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      PNG, JPG or WEBP • Staged in Assistant UI
                    </p>
                  </button>
                </section>

                {/* Safety Notice Card */}
                <section className="rounded-2xl border border-amber-200/80 bg-amber-50/60 p-4">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div>
                      <h4 className="text-xs font-bold text-amber-900">Safety First Reminder</h4>
                      <p className="mt-1 text-xs leading-relaxed text-amber-800">
                        Always disconnect mains power and shut off gas or water valves before inspecting internal components.
                      </p>
                    </div>
                  </div>
                </section>
              </div>

              {/* AI Repair Assistant ChatGPT-style interface */}
              <div className="lg:col-span-8">
                <AiAssistantPanel
                  pendingAttachment={pendingAttachment}
                  onClearPendingAttachment={() => setPendingAttachment(null)}
                  onAttachImage={(attachment) => setPendingAttachment(attachment)}
                  resetSignal={resetSignal}
                />
              </div>
            </div>
          )}

          {/* Recent Diagnosis Section (Sample UI only) */}
          {activeTab === 'overview' && (
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-soft sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Recent Diagnosis</h3>
                  <p className="text-xs text-slate-500">
                    Sample UI preview of structured fault summaries
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                  Sample Data
                </span>
              </div>

              <div className="mt-4 grid gap-4 md:grid-cols-3">
                {SAMPLE_DIAGNOSES.map((diag) => {
                  const badge = SEVERITY_BADGE[diag.severity];
                  return (
                    <article
                      key={diag.id}
                      className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50/50 p-4"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-brand-700">
                            {diag.category}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${badge.classes}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <h4 className="mt-2 text-sm font-bold text-slate-900">
                          {diag.applianceName}
                        </h4>
                        <p className="mt-1 text-xs text-slate-600">{diag.symptomSummary}</p>
                        <p className="mt-2 text-xs text-slate-500">
                          <strong className="text-slate-700">Likely cause:</strong>{' '}
                          {diag.probableCause}
                        </p>
                      </div>
                      <div className="mt-4 flex items-center justify-between border-t border-slate-200/70 pt-3 text-[11px] text-slate-500">
                        <span>{diag.dateLabel}</span>
                        <span className="font-semibold text-slate-700">{diag.status}</span>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* Find Nearby Repair Shops Section (Sample UI only) */}
          {(activeTab === 'overview' || activeTab === 'shops') && (
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-soft sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Find Nearby Repair Shops
                  </h3>
                  <p className="text-xs text-slate-500">
                    Sample UI preview of verified local repair professionals
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                  Sample Data
                </span>
              </div>

              <div className="mt-4 grid gap-4 md:grid-cols-3">
                {SAMPLE_REPAIR_SHOPS.map((shop) => (
                  <article
                    key={shop.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Wrench className="h-4 w-4 text-brand-700" />
                          <h4 className="text-sm font-bold text-slate-900">{shop.name}</h4>
                        </div>
                        {shop.verified && (
                          <BadgeCheck
                            className="h-4 w-4 shrink-0 text-cyan-600"
                            aria-label="Verified Shop"
                          />
                        )}
                      </div>
                      <p className="mt-1.5 text-xs font-medium text-slate-600">
                        {shop.specialty}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">{shop.address}</p>
                    </div>

                    <div className="mt-4 border-t border-slate-100 pt-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                          {shop.rating} ({shop.reviewCount})
                        </span>
                        <span className="text-slate-500">{shop.distance}</span>
                      </div>
                      <p className="mt-1.5 text-[11px] font-semibold text-emerald-700">
                        {shop.availability}
                      </p>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* Repair History Section (Sample UI only) */}
          {(activeTab === 'overview' || activeTab === 'history') && (
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-soft sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Repair History</h3>
                  <p className="text-xs text-slate-500">
                    Sample UI preview of past appliance diagnostics and outcomes
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                  Sample Data
                </span>
              </div>

              <div className="mt-4 divide-y divide-slate-100">
                {SAMPLE_REPAIR_HISTORY.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-center"
                  >
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">{entry.appliance}</h4>
                      <p className="text-xs text-slate-600">
                        {entry.issue} — <span className="text-slate-500">{entry.actionTaken}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      <span className="text-slate-500">{entry.date}</span>
                      <span className="rounded-full bg-brand-50 px-2.5 py-1 font-semibold text-brand-700">
                        {entry.outcome}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Customer Profile Section */}
          {activeTab === 'profile' && (
            <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-soft">
              <h3 className="text-base font-bold text-slate-900">Customer Profile</h3>
              <p className="mt-1 text-xs text-slate-500">
                Manage your authenticated FIXORA AI customer account.
              </p>

              <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-4">
                  {user?.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={customerName}
                      className="h-14 w-14 rounded-2xl object-cover ring-1 ring-slate-200"
                    />
                  ) : (
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-700 text-lg font-bold text-white">
                      {initials || 'C'}
                    </div>
                  )}
                  <div>
                    <p className="text-base font-bold text-slate-900">{customerName}</p>
                    <p className="text-sm text-slate-600">{user?.email}</p>
                    <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-cyan-50 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-700">
                      Sign-in Provider: {user?.providerId}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={loggingOut}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100"
                >
                  <LogOut className="h-4 w-4" />
                  {loggingOut ? 'Signing out...' : 'Sign out of FIXORA AI'}
                </button>
              </div>
            </section>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile Dashboard Navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white/95 backdrop-blur lg:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center py-2.5 text-[11px] font-medium ${
                isActive ? 'text-brand-700 font-semibold' : 'text-slate-500'
              }`}
            >
              <Icon className="mb-1 h-4 w-4" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
