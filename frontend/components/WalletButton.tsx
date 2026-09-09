'use client';

import { useWallet } from '@/context/WalletContext';
import { useAuth } from '@/context/AuthContext';
import { authAPI } from '@/lib/api';
import { Wallet, ExternalLink, Droplet } from 'lucide-react';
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
    return (
      <div className="flex items-center gap-2">
        <a
          href="https://faucet.polygon.technology/"
          target="_blank"
          rel="noopener noreferrer"
          title="Get free Polygon Amoy testnet MATIC for gas fees"
          className="btn-outline !py-1.5 !px-3 text-xs flex items-center gap-1 hover:border-purple-400 hover:text-purple-300 transition-colors"
        >
          <Droplet size={12} className="text-purple-400" />
          <span className="font-mono">{maticBalance !== null ? `${maticBalance} MATIC` : 'Faucet'}</span>
        </a>

        <button className="btn-outline !py-2 !px-4 text-xs font-mono flex items-center gap-1.5">
          <Wallet size={14} className="text-[var(--gold)]" />
          {shortenAddress(address)}
        </button>
      </div>
    );
  }

  const isLoading = isConnecting || syncing;

  return (
    <button
      onClick={handleConnect}
      disabled={isLoading}
      className="btn-outline !py-2 !px-4 text-xs"
    >
      <Wallet size={14} />
      {isLoading ? 'Connecting...' : 'Connect Wallet'}
    </button>
  );
}
