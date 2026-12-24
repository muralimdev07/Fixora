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
  formatCompactAgentTrace,
  formatCustomerCategoryLabel,
  formatTicketConversationMessages,
  parseSolutionSummary,
  sanitizeCustomerFacingText,
  type ComplaintRecord,
  type ComplaintStatus,
  type TechnicianBookingRecord,
  type TechnicianProfileRecord,
} from '@fixora/shared';
import { AiAssistantPanel } from '@/components/AiAssistantPanel';
import { PortalLayout } from '@/components/PortalLayout';
import { useAuth } from '@/context/AuthContext';
import { webApi, type ComplaintSubmissionResponse, type WebDiagnosisAnalysis } from '@/lib/api';

const STATUS_BADGE: Record<ComplaintStatus, string> = {
  Open: 'bg-blue-50 text-blue-700 ring-blue-200',
  Assigned: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  'In Progress': 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  'Awaiting Customer Confirmation': 'bg-sky-50 text-sky-700 ring-sky-200',
  Escalated: 'bg-amber-50 text-amber-800 ring-amber-200',
  Resolved: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  Closed: 'bg-slate-100 text-slate-700 ring-slate-300',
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

  // Web AI Image Analyzer state
  const [workspaceMode, setWorkspaceMode] = useState<'complaint' | 'ask_ai' | 'image_analyzer'>('complaint');
  const [visionAppliance, setVisionAppliance] = useState<string>('washing_machine');
  const [visionApplianceName, setVisionApplianceName] = useState<string>('');
  const [visionBrand, setVisionBrand] = useState<string>('');
  const [visionModel, setVisionModel] = useState<string>('');
  const [visionNotes, setVisionNotes] = useState<string>('');
  const [visionFiles, setVisionFiles] = useState<File[]>([]);
  const [analyzingImage, setAnalyzingImage] = useState(false);
  const [visionError, setVisionError] = useState<string | null>(null);
  const [visionResult, setVisionResult] = useState<WebDiagnosisAnalysis | null>(null);
  const [visionModelUsed, setVisionModelUsed] = useState<string | null>(null);

  // Selected ticket inspection state
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedComplaint, setSelectedComplaint] = useState<ComplaintRecord | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [lastAiSummary, setLastAiSummary] =
    useState<ComplaintSubmissionResponse['aiSummary'] | null>(null);
  const [showKnowledgeSources, setShowKnowledgeSources] = useState(false);
  const [expandedSourceIdx, setExpandedSourceIdx] = useState<number | null>(null);
  const [expandedAgentIdx, setExpandedAgentIdx] = useState<number | null>(null);
  const [showConversationLog, setShowConversationLog] = useState(false);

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
    setExpandedSourceIdx(null);
    setExpandedAgentIdx(null);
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
      let res = await webApi.submitComplaint(token, {
        applianceType,
        brand,
        model,
        description: description.trim(),
        imageFile,
      });
      if (res.recurrenceConfirmationNeeded) {
        const confirmNew = window.confirm(
          `${res.message}\n\nClick OK if the same problem has returned to open a linked follow-up ticket.`
        );
        if (confirmNew) {
          res = await webApi.submitComplaint(token, {
            applianceType,
            brand,
            model,
            description: description.trim(),
            confirmRecurrence: true,
            imageFile,
          });
        }
      }
      setSubmitBanner(res.message);
      setLastAiSummary(res.aiSummary);
      if (res.ticket?.id) {
        setSelectedId(res.ticket.id);
        setSelectedComplaint({
          ...res.ticket,
          messages: res.messages,
        });
      }
      if (!res.recurrenceConfirmationNeeded) {
        setDescription('');
        clearImage();
      }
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

  const handleVisionFilesChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 3);
    setVisionFiles(files);
    setVisionError(null);
  };

  const handleRunVisionAnalyzer = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || analyzingImage) return;
    if (visionFiles.length === 0) {
      setVisionError('Please select 1 to 3 appliance photos to analyze.');
      return;
    }
    setAnalyzingImage(true);
    setVisionError(null);
    try {
      const res = await webApi.analyzeImage(token, {
        applianceType: visionAppliance,
        applianceName: visionAppliance === 'other_appliance' ? visionApplianceName.trim() : undefined,
        brand: visionBrand.trim() || undefined,
        model: visionModel.trim() || undefined,
        otherProblem: visionNotes.trim() || undefined,
        images: visionFiles,
      });
      setVisionResult(res.analysis);
      setVisionModelUsed(res.modelUsed || null);
    } catch (err) {
      setVisionError(err instanceof Error ? err.message : 'Image analysis failed.');
    } finally {
      setAnalyzingImage(false);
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
      subtitle="Submit appliance complaints, run our 5-agent troubleshooting workflow backed by verified manuals, track active tickets, and confirm resolution."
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
        {/* Left: Submit New Complaint / AI Image Analyzer + Active Tickets List */}
        <div className="space-y-6 lg:col-span-5">
          {/* Workspace Tool Switcher */}
          <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-soft">
            <button
              type="button"
              onClick={() => setWorkspaceMode('ask_ai')}
              className={`inline-flex items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-xs font-bold transition-colors ${
                workspaceMode === 'ask_ai'
                  ? 'bg-brand-700 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Ask AI
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('complaint')}
              className={`rounded-xl px-2.5 py-2 text-xs font-bold transition-colors ${
                workspaceMode === 'complaint'
                  ? 'bg-brand-700 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Submit Complaint
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('image_analyzer')}
              className={`inline-flex items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-xs font-bold transition-colors ${
                workspaceMode === 'image_analyzer'
                  ? 'bg-brand-700 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <ImagePlus className="h-3.5 w-3.5" />
              Image Analyzer
            </button>
          </div>

          {workspaceMode === 'ask_ai' && token ? (
            <AiAssistantPanel
              token={token}
              onRaiseFormalComplaint={(prefill) => {
                if (prefill.applianceType) setApplianceType(prefill.applianceType);
                if (prefill.brand) setBrand(prefill.brand);
                if (prefill.description) setDescription(prefill.description);
                setWorkspaceMode('complaint');
              }}
            />
          ) : workspaceMode === 'image_analyzer' ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    TechCare AI Visual Image Analyzer
                  </h2>
                  <p className="text-xs text-slate-500">
                    Upload 1–3 photos to verify appliance match, catch wrong images, and detect visible faults.
                  </p>
                </div>
                <FileSearch className="h-5 w-5 text-brand-700" />
              </div>

              {visionError && (
                <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
                  {visionError}
                </div>
              )}

              <form onSubmit={handleRunVisionAnalyzer} className="mt-4 space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Appliance Category
                  </label>
                  <select
                    value={visionAppliance}
                    onChange={(e) => {
                      setVisionAppliance(e.target.value);
                      setVisionResult(null);
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-medium text-slate-900 focus:border-brand-600 focus:bg-white focus:outline-none"
                  >
                    <option value="washing_machine">Washing Machine</option>
                    <option value="refrigerator">Refrigerator</option>
                    <option value="air_conditioner">Air Conditioner</option>
                    <option value="television">Television</option>
                    <option value="other_appliance">Other Household Appliance</option>
                  </select>
                </div>

                {visionAppliance === 'other_appliance' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Appliance Name <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={visionApplianceName}
                      onChange={(e) => setVisionApplianceName(e.target.value)}
                      placeholder="e.g. Microwave, Mixer Grinder, Water Purifier"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-900 focus:border-brand-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Brand</label>
                    <input
                      type="text"
                      value={visionBrand}
                      onChange={(e) => setVisionBrand(e.target.value)}
                      placeholder="e.g. Whirlpool"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-900 focus:border-brand-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Model</label>
                    <input
                      type="text"
                      value={visionModel}
                      onChange={(e) => setVisionModel(e.target.value)}
                      placeholder="Optional"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-900 focus:border-brand-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Observed Symptoms / Notes
                  </label>
                  <textarea
                    rows={2}
                    value={visionNotes}
                    onChange={(e) => setVisionNotes(e.target.value)}
                    placeholder="e.g. Not cooling, error code on panel, leaking from door seal..."
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-900 focus:border-brand-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Appliance Photos (1 to 3 images)
                  </label>
                  <input
                    type="file"
                    multiple
                    accept="image/png,image/jpeg,image/webp,image/heic"
                    onChange={handleVisionFilesChange}
                    className="mt-1 block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-brand-800 hover:file:bg-brand-100"
                  />
                  {visionFiles.length > 0 && (
                    <p className="mt-1 text-[11px] font-medium text-slate-600">
                      Selected: {visionFiles.map((f) => f.name).join(', ')}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={analyzingImage}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800 disabled:opacity-60"
                >
                  {analyzingImage && <Loader2 className="h-4 w-4 animate-spin" />}
                  {analyzingImage ? 'Analyzing Image with TechCare AI...' : 'Analyze Image'}
                </button>
              </form>
            </section>
          ) : (
          /* Complaint Submission Form */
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
                {submitting ? 'Running TechCare AI 5-Agent Workflow...' : 'Submit Complaint to TechCare AI'}
              </button>
            </form>
          </section>
          )}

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

        {/* Right: AI Image Analysis Report OR Active Ticket AI Resolution */}
        <div className="lg:col-span-7">
          {workspaceMode === 'image_analyzer' ? (
            !visionResult ? (
              <div className="flex h-full min-h-[420px] flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-soft">
                <FileSearch className="h-12 w-12 text-brand-600" />
                <h3 className="mt-4 text-lg font-bold text-slate-900">
                  AI Image Analyzer Ready
                </h3>
                <p className="mt-2 max-w-md text-xs leading-relaxed text-slate-600">
                  Select an appliance category (or Other Household Appliance), upload 1–3 photos, and
                  TechCare AI will verify whether the photo matches, spot visible damage, and check safety risks.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wide text-brand-700">
                      Visual Inspection Result
                    </span>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-bold ${
                        visionResult.condition_classification === 'unrelated_image'
                          ? 'bg-red-100 text-red-800'
                          : visionResult.condition_classification === 'visible_damage'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {String(visionResult.condition_classification).replace(/_/g, ' ').toUpperCase()}
                    </span>
                  </div>

                  <h3 className="mt-2 text-lg font-extrabold capitalize text-slate-900">
                    Detected: {String(visionResult.appliance_type || 'Unknown').replace(/_/g, ' ')}
                  </h3>
                  {visionModelUsed && (
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Fault category: {visionResult.fault_category} • Confidence:{' '}
                      {visionResult.confidenceAndLimitations?.confidenceLevel || 'low'}
                    </p>
                  )}

                  {visionResult.condition_classification === 'unrelated_image' && (
                    <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-900">
                      <p className="font-bold">Wrong / Unrelated Photo Detected</p>
                      <p className="mt-1">
                        {visionResult.missing_information?.missing_details?.[0] ||
                          visionResult.missing_information?.follow_up_questions?.[0] ||
                          'The uploaded image does not match the selected appliance.'}
                      </p>
                    </div>
                  )}
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft space-y-3">
                  <h4 className="text-sm font-bold text-slate-900">Visual Observations</h4>
                  {visionResult.visible_observations?.length > 0 ? (
                    <ul className="list-disc space-y-1 pl-4 text-xs text-slate-700">
                      {visionResult.visible_observations.map((obs, idx) => (
                        <li key={idx}>{obs}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-slate-500">No visual defects noted.</p>
                  )}

                  {visionResult.condition_classification !== 'unrelated_image' &&
                    visionResult.possible_faults?.length > 0 && (
                      <div className="pt-2">
                        <h4 className="text-sm font-bold text-slate-900">
                          Possible Causes (Unverified)
                        </h4>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-700">
                          {visionResult.possible_faults.map((f, idx) => (
                            <li key={idx}>{f}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {visionResult.safety_risk && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                      <p className="font-bold uppercase">
                        Safety Risk: {visionResult.safety_risk.level}
                      </p>
                      <p className="mt-1">{visionResult.safety_risk.summary}</p>
                    </div>
                  )}

                  {visionResult.recommended_next_steps &&
                    visionResult.recommended_next_steps.length > 0 && (
                      <div className="pt-1">
                        <h4 className="text-sm font-bold text-slate-900">Recommended Next Steps</h4>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-700">
                          {visionResult.recommended_next_steps.map((s, idx) => (
                            <li key={idx}>{s}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {visionResult.condition_classification !== 'unrelated_image' && (
                    <button
                      type="button"
                      onClick={() => {
                        setApplianceType(visionAppliance);
                        if (visionBrand) setBrand(visionBrand);
                        if (visionModel) setModel(visionModel);
                        const summaryText = [
                          visionResult.visible_observations?.[0],
                          visionNotes.trim(),
                        ]
                          .filter(Boolean)
                          .join('. ');
                        if (summaryText) setDescription(summaryText);
                        if (visionFiles[0]) {
                          if (imagePreviewUrl) {
                            URL.revokeObjectURL(imagePreviewUrl);
                          }
                          setImageFile(visionFiles[0]);
                          setImagePreviewUrl(URL.createObjectURL(visionFiles[0]));
                        }
                        setWorkspaceMode('complaint');
                      }}
                      className="inline-flex items-center gap-2 rounded-xl bg-brand-700 px-4 py-2 text-xs font-bold text-white hover:bg-brand-800"
                    >
                      <Ticket className="h-4 w-4" />
                      Convert Inspection into Support Ticket
                    </button>
                  )}
                </section>
              </div>
            )
          ) : !selectedComplaint && !loadingDetail ? (
            <div className="flex h-full min-h-[420px] flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-soft">
              <Bot className="h-12 w-12 text-brand-600" />
              <h3 className="mt-4 text-lg font-bold text-slate-900">
                Select a Ticket or Submit a New Complaint
              </h3>
              <p className="mt-2 max-w-md text-xs leading-relaxed text-slate-600">
                Every ticket tracks customer messages, 5-agent analysis, verified product
                manual citations, safety status, and explicit resolution confirmation.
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
                {/* 1. Single Ticket Overview */}
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-sm font-extrabold text-brand-800">
                      {selectedComplaint.ticketCode}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedComplaint.repeatCount >= 2 && (
                        <span className="rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-bold text-purple-800">
                          Repeat ×{selectedComplaint.repeatCount}
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ${
                          STATUS_BADGE[selectedComplaint.status]
                        }`}
                      >
                        {selectedComplaint.status}
                      </span>
                    </div>
                  </div>

                  <h2 className="mt-2.5 text-lg font-extrabold text-slate-900">
                    {selectedComplaint.brand} {getApplianceLabel(selectedComplaint.applianceType)}
                    {selectedComplaint.model ? ` (${selectedComplaint.model})` : ''}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Filed: {formatDateTime(selectedComplaint.createdAt)}
                    {selectedComplaint.resolvedAt
                      ? ` • Resolved: ${formatDateTime(selectedComplaint.resolvedAt)}`
                      : ''}
                  </p>

                  <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                    {selectedComplaint.description || selectedComplaint.issueSummary}
                  </p>

                  {(selectedComplaint.parentTicketCode ||
                    selectedComplaint.agent2Summary?.relationship ||
                    selectedComplaint.latestBooking?.technicianNotes) && (
                    <div className="mt-3 space-y-1.5 rounded-xl border border-purple-200 bg-purple-50/70 p-3 text-xs text-purple-950">
                      {selectedComplaint.agent2Summary?.relationship && (
                        <p>
                          <strong>Agent 2 History Relationship:</strong>{' '}
                          {selectedComplaint.agent2Summary.relationship.replace(/_/g, ' ')} —{' '}
                          {selectedComplaint.agent2Summary.explanation}
                        </p>
                      )}
                      {selectedComplaint.parentTicketCode && (
                        <p>
                          <strong>Linked Prior Ticket ({selectedComplaint.parentTicketCode}):</strong>{' '}
                          {selectedComplaint.parentSolutionSummary ||
                            selectedComplaint.parentIssueSummary ||
                            'No recorded prior solution'}
                        </p>
                      )}
                      {selectedComplaint.latestBooking?.technicianNotes && (
                        <p className="text-teal-900">
                          <strong>Technician Remarks ({selectedComplaint.latestBooking.status}):</strong>{' '}
                          {selectedComplaint.latestBooking.technicianNotes}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap gap-2">
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                      Category:{' '}
                      <span className="text-slate-900">
                        {formatCustomerCategoryLabel(selectedComplaint.complaintCategory)}
                      </span>
                    </span>
                    <span
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold uppercase ${
                        PRIORITY_BADGE[selectedComplaint.priority] || 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {selectedComplaint.priority} Priority
                    </span>
                  </div>

                  {selectedComplaint.status === 'Escalated' && selectedComplaint.escalatedReason && (
                    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      <span className="font-bold">
                        {String(selectedComplaint.safetyRisk || 'low').toLowerCase() === 'low'
                          ? 'Technical Review Notice: '
                          : 'Safety / Escalation Notice: '}
                      </span>
                      {sanitizeCustomerFacingText(selectedComplaint.escalatedReason)}
                    </div>
                  )}

                  {selectedComplaint.visionAnalysis && (() => {
                    const va = selectedComplaint.visionAnalysis as Record<string, unknown>;
                    const isMismatch = String(va.condition_classification || '') === 'unrelated_image';
                    const visObs = Array.isArray(va.visible_observations)
                      ? (va.visible_observations as unknown[]).map(String).filter(Boolean)
                      : [];
                    const visFaults = Array.isArray(va.possible_faults)
                      ? (va.possible_faults as unknown[]).map(String).filter(Boolean)
                      : [];
                    const visComponents = Array.isArray(va.identified_components)
                      ? (va.identified_components as unknown[]).map(String).filter(Boolean)
                      : [];
                    const detectedLabel = String(
                      va.appliance_type || selectedComplaint.applianceType
                    ).replace(/_/g, ' ');

                    return (
                      <div
                        className={`mt-3 rounded-xl border p-3 text-xs ${
                          isMismatch
                            ? 'border-red-200 bg-red-50 text-red-900'
                            : 'border-brand-200 bg-brand-50/60 text-slate-800'
                        }`}
                      >
                        <p className="font-bold">
                          {isMismatch
                            ? 'Photo Verification: Wrong / Unrelated Image Detected'
                            : `AI Vision Photo Check (${detectedLabel})`}
                        </p>
                        {isMismatch ? (
                          <p className="mt-1">
                            {String(
                              va.limitations_note ||
                                'Attached photo did not match the selected appliance and was excluded from diagnosis.'
                            )}
                          </p>
                        ) : (
                          <div className="mt-1.5 space-y-1">
                            {visObs.length > 0 && (
                              <p>
                                <span className="font-semibold">Observations:</span>{' '}
                                {visObs.slice(0, 3).join(' • ')}
                              </p>
                            )}
                            {visComponents.length > 0 && (
                              <p>
                                <span className="font-semibold">Components:</span>{' '}
                                {visComponents.slice(0, 4).join(', ')}
                              </p>
                            )}
                            {visFaults.length > 0 && (
                              <p>
                                <span className="font-semibold">Possible Visual Faults:</span>{' '}
                                {visFaults.slice(0, 3).join(' • ')}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </section>

                {/* 2. AI Complaint Analysis – Five Agents (Always Visible Connected Pipeline) */}
                {(() => {
                  const compactAgents = formatCompactAgentTrace(
                    lastAiSummary?.agentTrace || selectedComplaint.agentTrace
                  );
                  if (compactAgents.length === 0) return null;
                  return (
                    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft">
                      <div className="flex items-center gap-2">
                        <Bot className="h-4 w-4 text-brand-700" />
                        <h3 className="text-sm font-bold text-slate-900">
                          AI Complaint Analysis – Five Agents
                        </h3>
                      </div>

                      <ol className="mt-4 space-y-0">
                        {compactAgents.map((step, idx) => {
                          const isLast = idx === compactAgents.length - 1;
                          const dotClass =
                            step.tone === 'escalated'
                              ? 'bg-amber-600'
                              : step.tone === 'repeat'
                                ? 'bg-purple-600'
                                : 'bg-emerald-600';
                          const pillClass =
                            step.tone === 'escalated'
                              ? 'bg-amber-50 text-amber-800 ring-amber-200'
                              : step.tone === 'repeat'
                                ? 'bg-purple-50 text-purple-800 ring-purple-200'
                                : 'bg-emerald-50 text-emerald-700 ring-emerald-200';

                          return (
                            <li key={`${step.title}-${idx}`} className="flex items-stretch gap-3">
                              <div className="flex w-6 flex-col items-center">
                                <span
                                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold text-white ${dotClass}`}
                                >
                                  {step.stepNumber}
                                </span>
                                {!isLast && <span className="my-1 w-0.5 flex-1 bg-slate-200" />}
                              </div>

                              <div className={`flex-1 ${isLast ? 'pb-0' : 'pb-4'}`}>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="text-xs font-extrabold text-slate-900">
                                    {step.title}
                                  </p>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${pillClass}`}
                                  >
                                    {step.statusLabel}
                                  </span>
                                </div>
                                <p className="mt-1 text-xs text-slate-600">{step.explanation}</p>
                                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                  <p className="inline-block rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-brand-800">
                                    Result: {step.result}
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedAgentIdx((cur) => (cur === idx ? null : idx))
                                    }
                                    className="text-[11px] font-semibold text-brand-700 hover:underline"
                                  >
                                    {expandedAgentIdx === idx ? 'Hide Inspector' : 'Inspect Agent Details'}
                                  </button>
                                </div>
                                {expandedAgentIdx === idx && (
                                  <div className="mt-2 space-y-1 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-700">
                                    <p>
                                      <strong className="text-slate-900">Responsibility:</strong>{' '}
                                      {step.responsibility}
                                    </p>
                                    <p>
                                      <strong className="text-slate-900">Operation:</strong>{' '}
                                      {step.operation}
                                    </p>
                                    <p>
                                      <strong className="text-slate-900">Evidence Checked:</strong>{' '}
                                      {step.evidence}
                                    </p>
                                    <p>
                                      <strong className="text-slate-900">Decision:</strong>{' '}
                                      {step.decision}
                                    </p>
                                    <p>
                                      <strong className="text-slate-900">Output to Next Agent:</strong>{' '}
                                      {step.outputToNextAgent}
                                    </p>
                                  </div>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    </section>
                  );
                })()}

                {/* 3. AI Recommended Solution */}
                {(() => {
                  const parsedSolution = parseSolutionSummary(selectedComplaint.aiSolutionSummary);
                  if (
                    !parsedSolution.explanation &&
                    parsedSolution.steps.length === 0 &&
                    !(selectedComplaint.safetyWarnings?.length > 0)
                  ) {
                    return null;
                  }
                  return (
                    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft space-y-3">
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-brand-700" />
                        <h3 className="text-sm font-bold text-slate-900">AI Recommended Solution</h3>
                      </div>

                      {parsedSolution.explanation && (
                        <p className="text-xs leading-relaxed text-slate-700">
                          {parsedSolution.explanation}
                        </p>
                      )}

                      {parsedSolution.steps.length > 0 && (
                        <ol className="space-y-2">
                          {parsedSolution.steps.map((stepText, idx) => (
                            <li key={idx} className="flex items-start gap-2.5 text-xs text-slate-800">
                              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-brand-200 bg-brand-50 text-[11px] font-extrabold text-brand-700">
                                {idx + 1}
                              </span>
                              <span className="leading-relaxed">{stepText}</span>
                            </li>
                          ))}
                        </ol>
                      )}

                      {selectedComplaint.safetyWarnings?.length > 0 && (
                        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5">
                          <div className="flex items-center gap-2 text-xs font-bold text-red-800">
                            <ShieldAlert className="h-4 w-4 shrink-0" />
                            Safety Warnings ({selectedComplaint.safetyRisk.toUpperCase()} Risk)
                          </div>
                          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-red-700">
                            {selectedComplaint.safetyWarnings.map((warn, idx) => (
                              <li key={idx}>{warn}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </section>
                  );
                })()}

                {/* 4. Customer Confirmation */}
                {selectedComplaint.status !== 'Resolved' && selectedComplaint.status !== 'Closed' && (
                  <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 shadow-soft">
                    <p className="text-sm font-bold text-slate-900">
                      Did this resolve your complaint?
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Ticket remains In Progress until you confirm resolution.
                    </p>
                    <input
                      type="text"
                      value={confirmFeedback}
                      onChange={(e) => setConfirmFeedback(e.target.value)}
                      placeholder="Optional feedback note..."
                      className="mt-3 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-brand-600 focus:outline-none"
                    />
                    <div className="mt-3 flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        disabled={confirmingResolution}
                        onClick={() => handleConfirmResolution(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Yes, Resolved
                      </button>
                      <button
                        type="button"
                        disabled={confirmingResolution}
                        onClick={() => handleConfirmResolution(false)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Escalate Issue
                      </button>
                    </div>
                  </section>
                )}

                {/* 5. Technician Service (Only shown after Escalation or when a booking exists) */}
                {(((selectedComplaint.status === 'Escalated' ||
                  selectedComplaint.escalationStatus === 'escalated') &&
                  selectedComplaint.status !== 'Resolved' &&
                  selectedComplaint.status !== 'Closed') ||
                  bookings.filter((b) => b.complaintId === selectedComplaint.id).length > 0) && (
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Wrench className="h-4 w-4 text-teal-700" />
                        <h3 className="text-sm font-bold text-slate-900">Technician Service</h3>
                      </div>
                      {(selectedComplaint.status === 'Escalated' ||
                        selectedComplaint.escalationStatus === 'escalated') &&
                        selectedComplaint.status !== 'Resolved' &&
                        selectedComplaint.status !== 'Closed' && (
                        <button
                          type="button"
                          onClick={openTechnicianBooking}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-800 hover:bg-teal-100"
                        >
                          <Wrench className="h-3.5 w-3.5" />
                          {showBookingBox ? 'Close' : 'Need Technician'}
                        </button>
                      )}
                    </div>

                    {bookings.filter((b) => b.complaintId === selectedComplaint.id).length > 0 ? (
                      <div className="space-y-1.5">
                        {bookings
                          .filter((b) => b.complaintId === selectedComplaint.id)
                          .map((b) => (
                            <div
                              key={b.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-100 bg-teal-50/50 px-3 py-2 text-xs"
                            >
                              <span className="font-semibold text-slate-800">
                                {b.status === 'Accepted' || b.status === 'In Service'
                                  ? `Your technician is booked • ${b.technicianName} (${b.serviceArea})`
                                  : `${b.bookingCode} • ${b.technicianName} (${b.serviceArea})`}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ${
                                  b.status === 'Accepted' || b.status === 'In Service'
                                    ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                                    : 'bg-white text-teal-800 ring-teal-200'
                                }`}
                              >
                                <Clock className="h-3 w-3" />
                                {b.status === 'Accepted' ? 'Your technician is booked' : b.status}
                              </span>
                            </div>
                          ))}
                      </div>
                    ) : !showBookingBox ? (
                      <p className="text-xs text-slate-500">
                        Need a technician for this problem? Click Need Technician to check registered specialists.
                      </p>
                    ) : null}

                    {showBookingBox &&
                      selectedComplaint.status !== 'Resolved' &&
                      selectedComplaint.status !== 'Closed' && (
                      <form
                        onSubmit={handleBookTechnician}
                        className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3"
                      >
                        {technicians.length === 0 ? (
                          <p className="text-xs text-slate-600">
                            No available technicians registered for this appliance yet. Escalated tickets remain queued for Admin Operations.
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
                                  {t.fullName}
                                  {t.exactBrandMatch ? ' [Brand Match]' : ''} — {t.serviceArea} ({t.brandExpertise.join(', ') || 'Multi-brand'})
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
                              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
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
                )}

                {/* 6. Knowledge Base Sources (Collapsible Section + Individually Expandable Docs) */}
                {selectedComplaint.ragSources?.length > 0 && (
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft">
                    <button
                      type="button"
                      onClick={() => setShowKnowledgeSources((prev) => !prev)}
                      className="flex w-full items-center justify-between text-left"
                    >
                      <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
                        <FileSearch className="h-4 w-4 text-brand-700" />
                        Knowledge Base Sources ({selectedComplaint.ragSources.length})
                      </span>
                      {showKnowledgeSources ? (
                        <ChevronUp className="h-4 w-4 text-slate-500" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-slate-500" />
                      )}
                    </button>

                    {showKnowledgeSources && (
                      <div className="mt-3 space-y-2">
                        {selectedComplaint.ragSources.map((src, idx) => {
                          const isDocExpanded = expandedSourceIdx === idx;
                          return (
                            <div
                              key={`${src.docSlug}-${idx}`}
                              className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedSourceIdx((cur) => (cur === idx ? null : idx))
                                }
                                className="flex w-full items-center justify-between gap-2 text-left"
                              >
                                <div>
                                  <p className="text-xs font-bold text-slate-900">{src.title}</p>
                                  <p className="mt-0.5 text-[11px] font-medium text-brand-700">
                                    {src.sourceAttribution || src.brand} • {src.category}
                                  </p>
                                </div>
                                {isDocExpanded ? (
                                  <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
                                ) : (
                                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                                )}
                              </button>
                              {isDocExpanded && (
                                <p className="mt-2 border-t border-slate-200 pt-2 text-xs leading-relaxed text-slate-700">
                                  {src.snippet}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                )}

                {/* 7. Ticket Conversation (Separate Expandable Section) */}
                {(() => {
                  const formattedMessages = formatTicketConversationMessages(
                    selectedComplaint.messages,
                    selectedComplaint.aiSolutionSummary
                  );
                  return (
                    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft">
                      <button
                        type="button"
                        onClick={() => setShowConversationLog((prev) => !prev)}
                        className="flex w-full items-center justify-between text-left"
                      >
                        <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
                          <MessageSquare className="h-4 w-4 text-brand-700" />
                          Ticket Conversation ({formattedMessages.length})
                        </span>
                        {showConversationLog ? (
                          <ChevronUp className="h-4 w-4 text-slate-500" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-slate-500" />
                        )}
                      </button>

                      {showConversationLog && (
                        <div className="mt-3">
                          <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
                            {formattedMessages.map((msg) => (
                              <div
                                key={msg.id}
                                className={`rounded-xl p-3 text-xs ${
                                  msg.senderType === 'customer'
                                    ? 'ml-6 bg-brand-700 text-white'
                                    : msg.isSolutionReference
                                      ? 'mr-6 border border-dashed border-slate-300 bg-slate-50 italic text-slate-600'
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
                                  {msg.displayText}
                                </p>
                              </div>
                            ))}
                          </div>

                          {selectedComplaint.status !== 'Resolved' &&
                            selectedComplaint.status !== 'Closed' && (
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
                        </div>
                      )}
                    </section>
                  );
                })()}
              </div>
            )
          )}
        </div>
      </div>
    </PortalLayout>
  );
}
