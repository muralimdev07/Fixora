import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Loader2, Lock, Mail, MapPin, Phone, User, Wrench } from 'lucide-react';
import {
  RESOLVEAI_APPLIANCES,
  RESOLVEAI_BRANDS,
  validateConfirmPassword,
  validateEmail,
  validateFullName,
  validatePassword,
} from '@fixora/shared';
import { AuthLayout } from '@/components/AuthLayout';
import { useAuth } from '@/context/AuthContext';

type SignupRole = 'customer' | 'technician';

export function RegisterPage() {
  const navigate = useNavigate();
  const { registerWithEmail } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [role, setRole] = useState<SignupRole>('customer');
  const [serviceArea, setServiceArea] = useState('');
  const [applianceExpertise, setApplianceExpertise] = useState<string[]>(['washing_machine']);
  const [brandExpertise, setBrandExpertise] = useState<string[]>(['Samsung', 'LG']);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const toggleSelection = (list: string[], value: string, setter: (next: string[]) => void) => {
    setter(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const nameCheck = validateFullName(fullName);
    if (!nameCheck.valid) {
      setError(nameCheck.error || 'Full name is required.');
      return;
    }

    const emailCheck = validateEmail(email);
    if (!emailCheck.valid) {
      setError(emailCheck.error || 'Invalid email address.');
      return;
    }

    if (role === 'technician') {
      if (phone.trim().length < 7) {
        setError('Please provide a valid phone number so customers can reach you.');
        return;
      }
      if (serviceArea.trim().length < 2) {
        setError('Please enter your service area / city.');
        return;
      }
      if (applianceExpertise.length === 0) {
        setError('Select at least one appliance category you service.');
        return;
      }
    }

    const passwordCheck = validatePassword(password, 8);
    if (!passwordCheck.valid) {
      setError(passwordCheck.error || 'Invalid password.');
      return;
    }

    const confirmCheck = validateConfirmPassword(password, confirmPassword);
    if (!confirmCheck.valid) {
      setError(confirmCheck.error || 'Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await registerWithEmail(
        fullName,
        email,
        password,
        role,
        undefined,
        role === 'technician'
          ? {
              phone: phone.trim(),
              serviceArea: serviceArea.trim(),
              applianceExpertise,
              brandExpertise,
            }
          : phone.trim()
            ? { phone: phone.trim() }
            : undefined
      );
      if (role === 'technician') {
        navigate('/technician', { replace: true });
      } else {
        navigate('/dashboard', { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Create your TechCare AI account"
      subtitle="Join as a customer for AI complaint resolution or register as a service technician."
    >
      {error && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs font-medium text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700">Select Mode</label>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {(
              [
                { id: 'customer', label: 'Customer Mode' },
                { id: 'technician', label: 'Technician Mode' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRole(opt.id)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                  role === opt.id
                    ? 'border-brand-600 bg-brand-50 text-brand-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {role === 'technician' && (
          <div className="space-y-3 rounded-xl border border-cyan-200 bg-cyan-50/70 p-3.5 text-xs text-cyan-950">
            <div className="flex items-start gap-2">
              <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-cyan-700" />
              <span>
                Your expertise and service area will be saved in Technician Mode so matching customers can find and book you.
              </span>
            </div>

            <div>
              <label htmlFor="tech-phone" className="block text-[11px] font-semibold text-slate-700">
                Phone Number
              </label>
              <div className="relative mt-1">
                <Phone className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  id="tech-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  disabled={submitting}
                  placeholder="9876543210"
                  className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-brand-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="tech-area" className="block text-[11px] font-semibold text-slate-700">
                Service Area / City
              </label>
              <div className="relative mt-1">
                <MapPin className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  id="tech-area"
                  type="text"
                  value={serviceArea}
                  onChange={(e) => setServiceArea(e.target.value)}
                  disabled={submitting}
                  placeholder="e.g. Chennai Central"
                  className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-brand-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <span className="block text-[11px] font-semibold text-slate-700">
                Appliance Expertise
              </span>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {RESOLVEAI_APPLIANCES.map((app) => {
                  const active = applianceExpertise.includes(app.id);
                  return (
                    <button
                      key={app.id}
                      type="button"
                      onClick={() => toggleSelection(applianceExpertise, app.id, setApplianceExpertise)}
                      className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                        active
                          ? 'border-teal-600 bg-teal-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {app.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <span className="block text-[11px] font-semibold text-slate-700">
                Supported Brands
              </span>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {RESOLVEAI_BRANDS.map((b) => {
                  const active = brandExpertise.includes(b);
                  return (
                    <button
                      key={b}
                      type="button"
                      onClick={() => toggleSelection(brandExpertise, b, setBrandExpertise)}
                      className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                        active
                          ? 'border-slate-800 bg-slate-800 text-white'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {b}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        <div>
          <label htmlFor="register-name" className="block text-xs font-semibold text-slate-700">
            Full name
          </label>
          <div className="relative mt-1.5">
            <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="register-name"
              type="text"
              autoComplete="name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              disabled={submitting}
              placeholder="Alex Morgan"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:opacity-60"
            />
          </div>
        </div>

        <div>
          <label htmlFor="register-email" className="block text-xs font-semibold text-slate-700">
            Email address
          </label>
          <div className="relative mt-1.5">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="register-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={submitting}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:opacity-60"
            />
          </div>
        </div>

        <div>
          <label htmlFor="register-password" className="block text-xs font-semibold text-slate-700">
            Password
          </label>
          <div className="relative mt-1.5">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="register-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
              placeholder="Minimum 8 characters"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:opacity-60"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="register-confirm" className="block text-xs font-semibold text-slate-700">
            Confirm password
          </label>
          <div className="relative mt-1.5">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="register-confirm"
              type={showConfirmPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={submitting}
              placeholder="Re-enter your password"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:opacity-60"
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {submitting ? 'Creating account...' : 'Create Account'}
        </button>
      </form>

      <p className="mt-6 text-center text-xs text-slate-600">
        Already have an account?{' '}
        <Link to="/login" className="font-semibold text-brand-700 hover:underline">
          Sign in instead
        </Link>
      </p>
    </AuthLayout>
  );
}
