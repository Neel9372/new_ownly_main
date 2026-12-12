'use client';

import { useWallet } from '@/context/WalletContext';
import { useAuth } from '@/context/AuthContext';
import { authAPI } from '@/lib/api';
import { Wallet } from 'lucide-react';
import { shortenAddress } from '@/lib/constants';
import { useState } from 'react';

export default function WalletButton() {
  const { address, maticBalance, isConnecting, connect } = useWallet();
  const { refreshUser } = useAuth();
  const [syncing, setSyncing] = useState(false);

  const handleConnect = async () => {
    try {
      const addr = await connect();
      if (addr) {
        setSyncing(true);
        await authAPI.connectWallet(addr);
        await refreshUser();
      }
    } catch (err: any) {
      console.error("Wallet sync failed:", err);
      alert(err.response?.data?.error || "Failed to link wallet to your account. It might be linked to another user.");
    } finally {
      setSyncing(false);
    }
  };

  if (address) {
    // One compact pill: address + balance. The faucet link lives in the account menu.
    return (
      <div
        className="hidden sm:inline-flex items-center gap-2.5 h-10 pl-3 pr-4 rounded-full text-xs"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border-input)' }}
        title={address}
      >
        <span className="w-2 h-2 rounded-full" style={{ background: 'var(--green)' }} aria-hidden />
        <span className="font-mono text-white">{shortenAddress(address)}</span>
        {maticBalance !== null && (
          <>
            <span className="w-px h-4" style={{ background: 'var(--border-hover)' }} aria-hidden />
            <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>{maticBalance} MATIC</span>
          </>
        )}
      </div>
    );
  }

  const isLoading = isConnecting || syncing;

  return (
    <button
      onClick={handleConnect}
      disabled={isLoading}
      className="btn-outline !h-10 !py-0 !px-4 text-xs whitespace-nowrap"
    >
      <Wallet size={14} className="text-[var(--gold)]" />
      {isLoading ? 'Connecting…' : <><span className="hidden md:inline">Connect&nbsp;</span>Wallet</>}
    </button>
  );
}
