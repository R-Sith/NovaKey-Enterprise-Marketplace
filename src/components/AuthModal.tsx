import { useEffect } from 'react';
import { Shield, X } from 'lucide-react';
import { AuthWorkbench } from './AuthWorkbench';
import type { SignedInUser } from '../utils/roles';

interface AuthModalProps {
  open: boolean;
  initialMode?: 'login' | 'register';
  onClose: () => void;
  onAuthChange: (user: SignedInUser | null) => void;
}

export function AuthModal({
  open,
  initialMode = 'login',
  onClose,
  onAuthChange,
}: AuthModalProps) {
  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={onClose}
    >
      <div
        className="relative max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-zinc-700/80 bg-[#1B1E26] text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-700/70 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Shield className="h-4 w-4 text-[#3898FF]" />
            <h2
              id="auth-modal-title"
              className="font-display text-base font-bold tracking-tight text-white"
            >
              Welcome to NovaKey
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6">
          <AuthWorkbench initialMode={initialMode} onAuthChange={onAuthChange} />
        </div>
      </div>
    </div>
  );
}
