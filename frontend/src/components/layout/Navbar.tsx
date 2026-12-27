'use client';

import Link from 'next/link';
import { LogOut, Radio, Shield, User as UserIcon } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';

export function Navbar() {
  const { user, logout } = useAuth();

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-navy-950/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="flex items-center gap-2 font-bold tracking-tight text-white hover:text-emerald-400 transition-colors"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
              <Radio className="h-4 w-4" />
            </span>
            <span className="text-lg">
              Krikbuzz <span className="text-emerald-400">Live</span>
            </span>
          </Link>

          <nav className="hidden sm:flex items-center gap-4 text-sm text-slate-300" aria-label="Primary navigation">
            <Link href="/" className="hover:text-white transition-colors">
              Matches
            </Link>
            <Link href="/matches/demo" className="hover:text-emerald-400 transition-colors font-medium">
              Live Demo Centre
            </Link>
            {user?.role === 'ADMIN' && (
              <Link
                href="/admin"
                className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 transition-colors"
              >
                <Shield className="h-3.5 w-3.5" />
                Admin
              </Link>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {user ? (
            <div className="flex items-center gap-2.5">
              <div className="hidden sm:flex items-center gap-1.5 rounded-full bg-navy-800 border border-slate-700 px-3 py-1 text-xs text-slate-200">
                <UserIcon className="h-3.5 w-3.5 text-emerald-400" />
                <span>{user.name}</span>
                {user.role === 'ADMIN' && (
                  <span className="ml-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                    ADMIN
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-navy-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Log out</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-navy-800 transition-colors"
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-navy-950 hover:bg-emerald-400 transition-colors"
              >
                Sign up
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
