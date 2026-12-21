import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Wrench } from 'lucide-react';
import {
  RESOLVEAI_APPLIANCES,
  RESOLVEAI_BRANDS,
  type TechnicianBookingRecord,
} from '@fixora/shared';
import { PortalLayout } from '@/components/PortalLayout';
import { useAuth } from '@/context/AuthContext';
import { webApi } from '@/lib/api';

export function TechnicianPortalPage() {
  const { user, token } = useAuth();
  const role = (user?.role || 'customer').toLowerCase();
  const allowed = role === 'technician' || role === 'admin' || role === 'shop_owner';

  const [applianceExpertise, setApplianceExpertise] = useState<string[]>(['washing_machine']);
  const [brandExpertise, setBrandExpertise] = useState<string[]>(['Samsung', 'LG']);
  const [serviceArea, setServiceArea] = useState('');
  const [phone, setPhone] = useState('');
  const [isAvailable, setIsAvailable] = useState(true);
  const [bookings, setBookings] = useState<TechnicianBookingRecord[]>([]);
  const [notesByBooking, setNotesByBooking] = useState<Record<number, string>>({});

  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [updatingBookingId, setUpdatingBookingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const loadPortalData = useCallback(async () => {
    if (!token || !allowed) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [profRes, bookRes] = await Promise.all([
        webApi.getMyTechnicianProfile(token),
        webApi.listBookings(token),
      ]);
      if (profRes.profile) {
        setApplianceExpertise(profRes.profile.applianceExpertise || []);
        setBrandExpertise(profRes.profile.brandExpertise || []);
        setServiceArea(profRes.profile.serviceArea || '');
        setPhone(profRes.profile.phone || '');
        setIsAvailable(profRes.profile.isAvailable);
      }
      setBookings(bookRes.bookings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Technician Portal.');
    } finally {
      setLoading(false);
    }
  }, [token, allowed]);

  useEffect(() => {
    loadPortalData();
  }, [loadPortalData]);

  const toggleItem = (list: string[], value: string, setter: (v: string[]) => void) => {
    if (list.includes(value)) {
      setter(list.filter((item) => item !== value));
    } else {
      setter([...list, value]);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSavingProfile(true);
    setError(null);
    setBanner(null);
    try {
      const res = await webApi.saveMyTechnicianProfile(token, {
        applianceExpertise,
        brandExpertise,
        serviceArea,
        isAvailable,
        phone,
      });
      setBanner(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleBookingTransition = async (bookingId: number, status: string) => {
    if (!token) return;
    setUpdatingBookingId(bookingId);
    setError(null);
    setBanner(null);
    try {
      const res = await webApi.updateBookingStatus(
        token,
        bookingId,
        status,
        notesByBooking[bookingId] || ''
      );
      setBanner(res.message);
      await loadPortalData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update booking status.');
    } finally {
      setUpdatingBookingId(null);
    }
  };

  if (!allowed) {
    return (
      <PortalLayout
        title="Technician Service Portal"
        subtitle="Secondary service dispatch portal for certified appliance technicians."
      >
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          <p className="font-bold">Technician account required</p>
          <p className="mt-1 text-xs">
            Your signed-in role is <strong>{role}</strong>. Register or sign in as a Technician to manage appliance expertise, service availability, and customer visit bookings.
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
      title="Technician Portal"
      subtitle="Manage appliance & brand specializations, service area availability, and incoming customer booking requests."
    >
      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs font-medium text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {banner && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{banner}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Profile & Expertise Setup */}
        <form
          onSubmit={handleSaveProfile}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-soft lg:col-span-5"
        >
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-brand-700" />
            <h2 className="text-base font-bold text-slate-900">Service Expertise &amp; Availability</h2>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Service Area / City</label>
            <input
              type="text"
              required
              value={serviceArea}
              onChange={(e) => setServiceArea(e.target.value)}
              placeholder="e.g. Bengaluru South, Chennai Central"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Contact Phone</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Optional contact number"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Appliance Expertise</label>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {RESOLVEAI_APPLIANCES.map((app) => {
                const selected = applianceExpertise.includes(app.id);
                return (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => toggleItem(applianceExpertise, app.id, setApplianceExpertise)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                      selected
                        ? 'border-brand-600 bg-brand-50 text-brand-800'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    {app.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Brand Expertise</label>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {RESOLVEAI_BRANDS.map((b) => {
                const selected = brandExpertise.includes(b);
                return (
                  <button
                    key={b}
                    type="button"
                    onClick={() => toggleItem(brandExpertise, b, setBrandExpertise)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                      selected
                        ? 'border-cyan-600 bg-cyan-50 text-cyan-800'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    {b}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={isAvailable}
              onChange={(e) => setIsAvailable(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-brand-700"
            />
            Currently Available for Customer Bookings
          </label>

          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
          >
            {savingProfile && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Save Technician Profile
          </button>
        </form>

        {/* Booking Requests */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-soft lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              Service Booking Requests ({bookings.length})
            </h2>
            <button
              type="button"
              onClick={loadPortalData}
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading service bookings...
            </div>
          ) : bookings.length === 0 ? (
            <p className="py-12 text-center text-xs text-slate-500">
              No technician booking requests assigned yet.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {bookings.map((b) => (
                <div
                  key={b.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-bold text-brand-800">
                      {b.bookingCode} • Ticket {b.ticketCode}
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-800 ring-1 ring-slate-200">
                      {b.status}
                    </span>
                  </div>

                  <p className="mt-1.5 font-bold text-slate-900">
                    {b.customerName} ({b.customerEmail}) — {b.brand}{' '}
                    {(b.applianceType || '').replace(/_/g, ' ')} {b.model}
                  </p>
                  <p className="mt-1 text-slate-600">{b.issueSummary}</p>
                  {b.preferredDate && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Preferred slot: {b.preferredDate}
                    </p>
                  )}
                  {b.customerNotes && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Customer notes: {b.customerNotes}
                    </p>
                  )}

                  <input
                    type="text"
                    value={notesByBooking[b.id] || ''}
                    onChange={(e) =>
                      setNotesByBooking((prev) => ({ ...prev, [b.id]: e.target.value }))
                    }
                    placeholder="Optional technician update note..."
                    className="mt-2.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={updatingBookingId === b.id}
                      onClick={() => handleBookingTransition(b.id, 'Accepted')}
                      className="rounded-lg bg-brand-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-brand-800"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      disabled={updatingBookingId === b.id}
                      onClick={() => handleBookingTransition(b.id, 'In Service')}
                      className="rounded-lg bg-cyan-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-cyan-700"
                    >
                      Start Service
                    </button>
                    <button
                      type="button"
                      disabled={updatingBookingId === b.id}
                      onClick={() => handleBookingTransition(b.id, 'Completed')}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                    >
                      Complete
                    </button>
                    <button
                      type="button"
                      disabled={updatingBookingId === b.id}
                      onClick={() => handleBookingTransition(b.id, 'Rejected')}
                      className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                    >
                      Reject (Escalate)
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </PortalLayout>
  );
}
