import { Navigate, Outlet } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { BrandLogo } from '@/components/BrandLogo';

function FullScreenAuthLoader() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4">
      <BrandLogo size="lg" />
      <div className="mt-5 flex items-center gap-2 text-sm font-medium text-slate-600">
        <Loader2 className="h-4 w-4 animate-spin text-brand-700" />
        <span>Verifying session...</span>
      </div>
    </div>
  );
}

export function ProtectedRoute() {
  const { user, loading } = useAuth();

  if (loading) {
    return <FullScreenAuthLoader />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <Outlet />;
}

export function PublicAuthRoute() {
  const { user, loading } = useAuth();

  if (loading) {
    return <FullScreenAuthLoader />;
  }

  if (user) {
    if (user.role === 'admin' || user.role === 'shop_owner') {
      return <Navigate to="/admin" replace />;
    }
    if (user.role === 'technician') {
      return <Navigate to="/technician" replace />;
    }
    return <Navigate to="/dashboard" replace />;
  }

  return <Outlet />;
}
