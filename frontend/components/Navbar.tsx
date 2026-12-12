'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useWallet } from '@/context/WalletContext';
import { NAV_LINKS, shortenAddress } from '@/lib/constants';
import { Sparkles, Menu, X, ChevronDown, LogOut, Droplet, Wallet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import WalletButton from '@/components/WalletButton';

const FAUCET_URL = 'https://faucet.polygon.technology/';

export default function Navbar() {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const { address, maticBalance } = useWallet();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Filter nav links based on role
  const visibleLinks = NAV_LINKS.filter(link => {
    if (link.href === '/admin' && user?.role !== 'ADMIN') return false;
    if (link.href === '/builder' && user?.role !== 'BUILDER' && user?.role !== 'ADMIN') return false;
    return true;
  });

  const isActive = (href: string) =>
    pathname === href || (href !== '/' && pathname.startsWith(href));

  // Close menus on route change (adjust state during render, no effect needed)
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMobileOpen(false);
    setMenuOpen(false);
  }

  // Close account menu on outside click / Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const initials = user
    ? `${user.fname?.[0] ?? ''}${user.lname?.[0] ?? ''}`.toUpperCase() || 'U'
    : '';
  const roleLabel = user?.role === 'USER' ? 'Investor' : user?.role ? user.role.charAt(0) + user.role.slice(1).toLowerCase() : '';

  return (
    <nav className="sticky top-0 z-50 w-full"
         style={{
           background: 'rgba(10, 10, 10, 0.9)',
           backdropFilter: 'blur(24px)',
           WebkitBackdropFilter: 'blur(24px)',
           borderBottom: '1px solid var(--border-card)',
         }}>
      <div className="page-container flex items-center justify-between gap-6 h-[72px]">
        {/* Logo */}
        <Link href="/" className="flex items-center gap-3 no-underline shrink-0">
          <div className="w-9 h-9 rounded-full border-2 flex items-center justify-center"
               style={{ borderColor: 'var(--gold)' }}>
            <div className="w-3.5 h-3.5 rounded-full" style={{ background: 'var(--gold)' }} />
          </div>
          <span className="font-heading text-lg font-bold tracking-tight text-white">
            OWN<span style={{ color: 'var(--gold)' }}>·</span>LY
          </span>
        </Link>

        {/* Center nav links — desktop only (xl+) so they never get squeezed */}
        <div className="hidden xl:flex items-center gap-1 min-w-0">
          {visibleLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={`nav-link ${isActive(link.href) ? 'active' : ''}`}
              aria-current={isActive(link.href) ? 'page' : undefined}
            >
              {link.label}
            </Link>
          ))}
        </div>

        {/* Right side */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <>
              <WalletButton />

              {/* Account menu: name, role, faucet, logout */}
              <div className="relative" ref={menuRef}>
                <button
                  onClick={() => setMenuOpen(o => !o)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label="Account menu"
                  className="flex items-center gap-2 h-10 pl-1 pr-2.5 rounded-full cursor-pointer transition-colors"
                  style={{
                    background: menuOpen ? 'var(--bg-card-hover)' : 'var(--bg-card)',
                    border: '1px solid var(--border-input)',
                  }}
                >
                  <span className="w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold text-black"
                        style={{ background: 'var(--gold)' }}>
                    {initials}
                  </span>
                  <ChevronDown size={14} className="text-[var(--text-secondary)] transition-transform"
                               style={{ transform: menuOpen ? 'rotate(180deg)' : 'none' }} />
                </button>

                {menuOpen && (
                  <div role="menu"
                       className="absolute right-0 mt-2 w-64 rounded-2xl p-2"
                       style={{ background: 'var(--bg-card)', border: '1px solid var(--border-input)', boxShadow: 'var(--shadow-card-lg)' }}>
                    <div className="px-3 py-3">
                      <div className="text-sm font-semibold text-white truncate">{user.fname} {user.lname}</div>
                      <div className="text-xs truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>{user.email}</div>
                      <span className="inline-block mt-2 text-[10px] font-semibold tracking-wider uppercase px-2 py-0.5 rounded-full"
                            style={{ background: 'rgba(245,166,35,0.1)', color: 'var(--gold)' }}>
                        {roleLabel}
                      </span>
                    </div>

                    {address && (
                      <div className="sm:hidden mx-1 mb-1 px-3 py-2 rounded-xl flex items-center gap-2 text-xs font-mono"
                           style={{ background: 'var(--bg-input)' }}>
                        <Wallet size={13} className="text-[var(--gold)]" />
                        <span className="text-white">{shortenAddress(address)}</span>
                        {maticBalance !== null && <span style={{ color: 'var(--text-secondary)' }}>· {maticBalance} MATIC</span>}
                      </div>
                    )}

                    <div className="h-px my-1" style={{ background: 'var(--border-card)' }} />

                    <a href={FAUCET_URL} target="_blank" rel="noopener noreferrer" role="menuitem"
                       className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm no-underline transition-colors hover:bg-white/[0.04]"
                       style={{ color: 'rgba(255,255,255,0.8)' }}>
                      <Droplet size={15} className="text-purple-400" />
                      Get test MATIC
                    </a>
                    <button onClick={logout} role="menuitem"
                            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-left cursor-pointer border-none bg-transparent transition-colors hover:bg-red-500/10"
                            style={{ color: 'var(--red)' }}>
                      <LogOut size={15} />
                      Log out
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <Link href="/login" className="nav-link hidden sm:inline-flex">
                Sign in
              </Link>
              <Link href="/signup" className="btn-gold !h-10 !py-0 !px-5 text-[13px] no-underline">
                Get started
                <Sparkles size={14} />
              </Link>
            </>
          )}

          {/* Mobile / tablet menu toggle */}
          <button
            className="xl:hidden w-10 h-10 flex items-center justify-center rounded-full cursor-pointer"
            style={{ background: 'var(--bg-card)', border: '1px solid var(--border-input)', color: '#fff' }}
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {/* Mobile / tablet dropdown */}
      {mobileOpen && (
        <div className="xl:hidden border-t" style={{ borderColor: 'var(--border-card)', background: 'var(--bg-page)' }}>
          <div className="page-container py-4 grid grid-cols-1 sm:grid-cols-2 gap-1">
            {visibleLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="px-4 py-3 rounded-xl text-sm font-medium no-underline transition-colors"
                style={{
                  background: isActive(link.href) ? 'rgba(245,166,35,0.1)' : 'transparent',
                  color: isActive(link.href) ? 'var(--gold)' : 'rgba(255,255,255,0.75)',
                }}
              >
                {link.label}
              </Link>
            ))}
            {!user && (
              <Link href="/login" className="sm:hidden px-4 py-3 rounded-xl text-sm font-medium no-underline"
                    style={{ color: 'rgba(255,255,255,0.75)' }}>
                Sign in
              </Link>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}
