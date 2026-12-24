import { Link } from 'react-router-dom';
import { Info } from 'lucide-react';
import { BRAND } from '@fixora/shared';
import { AuthLayout } from '@/components/AuthLayout';

export function ForgotPasswordPage() {
  return (
    <AuthLayout
      title="Account password help"
      subtitle="Password recovery instructions for TechCare AI MySQL-backed accounts."
    >
      <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />
        <div>
          <p className="font-semibold text-slate-900">Email reset links are not enabled yet</p>
          <p className="mt-1">
            TechCare AI uses secure MySQL + JWT authentication on this server without external SMTP
            email delivery configured. Contact your TechCare AI administrator at{' '}
            <span className="font-semibold">{BRAND.supportEmail}</span> to reset credentials or
            register a new account for testing.
          </p>
        </div>
      </div>

      <div className="mt-6 flex flex-col gap-2">
        <Link
          to="/login"
          className="inline-flex w-full items-center justify-center rounded-xl bg-brand-700 px-4 py-3 text-sm font-semibold text-white hover:bg-brand-800"
        >
          Return to Sign In
        </Link>
        <Link
          to="/register"
          className="inline-flex w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          Create New Account
        </Link>
      </div>
    </AuthLayout>
  );
}
