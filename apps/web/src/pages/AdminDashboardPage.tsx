import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BookPlus,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  RESOLVEAI_APPLIANCES,
  RESOLVEAI_BRANDS,
  formatCompactAgentTrace,
  type AdminDashboardMetrics,
  type ComplaintRecord,
  type ComplaintStatus,
} from '@fixora/shared';
import { PortalLayout } from '@/components/PortalLayout';
import { useAuth } from '@/context/AuthContext';
import { webApi, type KnowledgeDocumentRecord } from '@/lib/api';

type AdminTab = 'complaints' | 'knowledge';

const STATUS_BADGE: Record<ComplaintStatus, string> = {
  Open: 'bg-blue-50 text-blue-700 ring-blue-200',
  Assigned: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  'In Progress': 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  'Awaiting Customer Confirmation': 'bg-sky-50 text-sky-700 ring-sky-200',
  Escalated: 'bg-amber-50 text-amber-800 ring-amber-200',
  Resolved: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  Closed: 'bg-slate-100 text-slate-700 ring-slate-300',
};

export function AdminDashboardPage() {
  const { user, token } = useAuth();
  const role = (user?.role || 'customer').toLowerCase();
  const isAdmin = role === 'admin' || role === 'shop_owner';

  const [activeTab, setActiveTab] = useState<AdminTab>('complaints');
  const [metrics, setMetrics] = useState<AdminDashboardMetrics | null>(null);
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [knowledgeDocs, setKnowledgeDocs] = useState<KnowledgeDocumentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [applianceFilter, setApplianceFilter] = useState('');
  const [repeatedOnly, setRepeatedOnly] = useState(false);
  const [overdueOnly, setOverdueOnly] = useState(false);

  // Selected complaint update state
  const [selectedTicket, setSelectedTicket] = useState<ComplaintRecord | null>(null);
  const [nextStatus, setNextStatus] = useState<ComplaintStatus>('In Progress');
  const [adminNote, setAdminNote] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [scanningOverdue, setScanningOverdue] = useState(false);

  // Knowledge base ingestion form
  const [kbTitle, setKbTitle] = useState('');
  const [kbAppliance, setKbAppliance] = useState('washing_machine');
  const [kbBrand, setKbBrand] = useState('Samsung');
  const [kbModel, setKbModel] = useState('');
  const [kbCategory, setKbCategory] = useState('troubleshooting');
  const [kbSource, setKbSource] = useState('TechCare AI Manufacturer Service Bulletin');
  const [kbContent, setKbContent] = useState('');
  const [ingesting, setIngesting] = useState(false);

  const loadData = useCallback(async () => {
    if (!token || !isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [overviewRes, listRes, kbRes] = await Promise.all([
        webApi.getAdminOverview(token),
        webApi.listAdminComplaints(token, {
          status: statusFilter,
          priority: priorityFilter,
          applianceType: applianceFilter,
          repeatedOnly,
          overdueOnly,
          search,
        }),
        webApi.listKnowledgeDocs(token).catch(() => ({ documents: [] })),
      ]);
      setMetrics(overviewRes.metrics);
      setComplaints(listRes.complaints);
      setKnowledgeDocs(kbRes.documents);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Admin Dashboard.');
    } finally {
      setLoading(false);
    }
  }, [
    token,
    isAdmin,
    statusFilter,
    priorityFilter,
    applianceFilter,
    repeatedOnly,
    overdueOnly,
    search,
  ]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSelectTicket = async (ticket: ComplaintRecord) => {
    setSelectedTicket(ticket);
    setNextStatus(ticket.status);
    setAdminNote('');
    if (!token) return;
    try {
      const detail = await webApi.getComplaint(token, ticket.id);
      setSelectedTicket(detail.complaint);
    } catch {
      // Keep summary ticket loaded if detail fetch fails transiently
    }
  };

  const handleUpdateStatus = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !selectedTicket) return;
    setUpdatingStatus(true);
    setError(null);
    setBanner(null);
    try {
      const res = await webApi.updateAdminComplaintStatus(
        token,
        selectedTicket.id,
        nextStatus,
        adminNote
      );
      setBanner(res.message);
      setSelectedTicket(res.complaint);
      setAdminNote('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update ticket status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleOverdueScan = async () => {
    if (!token) return;
    setScanningOverdue(true);
    setError(null);
    setBanner(null);
    try {
      const res = await webApi.triggerOverdueScan(token);
      setBanner(res.message);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Overdue scan failed.');
    } finally {
      setScanningOverdue(false);
    }
  };

  const handleIngestDocument = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setIngesting(true);
    setError(null);
    setBanner(null);
    try {
      const res = await webApi.ingestKnowledgeDoc(token, {
        title: kbTitle,
        applianceType: kbAppliance,
        brand: kbBrand,
        model: kbModel,
        category: kbCategory,
        sourceAttribution: kbSource,
        content: kbContent,
      });
      setBanner(res.message);
      setKbTitle('');
      setKbModel('');
      setKbContent('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Knowledge ingestion failed.');
    } finally {
      setIngesting(false);
    }
  };

  if (!isAdmin) {
    return (
      <PortalLayout
        title="Admin Operations Dashboard"
        subtitle="Restricted to TechCare AI Admin Operations accounts."
      >
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          <p className="font-bold">Admin role required</p>
          <p className="mt-1 text-xs">
            Your signed-in account has role <strong>{role}</strong>. Sign in with an admin account to access complaint escalation operations and knowledge base management.
          </p>
          <Link
            to="/dashboard"
            className="mt-4 inline-flex rounded-xl bg-brand-700 px-4 py-2 text-xs font-semibold text-white"
          >
            Return to Customer Portal
          </Link>
        </div>
      </PortalLayout>
    );
  }

  return (
    <PortalLayout
      title="Admin / Business Operations Dashboard"
      subtitle="Monitor complaint volumes, repeated customer issues, SLA-overdue escalations, ticket status transitions, and ChromaDB product manuals."
    >
      {/* Tab Switcher + SLA Scan */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('complaints')}
            className={`rounded-xl px-4 py-2 text-xs font-semibold ${
              activeTab === 'complaints'
                ? 'bg-brand-700 text-white shadow-sm'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Complaints &amp; Escalations
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('knowledge')}
            className={`rounded-xl px-4 py-2 text-xs font-semibold ${
              activeTab === 'knowledge'
                ? 'bg-brand-700 text-white shadow-sm'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            RAG Knowledge Base ({knowledgeDocs.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={scanningOverdue}
            onClick={handleOverdueScan}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
          >
            {scanningOverdue ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Clock className="h-3.5 w-3.5" />
            )}
            Run Agent 5 Overdue Escalation Scan
          </button>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs font-medium text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {banner && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{banner}</span>
        </div>
      )}

      {/* Metrics Grid */}
      {metrics && (
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-soft">
            <p className="text-[11px] font-semibold text-slate-500">Total Complaints</p>
            <p className="mt-1 text-2xl font-extrabold text-slate-900">
              {metrics.totalComplaints}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-soft">
            <p className="text-[11px] font-semibold text-blue-700">Open / In Progress</p>
            <p className="mt-1 text-2xl font-extrabold text-blue-900">
              {metrics.openCount + metrics.inProgressCount}
            </p>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4 shadow-soft">
            <p className="text-[11px] font-semibold text-amber-800">Escalated</p>
            <p className="mt-1 text-2xl font-extrabold text-amber-900">
              {metrics.escalatedCount}
            </p>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-soft">
            <p className="text-[11px] font-semibold text-emerald-700">Resolved</p>
            <p className="mt-1 text-2xl font-extrabold text-emerald-900">
              {metrics.resolvedCount}
            </p>
          </div>
          <div className="rounded-2xl border border-purple-200 bg-purple-50/40 p-4 shadow-soft">
            <p className="text-[11px] font-semibold text-purple-700">Repeated Issues</p>
            <p className="mt-1 text-2xl font-extrabold text-purple-900">
              {metrics.repeatComplaintCount}
            </p>
          </div>
          <div className="rounded-2xl border border-red-200 bg-red-50/40 p-4 shadow-soft">
            <p className="text-[11px] font-semibold text-red-700">Overdue Unresolved</p>
            <p className="mt-1 text-2xl font-extrabold text-red-900">
              {metrics.overdueCount}
            </p>
          </div>
        </div>
      )}

      {activeTab === 'complaints' ? (
        <>
          {/* Category & Priority Distribution */}
          {metrics && (
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-soft">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Top Complaint Categories
                </h3>
                {metrics.byCategory.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-500">No complaints recorded yet.</p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {metrics.byCategory.slice(0, 6).map((item) => (
                      <div key={item.category} className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700">{item.category}</span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-bold text-slate-900">
                          {item.count}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-soft">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Appliance Breakdown
                </h3>
                {metrics.byAppliance.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-500">No appliance tickets recorded yet.</p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {metrics.byAppliance.slice(0, 6).map((item) => (
                      <div key={item.applianceType} className="flex items-center justify-between text-xs">
                        <span className="font-medium capitalize text-slate-700">
                          {item.applianceType.replace(/_/g, ' ')}
                        </span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-bold text-slate-900">
                          {item.count}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Filter Bar */}
          <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-soft">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="relative lg:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search ticket code, customer, brand, or issue..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              >
                <option value="">All Statuses</option>
                <option value="Open">Open</option>
                <option value="Assigned">Assigned</option>
                <option value="In Progress">In Progress</option>
                <option value="Awaiting Customer Confirmation">Awaiting Customer Confirmation</option>
                <option value="Escalated">Escalated</option>
                <option value="Resolved">Resolved</option>
                <option value="Closed">Closed</option>
              </select>

              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              >
                <option value="">All Priorities</option>
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>

              <select
                value={applianceFilter}
                onChange={(e) => setApplianceFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              >
                <option value="">All Appliances</option>
                {RESOLVEAI_APPLIANCES.map((app) => (
                  <option key={app.id} value={app.id}>
                    {app.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-3 flex flex-wrap gap-4 text-xs font-medium text-slate-700">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={repeatedOnly}
                  onChange={(e) => setRepeatedOnly(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-brand-700"
                />
                Repeated complaints only
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={overdueOnly}
                  onChange={(e) => setOverdueOnly(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-brand-700"
                />
                Overdue unresolved only
              </label>
            </div>
          </div>

          {/* Ticket Table + Inspector */}
          <div className="mt-6 grid gap-6 lg:grid-cols-12">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft lg:col-span-7">
              <h3 className="text-sm font-bold text-slate-900">
                Complaint Queue ({complaints.length})
              </h3>
              {loading ? (
                <div className="flex items-center justify-center py-10 text-xs text-slate-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading tickets...
                </div>
              ) : complaints.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  No complaints match the current filter.
                </p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {complaints.map((ticket) => (
                    <button
                      key={ticket.id}
                      type="button"
                      onClick={() => handleSelectTicket(ticket)}
                      className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                        selectedTicket?.id === ticket.id
                          ? 'border-brand-600 bg-brand-50/40'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-brand-800">
                          {ticket.ticketCode}
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ticket.repeatCount >= 2 && (
                            <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-bold text-purple-800">
                              Repeat ×{ticket.repeatCount}
                            </span>
                          )}
                          {ticket.isOverdue && (
                            <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                              OVERDUE
                            </span>
                          )}
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${
                              STATUS_BADGE[ticket.status]
                            }`}
                          >
                            {ticket.status}
                          </span>
                        </div>
                      </div>
                      <p className="mt-1 text-xs font-bold text-slate-900">
                        {ticket.customerName || `User #${ticket.userId}`} • {ticket.brand}{' '}
                        {ticket.applianceType.replace(/_/g, ' ')}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-600">
                        {ticket.issueSummary}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft lg:col-span-5">
              {!selectedTicket ? (
                <div className="flex min-h-[280px] flex-col items-center justify-center text-center text-xs text-slate-500">
                  <ShieldAlert className="h-8 w-8 text-slate-400" />
                  <p className="mt-2 font-semibold text-slate-700">
                    Select any complaint to inspect &amp; update status
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div>
                    <p className="font-mono text-xs font-bold text-brand-800">
                      {selectedTicket.ticketCode}
                    </p>
                    <h4 className="mt-1 text-base font-bold text-slate-900">
                      {selectedTicket.issueSummary}
                    </h4>
                    <p className="mt-1 text-xs text-slate-600">
                      Customer: {selectedTicket.customerName} ({selectedTicket.customerEmail})
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Filed: {new Date(selectedTicket.createdAt).toLocaleString()}
                      {selectedTicket.resolvedAt
                        ? ` • Resolved: ${new Date(selectedTicket.resolvedAt).toLocaleString()}`
                        : ''}
                    </p>
                    {selectedTicket.parentTicketCode && (
                      <p className="mt-1.5 rounded-lg border border-purple-200 bg-purple-50 p-2 text-[11px] text-purple-900">
                        <strong>Linked Parent Ticket:</strong> {selectedTicket.parentTicketCode} —{' '}
                        {selectedTicket.parentSolutionSummary ||
                          selectedTicket.parentIssueSummary ||
                          'No recorded prior solution'}
                      </p>
                    )}
                    {selectedTicket.latestBooking?.technicianNotes && (
                      <p className="mt-1.5 rounded-lg border border-teal-200 bg-teal-50 p-2 text-[11px] text-teal-900">
                        <strong>Technician Remarks ({selectedTicket.latestBooking.status}):</strong>{' '}
                        {selectedTicket.latestBooking.technicianNotes}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-semibold">
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                        Escalation: {selectedTicket.escalationStatus || 'none'}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                        Confirmation: {selectedTicket.customerConfirmationStatus || 'not_requested'}
                      </span>
                      {selectedTicket.assignedQueue && (
                        <span className="rounded bg-brand-50 px-2 py-0.5 text-brand-800">
                          Queue: {selectedTicket.assignedQueue}
                        </span>
                      )}
                      {selectedTicket.technicianAssignmentStatus && (
                        <span className="rounded bg-teal-50 px-2 py-0.5 text-teal-800">
                          Tech: {selectedTicket.technicianAssignmentStatus}
                        </span>
                      )}
                      {selectedTicket.diagnosisConfidence && (
                        <span className="rounded bg-sky-50 px-2 py-0.5 text-sky-800">
                          Confidence: {selectedTicket.diagnosisConfidence}
                        </span>
                      )}
                    </div>
                    {selectedTicket.escalatedReason && (
                      <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                        Escalation trigger: {selectedTicket.escalatedReason}
                      </p>
                    )}
                  </div>

                  {selectedTicket.agentTrace?.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <p className="text-[11px] font-bold uppercase text-slate-600">
                        5-Agent Execution Trace &amp; Inspector
                      </p>
                      <ul className="mt-2 space-y-2 text-[11px] text-slate-700">
                        {formatCompactAgentTrace(selectedTicket.agentTrace).map((step, i) => (
                          <li key={i} className="rounded-lg bg-white p-2.5 ring-1 ring-slate-200/80 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <strong className="text-slate-900">{step.title}</strong>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  step.tone === 'escalated'
                                    ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                                    : step.tone === 'repeat'
                                      ? 'bg-purple-50 text-purple-800 ring-1 ring-purple-200'
                                      : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                                }`}
                              >
                                {step.statusLabel}
                              </span>
                            </div>
                            <p className="text-slate-600">{step.explanation}</p>
                            <p className="font-mono text-[10px] font-semibold text-brand-800">
                              Result: {step.result}
                            </p>
                            <details className="pt-1 text-[10.5px] text-slate-600">
                              <summary className="cursor-pointer font-semibold text-brand-700">
                                Technical Inspector (Evidence &amp; Handoff)
                              </summary>
                              <div className="mt-1.5 space-y-1 border-t border-slate-100 pt-1.5">
                                <p><strong>Responsibility:</strong> {step.responsibility}</p>
                                <p><strong>Operation:</strong> {step.operation}</p>
                                <p><strong>Evidence:</strong> {step.evidence}</p>
                                <p><strong>Decision:</strong> {step.decision}</p>
                                <p><strong>Output to Next Agent:</strong> {step.outputToNextAgent}</p>
                              </div>
                            </details>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {selectedTicket.messages && selectedTicket.messages.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <p className="text-[11px] font-bold uppercase text-slate-600">
                        Ticket History ({selectedTicket.messages.length} entries)
                      </p>
                      <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto pr-1 text-[11px]">
                        {selectedTicket.messages.map((m) => (
                          <div key={m.id} className="rounded-lg bg-white p-2 ring-1 ring-slate-200/70">
                            <p className="font-bold text-slate-800">
                              {m.agentName || m.senderType}
                            </p>
                            <p className="mt-0.5 text-slate-600">{m.messageText}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <form onSubmit={handleUpdateStatus} className="space-y-3 border-t border-slate-100 pt-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Update Ticket Status
                      </label>
                      <select
                        value={nextStatus}
                        onChange={(e) => setNextStatus(e.target.value as ComplaintStatus)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
                      >
                        <option value="Open">Open</option>
                        <option value="Assigned">Assigned</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Awaiting Customer Confirmation">Awaiting Customer Confirmation</option>
                        <option value="Escalated">Escalated</option>
                        <option value="Resolved">Resolved</option>
                        <option value="Closed">Closed</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Admin Note / Resolution Remark
                      </label>
                      <textarea
                        rows={3}
                        value={adminNote}
                        onChange={(e) => setAdminNote(e.target.value)}
                        placeholder="Record escalation instruction, technician note, or resolution outcome..."
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={updatingStatus}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
                    >
                      {updatingStatus && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      Save Ticket Update
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>
        </>
      ) : (
        /* Knowledge Base Management Tab */
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleIngestDocument}
            className="space-y-3.5 rounded-2xl border border-slate-200 bg-white p-5 shadow-soft lg:col-span-5"
          >
            <div className="flex items-center gap-2">
              <BookPlus className="h-4 w-4 text-brand-700" />
              <h3 className="text-sm font-bold text-slate-900">
                Add Authorized Manual / Guide to ChromaDB
              </h3>
            </div>

            <input
              type="text"
              required
              value={kbTitle}
              onChange={(e) => setKbTitle(e.target.value)}
              placeholder="Document title (e.g. LG Microwave Error Codes)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />

            <div className="grid grid-cols-2 gap-3">
              <select
                value={kbAppliance}
                onChange={(e) => setKbAppliance(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              >
                {RESOLVEAI_APPLIANCES.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
              <select
                value={kbBrand}
                onChange={(e) => setKbBrand(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              >
                {RESOLVEAI_BRANDS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={kbModel}
                onChange={(e) => setKbModel(e.target.value)}
                placeholder="Model series (optional)"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              />
              <select
                value={kbCategory}
                onChange={(e) => setKbCategory(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              >
                <option value="troubleshooting">Troubleshooting</option>
                <option value="error_code">Error Codes</option>
                <option value="manual">User Manual</option>
                <option value="maintenance">Maintenance</option>
                <option value="warranty">Warranty Policy</option>
              </select>
            </div>

            <input
              type="text"
              value={kbSource}
              onChange={(e) => setKbSource(e.target.value)}
              placeholder="Source attribution"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />

            <textarea
              required
              rows={6}
              value={kbContent}
              onChange={(e) => setKbContent(e.target.value)}
              placeholder="Paste verified error codes, safe customer steps, or warranty policy text..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
            />

            <button
              type="submit"
              disabled={ingesting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
            >
              {ingesting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              Chunk, Embed &amp; Index into ChromaDB
            </button>
          </form>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft lg:col-span-7">
            <h3 className="text-sm font-bold text-slate-900">
              Indexed Documentation Registry ({knowledgeDocs.length})
            </h3>
            {knowledgeDocs.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">
                Seeded documents appear here once the Python AI service has completed startup seeding.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {knowledgeDocs.map((doc) => (
                  <div
                    key={doc.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold text-slate-900">{doc.title}</p>
                      <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-bold text-brand-700 ring-1 ring-slate-200">
                        {doc.brand} • {doc.applianceType} • {doc.chunkCount} chunks
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Category: {doc.category} | Attribution: {doc.sourceAttribution}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </PortalLayout>
  );
}
