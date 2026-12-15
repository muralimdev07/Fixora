import { AlertTriangle } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';

export function FirebaseSetupBanner() {
  const { isConfigured, missingConfigVars } = useAuth();

  if (isConfigured) return null;

  return (
    <div
      role="alert"
      className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-left text-xs text-amber-900"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <div>
          <p className="font-semibold">Firebase credentials required for live authentication</p>
          <p className="mt-1 text-amber-800 leading-relaxed">
            Copy <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">apps/web/.env.example</code>{' '}
            to <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">apps/web/.env</code> and add:{' '}
            <span className="font-mono font-medium">{missingConfigVars.join(', ')}</span>.
          </p>
        </div>
      </div>
    </div>
  );
}
