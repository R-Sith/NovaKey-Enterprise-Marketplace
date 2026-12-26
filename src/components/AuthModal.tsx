import { useEffect } from 'react';
import { Shield, X } from 'lucide-react';
import { AuthWorkbench } from './AuthWorkbench';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthChange: (user: { username: string; email: string } | null) => void;
}

export function AuthModal({ open, onClose, onAuthChange }: AuthModalProps) {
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={onClose}
    >
      <div
        className="relative max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#11141C]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <Shield className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h2
              id="auth-modal-title"
              className="font-display text-base font-semibold text-zinc-950 dark:text-white"
            >
              NovaKey Account &amp; Security
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6">
          <AuthWorkbench onAuthChange={onAuthChange} />
        </div>
      </div>
    </div>
  );
}
