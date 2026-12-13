'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useWallet } from '@/context/WalletContext';
import { investmentsAPI } from '@/lib/api';
import { formatINR, shortenAddress } from '@/lib/constants';
import type { Investment, PortfolioSummary } from '@/types';
import { TrendingUp, Coins, Calendar, ArrowDownRight, Wallet as WalletIcon, ArrowUpRight } from 'lucide-react';
import PageHeader from '@/components/PageHeader';

export default function PortfolioPage() {
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const { address } = useWallet();
  
  const [portfolio, setPortfolio] = useState<Investment[]>([]);
  const [summary, setSummary] = useState<PortfolioSummary>({ 
    total_invested: 0, 
    total_tokens_owned: 0, 
    total_properties: 0,
    total_current_value: 0,
    total_pl: 0,
    total_return_percentage: 0,
    average_yield: null,
    weighted_yield: null,
    total_yield_yr: 0,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      router.push('/login');
      return;
    }
    fetchPortfolio();
  }, [user, isLoading, router]);

  const fetchPortfolio = async () => {
    try {
      const res = await investmentsAPI.getPortfolio();
      setPortfolio(res.data.portfolio || []);
      setSummary(res.data.summary || {
        total_invested: 0,
        total_tokens_owned: 0,
        total_properties: 0,
      });
    } catch (err) {
      console.error('Failed to fetch portfolio', err);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-8 h-8 rounded-full border-2 border-t-transparent animate-spin" style={{ borderColor: 'var(--gold)', borderTopColor: 'transparent' }} />
          <span className="uppercase-label text-[10px]">Loading portfolio...</span>
        </div>
      </div>
    );
  }

  // Safe numerical calculations derived from database-backed API
  const totalInvested = Number(summary.total_invested) || 0;
  const totalCurrentValue = summary.total_current_value !== undefined 
    ? Number(summary.total_current_value) 
    : portfolio.reduce((acc, inv) => {
        const val = inv.current_value !== undefined 
          ? Number(inv.current_value) 
          : (Number(inv.tokens_owned) * (Number(inv.current_nav || inv.token_price) || 0));
        return acc + (isNaN(val) ? 0 : val);
      }, 0);

  const totalYieldYr = summary.total_yield_yr !== undefined
    ? Number(summary.total_yield_yr)
    : portfolio.reduce((acc, inv) => acc + (Number(inv.estimated_annual_return) || 0), 0);

  const plValue = summary.total_pl !== undefined
    ? Number(summary.total_pl)
    : (totalCurrentValue - totalInvested);

  const plPercentage = summary.total_return_percentage !== undefined
    ? Number(summary.total_return_percentage)
    : (totalInvested > 0 ? (plValue / totalInvested) * 100 : 0);

  const plColor = plValue > 0 ? 'var(--green)' : plValue < 0 ? 'var(--red)' : 'var(--text-secondary)';

  return (
    <div className="page-container py-16 pb-24">
      <PageHeader
        breadcrumb={`WALLET · ${address ? shortenAddress(address).toUpperCase() : 'NOT CONNECTED'}`}
        heading="Your"
        goldText="portfolio"
      />

      {/* ═══════════ STATS GRID ═══════════ */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-12">
        {/* Large Card (Left 50%) */}
        <div className="ownly-card flex flex-col justify-between">
          <div>
            <span className="uppercase-label text-[10px]">TOTAL PORTFOLIO VALUE</span>
            <div className="font-heading font-bold text-5xl text-white mt-2">
              {formatINR(totalCurrentValue > 0 ? totalCurrentValue : totalInvested)}
            </div>
            {totalInvested > 0 && (
              <div className="flex items-center gap-1 mt-2 text-sm font-semibold" style={{ color: plColor }}>
                <TrendingUp size={16} className={plValue < 0 ? 'rotate-180' : ''} />
                {plValue > 0 ? '+' : ''}{formatINR(plValue)} ({plValue > 0 ? '+' : ''}{plPercentage.toFixed(1)}%)
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-4 pt-6 mt-6 border-t border-[var(--border-card)]">
            <div>
              <span className="uppercase-label text-[10px]">INVESTED</span>
              <div className="font-heading font-semibold text-white mt-1 text-lg">
                {formatINR(totalInvested)}
              </div>
            </div>
            <div>
              <span className="uppercase-label text-[10px]">YIELD (YR)</span>
              <div className="font-heading font-semibold mt-1 text-lg" style={{ color: 'var(--gold)' }}>
                {formatINR(totalYieldYr)}
              </div>
            </div>
            <div>
              <span className="uppercase-label text-[10px]">HOLDINGS</span>
              <div className="font-heading font-semibold text-white mt-1 text-lg">
                {summary.total_properties}
              </div>
            </div>
          </div>
        </div>

        {/* 6 Smaller Stat Cards in 2x3 grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <div className="ownly-card !p-4 flex flex-col justify-between">
            <div className="flex justify-between items-start">
              <span className="uppercase-label text-[9px]">TOKENS HELD</span>
              <Coins size={14} style={{ color: 'var(--text-muted)' }} />
            </div>
            <div className="font-heading font-bold text-2xl text-white mt-2">{summary.total_tokens_owned}</div>
          </div>

          <div className="ownly-card !p-4 flex flex-col justify-between">
            <div className="flex justify-between items-start">
              <span className="uppercase-label text-[9px]">AVG YIELD</span>
              <TrendingUp size={14} style={{ color: 'var(--text-muted)' }} />
            </div>
            <div className="font-heading font-bold text-2xl mt-2" style={{ color: 'var(--gold)' }}>
              {(() => {
                const avg = summary.average_yield ?? (
                  portfolio.length > 0
                    ? (() => {
                        const validYields = portfolio
                          .map(p => Number(p.gross_yield))
                          .filter(y => !isNaN(y) && y > 0);
                        return validYields.length > 0
                          ? validYields.reduce((a, b) => a + b, 0) / validYields.length
                          : null;
                      })()
                    : null
                );
                return avg !== null && !isNaN(avg) ? `${avg.toFixed(1)}%` : 'N/A';
              })()}
            </div>
          </div>

          <div className="ownly-card !p-4 flex flex-col justify-between">
            <div className="flex justify-between items-start">
              <span className="uppercase-label text-[9px]">NEXT EXIT WINDOW</span>
              <Calendar size={14} style={{ color: 'var(--text-muted)' }} />
            </div>
            <div className="font-heading font-bold text-xl text-white mt-2">Apr 14</div>
          </div>

          <div className="ownly-card !p-4 flex flex-col justify-between">
            <div className="flex justify-between items-start">
              <span className="uppercase-label text-[9px]">QUARTER NAV</span>
              <ArrowUpRight size={14} style={{ color: 'var(--text-muted)' }} />
            </div>
            <div className="font-heading font-bold text-2xl mt-2" style={{ color: plValue >= 0 ? 'var(--green)' : 'var(--red)' }}>
              {plPercentage >= 0 ? '+' : ''}{plPercentage.toFixed(2)}%
            </div>
          </div>

          <div className="ownly-card !p-4 flex flex-col justify-between">
            <div className="flex justify-between items-start">
              <span className="uppercase-label text-[9px]">PENDING PAYOUTS</span>
              <ArrowDownRight size={14} style={{ color: 'var(--text-muted)' }} />
            </div>
            <div className="font-heading font-bold text-xl text-white mt-2">₹4.8K</div>
          </div>

          <div className="ownly-card !p-4 flex flex-col justify-between">
            <div className="flex justify-between items-start">
              <span className="uppercase-label text-[9px]">WALLET LIQUID</span>
              <WalletIcon size={14} style={{ color: 'var(--text-muted)' }} />
            </div>
            <div className="font-heading font-bold text-xl text-white mt-2">₹15.4K</div>
          </div>
        </div>
      </div>

      {/* ═══════════ HOLDINGS TABLE ═══════════ */}
      <div className="mb-6 flex justify-between items-end">
        <h2 className="font-heading font-bold text-2xl text-white">Holdings</h2>
        <Link href="/marketplace" className="text-xs font-semibold no-underline flex items-center gap-1" style={{ color: 'var(--gold)' }}>
          Add more <ArrowUpRight size={14} />
        </Link>
      </div>

      <div className="ownly-card !p-0 overflow-hidden overflow-x-auto">
        <table className="ownly-table min-w-[800px]">
          <thead>
            <tr>
              <th className="pl-6">PROPERTY</th>
              <th>TOKENS</th>
              <th>INVESTED</th>
              <th>CURRENT VALUE</th>
              <th className="pr-6">P/L</th>
            </tr>
          </thead>
          <tbody>
            {portfolio.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-center py-12 text-[var(--text-secondary)]">
                  You don&apos;t have any investments yet.
                </td>
              </tr>
            ) : (
              portfolio.map((inv) => {
                const cv = Number(
                  inv.current_value !== undefined 
                    ? inv.current_value 
                    : (Number(inv.tokens_owned) * (Number(inv.current_nav || inv.token_price) || 0))
                );
                const invested = Number(inv.invested_amount) || 0;
                const pl = Number(inv.unrealized_pl !== undefined ? inv.unrealized_pl : (cv - invested));
                const plPct = Number(
                  inv.return_percentage !== undefined 
                    ? inv.return_percentage 
                    : (invested > 0 ? (pl / invested) * 100 : 0)
                );
                const navPerToken = Number(
                  inv.current_nav || (inv.tokens_owned > 0 ? cv / inv.tokens_owned : inv.token_price || 0)
                );
                const rowPlColor = pl > 0 ? 'var(--green)' : pl < 0 ? 'var(--red)' : 'var(--text-secondary)';

                return (
                  <tr key={inv.id} className="transition-colors hover:bg-[var(--bg-card-hover)]">
                    <td className="pl-6">
                      <div className="flex items-center gap-4">
                        <div 
                          className="w-10 h-10 rounded-full bg-cover bg-center shrink-0 border border-[var(--border-card)]"
                          style={{ backgroundImage: `url(${inv.image_url || 'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?w=100&q=80'})` }}
                        />
                        <div>
                          <Link href={`/marketplace/${inv.property_id}`} className="font-heading font-semibold text-white no-underline hover:text-[var(--gold)] transition-colors">
                            {inv.title}
                          </Link>
                          <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {inv.location?.split(',')[0]} · {inv.property_type}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="font-mono text-sm">{inv.tokens_owned}</td>
                    <td className="text-sm font-medium">{formatINR(invested)}</td>
                    <td className="text-sm">
                      <div className="font-medium text-white">{formatINR(cv)}</div>
                      <div className="text-[11px] text-[var(--text-secondary)] font-mono">
                        {formatINR(navPerToken)}/token
                      </div>
                    </td>
                    <td className="pr-6">
                      <div className="flex flex-col items-start">
                        <span className="text-sm font-semibold" style={{ color: rowPlColor }}>
                          {pl > 0 ? '+' : ''}{formatINR(pl)}
                        </span>
                        <span className="text-xs font-medium" style={{ color: rowPlColor }}>
                          {pl > 0 ? '+' : ''}{plPct.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

