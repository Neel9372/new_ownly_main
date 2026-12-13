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
  ensureAmoyNetwork: () => Promise<JsonRpcSigner>;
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

  const ensureAmoyNetwork = useCallback(async (): Promise<JsonRpcSigner> => {
    const ethereum = getEthereum();
    if (!ethereum) {
      throw new Error('MetaMask is not detected.');
    }

    const targetChainHex = `0x${CHAIN_ID.toString(16)}`;
    const currentChainHex = await ethereum.request({ method: 'eth_chainId' });

    if (currentChainHex?.toLowerCase() !== targetChainHex.toLowerCase()) {
      try {
        await ethereum.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: targetChainHex }],
        });
      } catch (switchErr: any) {
        if (switchErr.code === 4902) {
          await ethereum.request({
            method: 'wallet_addEthereumChain',
            params: [{
              chainId: targetChainHex,
              chainName: 'Polygon Amoy Testnet',
              nativeCurrency: { name: 'MATIC', symbol: 'MATIC', decimals: 18 },
              rpcUrls: ['https://polygon-amoy-bor-rpc.publicnode.com', 'https://rpc.ankr.com/polygon_amoy'],
              blockExplorerUrls: ['https://amoy.polygonscan.com'],
            }],
          });
        } else if (switchErr.code === 4001) {
          throw new Error('Please switch MetaMask to Polygon Amoy Testnet (Chain ID 80002) to continue.');
        } else {
          throw switchErr;
        }
      }
    }

    const updatedProvider = new BrowserProvider(ethereum);
    const updatedSigner = await updatedProvider.getSigner();
    setSigner(updatedSigner);
    return updatedSigner;
  }, []);

  const refreshBalance = useCallback(async () => {
    if (!address) {
      setMaticBalance(null);
      return;
    }
    try {
      const ethereum = getEthereum();
      if (ethereum) {
        const currentChainHex = await ethereum.request({ method: 'eth_chainId' });
        if (currentChainHex?.toLowerCase() !== `0x${CHAIN_ID.toString(16)}`.toLowerCase()) {
          setMaticBalance(null);
          return;
        }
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

  // Keep wallet state in sync when user changes account or network in MetaMask
  useEffect(() => {
    const ethereum = getEthereum();
    if (!ethereum?.on) return;

    const handleAccountsChanged = async (accounts: string[]) => {
      if (!accounts || accounts.length === 0) {
        setAddress(null);
        setSigner(null);
        setMaticBalance(null);
        return;
      }
      try {
        const provider = new BrowserProvider(ethereum);
        const s = await provider.getSigner();
        setAddress(accounts[0]);
        setSigner(s);
      } catch {
        setAddress(accounts[0]);
      }
    };

    const handleChainChanged = async () => {
      if (!address) return;
      try {
        const provider = new BrowserProvider(ethereum);
        const s = await provider.getSigner();
        setSigner(s);
        await refreshBalance();
      } catch {
        setMaticBalance(null);
      }
    };

    ethereum.on('accountsChanged', handleAccountsChanged);
    ethereum.on('chainChanged', handleChainChanged);
    return () => {
      ethereum.removeListener?.('accountsChanged', handleAccountsChanged);
      ethereum.removeListener?.('chainChanged', handleChainChanged);
    };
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


      // Switch to or add Polygon Amoy network in MetaMask
      const s = await ensureAmoyNetwork();
      const addr = accounts[0] || (await s.getAddress());

      setSigner(s);
      setAddress(addr);

      // Fetch balance safely on Polygon Amoy
      try {
        const updatedProvider = new BrowserProvider(ethereum);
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
  }, [ensureAmoyNetwork]);

  const disconnect = useCallback(() => {
    setAddress(null);
    setSigner(null);
    setMaticBalance(null);
  }, []);

  return (
    <WalletContext.Provider value={{ address, signer, maticBalance, isConnecting, connect, disconnect, refreshBalance, ensureAmoyNetwork }}>
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error('useWallet must be used within WalletProvider');
  return ctx;
}
