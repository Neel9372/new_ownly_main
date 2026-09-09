'use client';

import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { BrowserProvider, JsonRpcSigner, formatEther } from 'ethers';
import { CHAIN_ID } from '@/lib/constants';
import { useAuth } from './AuthContext';

interface WalletContextType {
  address: string | null;
  signer: JsonRpcSigner | null;
  maticBalance: string | null;
  isConnecting: boolean;
  connect: () => Promise<string>;
  disconnect: () => void;
  refreshBalance: () => Promise<void>;
}

const WalletContext = createContext<WalletContextType | undefined>(undefined);

function getEthereum(): any {
  if (typeof window === 'undefined') return null;
  const anyWindow = window as any;
  if (anyWindow.ethereum) {
    if (anyWindow.ethereum.providers?.length) {
      return anyWindow.ethereum.providers.find((p: any) => p.isMetaMask) || anyWindow.ethereum;
    }
    return anyWindow.ethereum;
  }
  return null;
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [address, setAddress] = useState<string | null>(null);
  const [signer, setSigner] = useState<JsonRpcSigner | null>(null);
  const [maticBalance, setMaticBalance] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);

  const refreshBalance = useCallback(async () => {
    if (!address) {
      setMaticBalance(null);
      return;
    }
    try {
      const ethereum = getEthereum();
      if (ethereum) {
        const provider = new BrowserProvider(ethereum);
        const balWei = await provider.getBalance(address);
        const formatted = Number(formatEther(balWei)).toFixed(3);
        setMaticBalance(formatted);
      }
    } catch {
      // Catch RPC rate-limit errors silently so they don't break UI
    }
  }, [address]);

  // Reset wallet state when user logs out
  useEffect(() => {
    if (!user) {
      setAddress(null);
      setSigner(null);
      setMaticBalance(null);
    }
  }, [user]);

  useEffect(() => {
    if (address) {
      refreshBalance();
    }
  }, [address, refreshBalance]);

  const connect = useCallback(async (): Promise<string> => {
    const ethereum = getEthereum();

    if (!ethereum) {
      window.open('https://metamask.io/download/', '_blank');
      alert('MetaMask is not detected. Please install the MetaMask browser extension and refresh this page.');
      return '';
    }

    setIsConnecting(true);
    try {
      // Force MetaMask extension pop-up modal window to appear on screen
      try {
        await ethereum.request({
          method: 'wallet_requestPermissions',
          params: [{ eth_accounts: {} }],
        });
      } catch (permErr: any) {
        if (permErr.code === 4001) {
          console.log('User cancelled wallet connection modal');
          return '';
        }
      }

      // Fetch accounts after popup modal confirmation
      const accounts = await ethereum.request({ method: 'eth_requestAccounts' });
      if (!accounts || accounts.length === 0) {
        return '';
      }


      const provider = new BrowserProvider(ethereum);

      // Update or add working Polygon Amoy network RPC in MetaMask
      try {
        await ethereum.request({
          method: 'wallet_addEthereumChain',
          params: [{
            chainId: `0x${CHAIN_ID.toString(16)}`,
            chainName: 'Polygon Amoy Testnet',
            nativeCurrency: { name: 'MATIC', symbol: 'MATIC', decimals: 18 },
            rpcUrls: ['https://polygon-amoy.drpc.org', 'https://rpc.ankr.com/polygon_amoy'],
            blockExplorerUrls: ['https://amoy.polygonscan.com'],
          }],
        });
      } catch {
        // Continue if network is already added or user rejects switch
      }


      const updatedProvider = new BrowserProvider(ethereum);
      const s = await updatedProvider.getSigner();
      const addr = accounts[0] || (await s.getAddress());

      setSigner(s);
      setAddress(addr);

      // Fetch balance safely
      try {
        const balWei = await updatedProvider.getBalance(addr);
        setMaticBalance(Number(formatEther(balWei)).toFixed(3));
      } catch {
        setMaticBalance('0.000');
      }

      return addr;
    } catch (err: any) {
      if (err.code === 4001) {
        console.log('User cancelled wallet connection');
      } else {
        console.error('Wallet connection error:', err);
      }
      return '';
    } finally {
      setIsConnecting(false);
    }
  }, []);

  const disconnect = useCallback(() => {
    setAddress(null);
    setSigner(null);
    setMaticBalance(null);
  }, []);

  return (
    <WalletContext.Provider value={{ address, signer, maticBalance, isConnecting, connect, disconnect, refreshBalance }}>
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error('useWallet must be used within WalletProvider');
  return ctx;
}
