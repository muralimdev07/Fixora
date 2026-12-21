import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileSearch,
  ImagePlus,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Ticket,
  Wrench,
  X,
} from 'lucide-react';
import {
  QUICK_DIAGNOSIS_PROMPTS,
  RESOLVEAI_APPLIANCES,
  RESOLVEAI_BRANDS,
  type ComplaintMessageItem,
  type ComplaintRecord,
  type ComplaintStatus,
  type TechnicianBookingRecord,
  type TechnicianProfileRecord,
} from '@fixora/shared';
import { PortalLayout } from '@/components/PortalLayout';
import { useAuth } from '@/context/AuthContext';
import { webApi, type ComplaintSubmissionResponse } from '@/lib/api';

const STATUS_BADGE: Record<ComplaintStatus, string> = {
  Open: 'bg-blue-50 text-blue-700 ring-blue-200',
  'In Progress': 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  Escalated: 'bg-amber-50 text-amber-800 ring-amber-200',
  Resolved: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
};

const PRIORITY_BADGE: Record<string, string> = {
  low: 'bg-slate-100 text-slate-700',
  medium: 'bg-sky-50 text-sky-700',
  high: 'bg-orange-50 text-orange-700',
  critical: 'bg-red-50 text-red-700',
};

function formatDateTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString();
}

function getApplianceLabel(type: string): string {
  return (
    RESOLVEAI_APPLIANCES.find((a) => a.id === type)?.label ||
    type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

export function DashboardPage() {
  const { token, user } = useAuth();

  // Complaint list & active ticket detail state
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [bookings, setBookings] = useState<TechnicianBookingRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // New complaint form state
  const [applianceType, setApplianceType] = useState<string>('washing_machine');
  const [brand, setBrand] = useState<string>('Samsung');
  const [model, setModel] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitBanner, setSubmitBanner] = useState<string | null>(null);

  // Selected ticket inspection state
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedComplaint, setSelectedComplaint] = useState<ComplaintRecord | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [lastAiSummary, setLastAiSummary] =
    useState<ComplaintSubmissionResponse['aiSummary'] | null>(null);
  const [showAgentTrace, setShowAgentTrace] = useState(true);

  // Follow-up & resolution confirmation state
  const [followupText, setFollowupText] = useState('');
  const [sendingFollowup, setSendingFollowup] = useState(false);
  const [confirmFeedback, setConfirmFeedback] = useState('');
  const [confirmingResolution, setConfirmingResolution] = useState(false);

  // Secondary Technician Booking drawer state
  const [showBookingBox, setShowBookingBox] = useState(false);
  const [technicians, setTechnicians] = useState<TechnicianProfileRecord[]>([]);
  const [selectedTechId, setSelectedTechId] = useState<number | ''>('');
  const [preferredDate, setPreferredDate] = useState('');
  const [bookingNotes, setBookingNotes] = useState('');
  const [creatingBooking, setCreatingBooking] = useState(false);
  const [bookingSuccess, setBookingSuccess] = useState<string | null>(null);

  const loadComplaintsAndBookings = useCallback(async () => {
    if (!token) return;
    setLoadingList(true);
    setListError(null);
    try {
      const [compRes, bookRes] = await Promise.all([
        webApi.listComplaints(token),
        webApi.listBookings(token).catch(() => ({ bookings: [] })),
      ]);
      setComplaints(compRes.complaints);
      setBookings(bookRes.bookings);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Unable to load complaints.');
    } finally {
      setLoadingList(false);
    }
  }, [token]);

  const loadComplaintDetail = useCallback(
    async (complaintId: number) => {
      if (!token) return;
      setLoadingDetail(true);
      try {
        const res = await webApi.getComplaint(token, complaintId);
        setSelectedComplaint(res.complaint);
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : 'Failed to load ticket details.');
      } finally {
        setLoadingDetail(false);
      }
    },
    [token]
  );

  useEffect(() => {
    loadComplaintsAndBookings();
  }, [loadComplaintsAndBookings]);

  useEffect(() => {
    if (selectedId) {
      loadComplaintDetail(selectedId);
    }
  }, [selectedId, loadComplaintDetail]);

  const handleImageChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (imagePreviewUrl) {
      URL.revokeObjectURL(imagePreviewUrl);
    }
    setImageFile(file);
    setImagePreviewUrl(URL.createObjectURL(file));
    e.target.value = '';
  };

  const clearImage = () => {
    if (imagePreviewUrl) {
      URL.revokeObjectURL(imagePreviewUrl);
    }
    setImageFile(null);
    setImagePreviewUrl(null);
  };

  const handleSubmitComplaint = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSubmitError(null);
    setSubmitBanner(null);

    if (description.trim().length < 5) {
      setSubmitError('Please describe the appliance problem (at least 5 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await webApi.submitComplaint(token, {
        applianceType,
        brand,
        model,
        description: description.trim(),
        imageFile,
      });
      setSubmitBanner(res.message);
      setLastAiSummary(res.aiSummary);
      setSelectedId(res.ticket.id);
      setSelectedComplaint({
        ...res.ticket,
        messages: res.messages,
      });
      setDescription('');
      clearImage();
      await loadComplaintsAndBookings();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Complaint submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFollowupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !selectedComplaint || followupText.trim().length < 3) return;
    setSendingFollowup(true);
    setSubmitError(null);
    try {
      const res = await webApi.sendComplaintFollowup(
        token,
        selectedComplaint.id,
        followupText.trim()
      );
      setFollowupText('');
      setLastAiSummary(res.aiSummary);
      setSelectedComplaint({
        ...res.ticket,
        messages: res.messages,
      });
      setSubmitBanner(res.message);
      await loadComplaintsAndBookings();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Follow-up update failed.');
    } finally {
      setSendingFollowup(false);
    }
  };

  const handleConfirmResolution = async (resolved: boolean) => {
    if (!token || !selectedComplaint) return;
    setConfirmingResolution(true);
    setSubmitError(null);
    try {
      const res = await webApi.confirmResolution(
        token,
        selectedComplaint.id,
        resolved,
        confirmFeedback.trim()
      );
      setSelectedComplaint(res.complaint);
      setSubmitBanner(res.message);
      setConfirmFeedback('');
      await loadComplaintsAndBookings();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not update confirmation.');
    } finally {
      setConfirmingResolution(false);
    }
  };

  const openTechnicianBooking = async () => {
    if (!token || !selectedComplaint) return;
    setShowBookingBox((prev) => !prev);
    setBookingSuccess(null);
    try {
      const res = await webApi.listTechnicians(
        token,
        selectedComplaint.applianceType,
        selectedComplaint.brand
      );
      setTechnicians(res.technicians);
      if (res.technicians.length > 0) {
        setSelectedTechId(res.technicians[0].userId);
      }
    } catch {
      setTechnicians([]);
    }
  };

  const handleBookTechnician = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !selectedComplaint || !selectedTechId) return;
    setCreatingBooking(true);
    setSubmitError(null);
    try {
      const res = await webApi.createBooking(token, {
        complaintId: selectedComplaint.id,
        technicianUserId: Number(selectedTechId),
        preferredDate,
        customerNotes: bookingNotes,
      });
      setBookingSuccess(res.message);
      setPreferredDate('');
      setBookingNotes('');
      await loadComplaintDetail(selectedComplaint.id);
      await loadComplaintsAndBookings();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Technician booking failed.');
    } finally {
      setCreatingBooking(false);
    }
  };

  const filteredComplaints = complaints.filter((c) =>
    statusFilter === 'ALL' ? true : c.status === statusFilter
  );

  const openCount = complaints.filter((c) => c.status === 'Open' || c.status === 'In Progress').length;
  const escalatedCount = complaints.filter((c) => c.status === 'Escalated').length;
  const resolvedCount = complaints.filter((c) => c.status === 'Resolved').length;

  return (
    <PortalLayout
      title={`Customer Support Workspace — ${user?.displayName || 'Customer'}`}
      subtitle="Submit appliance complaints, run our 5-agent LangGraph + ChromaDB troubleshooting workflow, track active tickets, and confirm resolution."
    >
      {/* Live KPI Row */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-soft">
          <p className="text-xs font-semibold text-slate-500">Total Tickets</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">{complaints.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-soft">
          <p className="text-xs font-semibold text-cyan-700">Open / In Progress</p>
          <p className="mt-1 text-2xl font-extrabold text-cyan-900">{openCount}</p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4 shadow-soft">
          <p className="text-xs font-semibold text-amber-800">Escalated</p>
          <p className="mt-1 text-2xl font-extrabold text-amber-900">{escalatedCount}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-soft">
          <p className="text-xs font-semibold text-emerald-700">Confirmed Resolved</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-900">{resolvedCount}</p>
        </div>
      </div>

      {submitError && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-medium text-red-700"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{submitError}</span>
        </div>
      )}

      {submitBanner && (
        <div
          role="status"
          className="mt-5 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-medium text-emerald-800"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{submitBanner}</span>
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        {/* Left: Submit New Complaint + Active Tickets List */}
        <div className="space-y-6 lg:col-span-5">
          {/* Complaint Submission Form */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Submit Query or Complaint
                </h2>
                <p className="text-xs text-slate-500">
                  Analyzed by 5 LangGraph agents with manual RAG &amp; duplicate detection.
                </p>
              </div>
              <Sparkles className="h-5 w-5 text-brand-700" />
            </div>

            <form onSubmit={handleSubmitComplaint} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Appliance Type
                  </label>
                  <select
                    value={applianceType}
                    onChange={(e) => setApplianceType(e.target.value)}
                    disabled={submitting}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-medium text-slate-900 focus:border-brand-600 focus:bg-white focus:outline-none"
                  >
                    {RESOLVEAI_APPLIANCES.map((app) => (
                      <option key={app.id} value={app.id}>
                        {app.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">Brand</label>
                  <select
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    disabled={submitting}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-medium text-slate-900 focus:border-brand-600 focus:bg-white focus:outline-none"
                  >
                    {RESOLVEAI_BRANDS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Model Name / Number <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <input
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  disabled={submitting}
                  placeholder="e.g. WW70T502DAN, SilencePlus, Dual Inverter"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Describe Your Issue or Error Code
                </label>
                <textarea
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={submitting}
                  placeholder="Describe symptoms, error codes on display (e.g. 5C, E24, CH05), or safety concerns..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:bg-white focus:outline-none"
                />
              </div>

              {/* Quick prompt helpers */}
              <div className="flex flex-wrap gap-1.5">
                {QUICK_DIAGNOSIS_PROMPTS.map((qPrompt, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setDescription(qPrompt)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800"
                  >
                    + Example {i + 1}
                  </button>
                ))}
              </div>

              {/* Optional secondary Gemini Vision upload */}
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-700">
                      Optional Appliance Photo (Secondary Vision Check)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Extracts visible error codes or exterior damage; hidden internal faults cannot be confirmed from photos alone.
                    </p>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    <ImagePlus className="h-3.5 w-3.5 text-brand-700" />
                    Attach
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/heic"
                      onChange={handleImageChange}
                      className="hidden"
                    />
                  </label>
                </div>

                {imagePreviewUrl && (
                  <div className="mt-2.5 flex items-center justify-between rounded-lg border border-slate-200 bg-white p-2">
                    <div className="flex items-center gap-2">
                      <img
                        src={imagePreviewUrl}
                        alt="Appliance attachment preview"
                        className="h-10 w-10 rounded-md object-cover"
                      />
                      <span className="max-w-[180px] truncate text-xs font-medium text-slate-700">
                        {imageFile?.name}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={clearImage}
                      className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {submitting ? 'Running ResolveAI 5-Agent Workflow...' : 'Submit Complaint to ResolveAI'}
              </button>
            </form>
          </section>

          {/* My Complaint Tickets */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">Your Support Tickets</h2>
              <button
                type="button"
                onClick={loadComplaintsAndBookings}
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {['ALL', 'Open', 'In Progress', 'Escalated', 'Resolved'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    statusFilter === st
                      ? 'bg-brand-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            {listError && (
              <p className="mt-3 text-xs font-medium text-red-600">{listError}</p>
            )}

            {loadingList ? (
              <div className="mt-6 flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading tickets...
              </div>
            ) : filteredComplaints.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center">
                <Ticket className="mx-auto h-7 w-7 text-slate-400" />
                <p className="mt-2 text-xs font-semibold text-slate-700">
                  No complaint tickets found
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Submit a complaint above to create your first tracked ticket.
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-2.5">
                {filteredComplaints.map((ticket) => {
                  const isActive = selectedComplaint?.id === ticket.id;
                  return (
                    <button
                      key={ticket.id}
                      type="button"
                      onClick={() => setSelectedId(ticket.id)}
                      className={`w-full rounded-xl border p-3.5 text-left transition-all ${
                        isActive
                          ? 'border-brand-600 bg-brand-50/40 ring-1 ring-brand-600'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-brand-800">
                          {ticket.ticketCode}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {ticket.repeatCount >= 2 && (
                            <span className="rounded-md bg-purple-50 px-1.5 py-0.5 text-[10px] font-bold text-purple-700">
                              Repeat ×{ticket.repeatCount}
                            </span>
                          )}
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${
                              STATUS_BADGE[ticket.status] || 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {ticket.status}
                          </span>
                        </div>
                      </div>
                      <p className="mt-1.5 text-xs font-bold text-slate-900">
                        {ticket.brand ? `${ticket.brand} ` : ''}
                        {getApplianceLabel(ticket.applianceType)}
                        {ticket.model ? ` (${ticket.model})` : ''}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-600">
                        {ticket.issueSummary}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right: Active Ticket AI Resolution, RAG Sources, Trace, Confirmation & Booking */}
        <div className="lg:col-span-7">
          {!selectedComplaint && !loadingDetail ? (
            <div className="flex h-full min-h-[420px] flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-soft">
              <Bot className="h-12 w-12 text-brand-600" />
              <h3 className="mt-4 text-lg font-bold text-slate-900">
                Select a Ticket or Submit a New Complaint
              </h3>
              <p className="mt-2 max-w-md text-xs leading-relaxed text-slate-600">
                Every ticket tracks customer messages, 5-agent LangGraph decisions, ChromaDB product
                manual citations, safety escalations, and explicit resolution confirmation.
              </p>
            </div>
          ) : loadingDetail && !selectedComplaint ? (
            <div className="flex min-h-[320px] items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 shadow-soft">
              <Loader2 className="h-6 w-6 animate-spin text-brand-700" />
            </div>
          ) : (
            selectedComplaint && (
              <div className="space-y-5">
                {/* Ticket Header Card */}
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-extrabold text-brand-800">
                          {selectedComplaint.ticketCode}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ${
                            STATUS_BADGE[selectedComplaint.status]
                          }`}
                        >
                          {selectedComplaint.status}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                            PRIORITY_BADGE[selectedComplaint.priority] || 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {selectedComplaint.priority} priority
                        </span>
                        {selectedComplaint.repeatCount >= 2 && (
                          <span className="rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-bold text-purple-800">
                            Repeat Issue ×{selectedComplaint.repeatCount}
                          </span>
                        )}
                      </div>

                      <h2 className="mt-2 text-lg font-extrabold text-slate-900">
                        {selectedComplaint.brand} {getApplianceLabel(selectedComplaint.applianceType)}
                        {selectedComplaint.model ? ` — ${selectedComplaint.model}` : ''}
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Category: <span className="font-semibold text-slate-700">{selectedComplaint.complaintCategory}</span> • Created {formatDateTime(selectedComplaint.createdAt)}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={openTechnicianBooking}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Wrench className="h-3.5 w-3.5 text-brand-700" />
                      Book Technician
                    </button>
                  </div>

                  {/* Safety Warnings */}
                  {selectedComplaint.safetyWarnings?.length > 0 && (
                    <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3.5">
                      <div className="flex items-center gap-2 text-xs font-bold text-red-800">
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        Safety Advisory ({selectedComplaint.safetyRisk.toUpperCase()} Risk)
                      </div>
                      <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-red-700">
                        {selectedComplaint.safetyWarnings.map((warn, idx) => (
                          <li key={idx}>{warn}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Escalation Banner */}
                  {selectedComplaint.status === 'Escalated' && selectedComplaint.escalatedReason && (
                    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                      <p className="font-bold">Escalated to Admin Operations Dashboard</p>
                      <p className="mt-0.5">{selectedComplaint.escalatedReason}</p>
                    </div>
                  )}

                  {/* Suggested Solution & Steps */}
                  {selectedComplaint.aiSolutionSummary && (
                    <div className="mt-4 rounded-xl border border-brand-100 bg-brand-50/40 p-4">
                      <p className="text-xs font-bold uppercase tracking-wide text-brand-800">
                        ResolveAI Recommended Guidance
                      </p>
                      <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-slate-800">
                        {selectedComplaint.aiSolutionSummary}
                      </p>
                    </div>
                  )}

                  {/* Customer Resolution Confirmation Action */}
                  {selectedComplaint.status !== 'Resolved' && (
                    <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <p className="text-xs font-bold text-slate-900">
                        Did these steps resolve your appliance issue?
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-600">
                        ResolveAI never marks a ticket Resolved without your confirmation.
                      </p>
                      <input
                        type="text"
                        value={confirmFeedback}
                        onChange={(e) => setConfirmFeedback(e.target.value)}
                        placeholder="Optional feedback note..."
                        className="mt-2.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-brand-600 focus:outline-none"
                      />
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={confirmingResolution}
                          onClick={() => handleConfirmResolution(true)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Yes, Issue Resolved
                        </button>
                        <button
                          type="button"
                          disabled={confirmingResolution}
                          onClick={() => handleConfirmResolution(false)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" />
                          No, Escalate Unresolved Ticket
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Optional Technician Booking Panel */}
                  {showBookingBox && (
                    <form
                      onSubmit={handleBookTechnician}
                      className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-bold text-slate-900">
                          Schedule Certified Technician Service
                        </p>
                        <button
                          type="button"
                          onClick={() => setShowBookingBox(false)}
                          className="text-xs text-slate-500 hover:text-slate-800"
                        >
                          Close
                        </button>
                      </div>

                      {technicians.length === 0 ? (
                        <p className="text-xs text-slate-600">
                          No available technicians registered for this appliance yet. Escalated tickets are still monitored by Admin Operations.
                        </p>
                      ) : (
                        <>
                          <select
                            value={selectedTechId}
                            onChange={(e) => setSelectedTechId(Number(e.target.value))}
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                          >
                            {technicians.map((t) => (
                              <option key={t.userId} value={t.userId}>
                                {t.fullName} — {t.serviceArea} ({t.brandExpertise.join(', ') || 'Multi-brand'})
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={preferredDate}
                            onChange={(e) => setPreferredDate(e.target.value)}
                            placeholder="Preferred visit slot (e.g. Tomorrow 10:00 AM)"
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                          />
                          <input
                            type="text"
                            value={bookingNotes}
                            onChange={(e) => setBookingNotes(e.target.value)}
                            placeholder="Address / entry notes for technician"
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                          />
                          <button
                            type="submit"
                            disabled={creatingBooking}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
                          >
                            {creatingBooking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            Confirm Booking Request
                          </button>
                        </>
                      )}

                      {bookingSuccess && (
                        <p className="text-xs font-semibold text-emerald-700">{bookingSuccess}</p>
                      )}
                    </form>
                  )}
                </section>

                {/* ChromaDB RAG Knowledge Sources */}
                {selectedComplaint.ragSources?.length > 0 && (
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft">
                    <div className="flex items-center gap-2">
                      <FileSearch className="h-4 w-4 text-brand-700" />
                      <h3 className="text-sm font-bold text-slate-900">
                        Knowledge Base Sources Retrieved (ChromaDB RAG)
                      </h3>
                    </div>
                    <div className="mt-3 space-y-2.5">
                      {selectedComplaint.ragSources.map((src, idx) => (
                        <div
                          key={`${src.docSlug}-${idx}`}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-bold text-slate-900">{src.title}</p>
                            <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold text-brand-700 ring-1 ring-slate-200">
                              {src.brand} • {src.category}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-slate-600">{src.snippet}</p>
                          <p className="mt-1 text-[10px] text-slate-400">
                            Source: {src.sourceAttribution}
                          </p>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Collapsible 5-Agent LangGraph Execution Trace */}
                {(lastAiSummary?.agentTrace?.length || selectedComplaint.agentTrace?.length) ? (
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft">
                    <button
                      type="button"
                      onClick={() => setShowAgentTrace((prev) => !prev)}
                      className="flex w-full items-center justify-between text-left"
                    >
                      <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
                        <Bot className="h-4 w-4 text-brand-700" />
                        LangGraph 5-Agent Decision Trace
                      </span>
                      {showAgentTrace ? (
                        <ChevronUp className="h-4 w-4 text-slate-500" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-slate-500" />
                      )}
                    </button>

                    {showAgentTrace && (
                      <ol className="mt-3 space-y-2 border-l-2 border-brand-100 pl-4">
                        {(lastAiSummary?.agentTrace || selectedComplaint.agentTrace).map(
                          (step, idx) => (
                            <li key={idx} className="text-xs">
                              <p className="font-bold text-slate-900">
                                {step.agent}{' '}
                                {step.decision && (
                                  <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-brand-800">
                                    {step.decision}
                                  </span>
                                )}
                              </p>
                              <p className="mt-0.5 text-slate-600">{step.summary}</p>
                            </li>
                          )
                        )}
                      </ol>
                    )}
                  </section>
                ) : null}

                {/* Follow-up Ticket Conversation */}
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-brand-700" />
                    <h3 className="text-sm font-bold text-slate-900">Ticket Conversation Log</h3>
                  </div>

                  <div className="mt-3 max-h-80 space-y-2.5 overflow-y-auto pr-1">
                    {(selectedComplaint.messages || []).map((msg: ComplaintMessageItem) => (
                      <div
                        key={msg.id}
                        className={`rounded-xl p-3 text-xs ${
                          msg.senderType === 'customer'
                            ? 'ml-6 bg-brand-700 text-white'
                            : msg.senderType === 'admin' || msg.senderType === 'technician'
                            ? 'mr-6 border border-amber-200 bg-amber-50 text-amber-950'
                            : 'mr-6 border border-slate-200 bg-slate-50 text-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] opacity-80">
                          <span className="font-bold uppercase">
                            {msg.agentName || msg.senderType}
                          </span>
                          <span>{formatDateTime(msg.createdAt)}</span>
                        </div>
                        <p className="mt-1 whitespace-pre-line leading-relaxed">
                          {msg.messageText}
                        </p>
                      </div>
                    ))}
                  </div>

                  {selectedComplaint.status !== 'Resolved' && (
                    <form onSubmit={handleFollowupSubmit} className="mt-4 flex gap-2">
                      <input
                        type="text"
                        value={followupText}
                        onChange={(e) => setFollowupText(e.target.value)}
                        disabled={sendingFollowup}
                        placeholder="Reply to continue troubleshooting on this ticket..."
                        className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 focus:border-brand-600 focus:bg-white focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={sendingFollowup || followupText.trim().length < 3}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                      >
                        {sendingFollowup ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        Send
                      </button>
                    </form>
                  )}

                  {/* Active Bookings for this customer */}
                  {bookings.filter((b) => b.complaintId === selectedComplaint.id).length > 0 && (
                    <div className="mt-4 border-t border-slate-100 pt-3">
                      <p className="text-xs font-bold text-slate-700">Linked Technician Visits</p>
                      <div className="mt-2 space-y-1.5">
                        {bookings
                          .filter((b) => b.complaintId === selectedComplaint.id)
                          .map((b) => (
                            <div
                              key={b.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                            >
                              <span className="font-semibold text-slate-800">
                                {b.bookingCode} • {b.technicianName} ({b.serviceArea})
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-brand-700 ring-1 ring-slate-200">
                                <Clock className="h-3 w-3" />
                                {b.status}
                              </span>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </section>
              </div>
            )
          )}
        </div>
      </div>
    </PortalLayout>
  );
}
