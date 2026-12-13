'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { propertiesAPI, investmentsAPI, authAPI } from '@/lib/api';
import { useWallet } from '@/context/WalletContext';
import { useAuth } from '@/context/AuthContext';
import { investOnChain } from '@/lib/contracts';
import { formatINR, PROPERTY_IMAGES } from '@/lib/constants';
import type { PropertyDetail } from '@/types';
import Badge from '@/components/Badge';
import ProgressBar from '@/components/ProgressBar';
import GoldButton from '@/components/GoldButton';
import { ChevronLeft, MapPin, CheckCircle2 } from 'lucide-react';

export default function PropertyDetailPage() {
  const params = useParams();
  const router = useRouter();
  const propertyId = Number(params.id);
  
  const { user } = useAuth();
  const { signer, connect, ensureAmoyNetwork, refreshBalance } = useWallet();

  const [data, setData] = useState<PropertyDetail | null>(null);
  const [loading, setLoading] = useState(true);
  
  const [investAmount, setInvestAmount] = useState<number>(0);
  const [isInvesting, setIsInvesting] = useState(false);
  const [investError, setInvestError] = useState('');
  const [investSuccess, setInvestSuccess] = useState('');

  useEffect(() => {
    fetchProperty();
  }, [propertyId]);

  const fetchProperty = async () => {
    try {
      const res = await propertiesAPI.getById(propertyId);
      setData(res.data);
      if (res.data.funding?.token_price) {
        setInvestAmount(Number(res.data.funding.token_price));
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleInvest = async () => {
    setInvestError('');
    setInvestSuccess('');

    if (!user) {
      router.push('/login');
      return;
    }

    if (user.kyc_status !== 'VERIFIED') {
      router.push('/kyc');
      return;
    }

    // Get a signer — either from context or by connecting wallet
    let activeSigner = signer;
    if (!activeSigner) {
      try {
        const addr = await connect();
        if (!addr) {
          alert('Wallet connection was cancelled or failed. Please try again.');
          return;
        }
        // connect() updates React state async, but we need the signer NOW.
        // Create a fresh signer from the browser provider directly.
        const ethereum = (window as any).ethereum;
        if (ethereum) {
          const { BrowserProvider } = await import('ethers');
          const provider = new BrowserProvider(ethereum);
          activeSigner = await provider.getSigner();
        }
      } catch (err: any) {
        alert(err.message || 'Wallet connection failed');
        return;
      }
    }

    if (!activeSigner) {
      alert('Could not get wallet signer. Please refresh and try again.');
      return;
    }

    // Ensure MetaMask is on Polygon Amoy Testnet before sending transaction
    try {
      activeSigner = await ensureAmoyNetwork();
    } catch (netErr: any) {
      setInvestError(netErr?.message || 'Please switch MetaMask to Polygon Amoy Testnet (Chain ID 80002).');
      return;
    }

    try {
      const address = await activeSigner.getAddress();
      await authAPI.connectWallet(address);
    } catch (e: any) {
      console.error("Failed to sync wallet with backend", e);
      alert(e.response?.data?.error || "Failed to sync wallet. It might be linked to another account.");
      return;
    }

    const tokenPrice = Number(data!.funding?.token_price || 0);
    if (tokenPrice <= 0) {
      setInvestError('Invalid token price.');
      return;
    }
    const tokensToBuy = Math.floor(investAmount / tokenPrice);
    if (tokensToBuy <= 0) {
      setInvestError('Investment amount must be at least 1 token price.');
      return;
    }

    setIsInvesting(true);

    try {
      const demoMaticAmount = (tokensToBuy * 0.00105).toFixed(5);
      const onChainId = (data!.property as any)?.on_chain_property_id || null;

      if (!onChainId) {
        setInvestError("This property has not been deployed on-chain yet.");
        return;
      }

      // 1. Invoke MetaMask Smart Contract Transaction (Pops up MetaMask Window)
      const receipt = await investOnChain(activeSigner, propertyId, demoMaticAmount, Number(onChainId), tokensToBuy);
      
      if (!receipt || !receipt.hash) {
        throw new Error("MetaMask did not return a valid transaction hash.");
      }

      const txHash = receipt.hash;

      // 2. Report & record real transaction hash in Backend DB
      await investmentsAPI.invest({
        property_id: propertyId,
        tokens_to_buy: tokensToBuy,
        transaction_hash: txHash,
      });

      setInvestSuccess(txHash);
      fetchProperty(); // Refresh data
      refreshBalance();
      
    } catch (err: any) {
      console.error("Investment Error:", err);
      let errorMsg = err.response?.data?.error || err.message || 'Investment failed';
      
      if (err.code === 4001 || err.code === 'ACTION_REJECTED' || errorMsg.includes('user rejected') || errorMsg.includes('User denied')) {
        errorMsg = 'Transaction cancelled in MetaMask.';
      } else if (errorMsg.toLowerCase().includes('insufficient funds')) {
        errorMsg = 'Insufficient testnet MATIC on Polygon Amoy for gas/investment. Use the Faucet button in the top navigation to get free testnet MATIC!';
      }

      setInvestError(errorMsg);
    } finally {
      setIsInvesting(false);
    }
  };



  if (loading) {
    return <div className="min-h-screen flex items-center justify-center">Loading...</div>;
  }

  if (!data) {
    return <div className="min-h-screen flex items-center justify-center">Property not found.</div>;
  }

  const property = data.property || {};
  const financials = data.financials || {};
  const funding = data.funding || {};
  const leasing = data.leasing || {};
  const imgUrl = data.media?.image_url || PROPERTY_IMAGES[propertyId % PROPERTY_IMAGES.length];
  const model = property.source === 'BUILDER' ? 'BUILDER RAISE' : 'RENTAL SPV';

  // Fallbacks to prevent NaN display
  const tokenPriceNum = Number(funding.token_price) || 1000;
  const totalTokensNum = Number(funding.total_tokens) || 5000;
  const valNum = Number(financials.property_price) || (tokenPriceNum * totalTokensNum);
  const grossYieldNum = Number(financials.gross_yield) || 8.5;
  const appreciationNum = Number(financials.annual_appreciation) || 5.2;
  const fundedPctNum = Number(funding.funding_percentage) || 0;

  return (
    <div className="pb-28">
      {/* ═══════════ HERO HEADER ═══════════ */}
      <div 
        className="relative w-full h-[60vh] min-h-[400px] flex flex-col justify-end pb-16"
        style={{
          backgroundImage: `linear-gradient(to top, var(--bg-page) 0%, rgba(10,10,10,0.6) 50%, rgba(0,0,0,0.8) 100%), url(${imgUrl})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      >
        <div className="absolute top-8 left-8 lg:left-12">
          <Link href="/marketplace" className="inline-flex items-center gap-2 text-sm text-white no-underline hover:text-[var(--gold)] transition-colors">
            <ChevronLeft size={16} /> Back to Marketplace
          </Link>
        </div>

        <div className="page-container relative z-10 flex flex-col md:flex-row justify-between items-end gap-10">
          <div>
            <div className="flex gap-2.5 mb-5 flex-wrap">
              <Badge variant="muted">{model}</Badge>
              <Badge variant={property.status === 'AVAILABLE' ? 'live' : 'muted'}>{property.status}</Badge>
              {property.rera_id && <Badge variant="muted" className="font-mono">RERA · {property.rera_id}</Badge>}
            </div>
            
            <h1 className="font-heading font-bold text-5xl md:text-6xl text-white mb-5">
              {property.title}
            </h1>
            
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
                <MapPin size={16} /> {property.location}
              </span>
              <Badge variant="muted">{property.property_type}</Badge>
            </div>
          </div>

          {/* Investment Quick Panel */}
          <div className="glass-card p-8 w-full md:w-[380px] border border-[var(--gold)]/20 shadow-2xl">
            <div className="flex justify-between items-start mb-5">
              <span className="uppercase-label text-[10px]">MIN INVESTMENT</span>
              <span className="font-heading font-bold text-3xl" style={{ color: 'var(--gold)' }}>
                {formatINR(tokenPriceNum)}
              </span>
            </div>
            
            {investError && (
              <div className="text-xs text-[var(--red)] mb-4 p-3 rounded-lg bg-red-950/20 border border-red-500/20">{investError}</div>
            )}
            
            {investSuccess && (
              <div className="mb-5 p-4 rounded-xl border border-green-500/30 bg-green-950/20 text-xs text-green-400 space-y-2">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <CheckCircle2 size={16} className="text-green-400" /> Investment Verified On-Chain!
                </div>
                <div className="text-[11px] text-gray-300">Transaction Hash:</div>
                <div className="font-mono text-[11px] bg-black/50 p-2 rounded border border-green-500/20 break-all select-all text-green-300">
                  {investSuccess}
                </div>
                <div className="pt-1 flex items-center justify-between gap-2">
                  <button
                    onClick={() => navigator.clipboard.writeText(investSuccess)}
                    className="text-[10px] uppercase tracking-wider font-semibold text-gold-400 hover:text-white flex items-center gap-1"
                  >
                    📋 Copy Hash
                  </button>
                  <a
                    href={`https://amoy.polygonscan.com/tx/${investSuccess}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[10px] uppercase tracking-wider font-semibold text-purple-400 hover:underline flex items-center gap-1"
                  >
                    View on Polygonscan ↗
                  </a>
                </div>
              </div>
            )}

            <div className="mb-5">
               <input 
                 type="number" 
                 value={investAmount} 
                 onChange={e => setInvestAmount(Number(e.target.value))}
                 className="ownly-input !py-3 !text-lg"
                 step={tokenPriceNum}
                 min={tokenPriceNum}
               />
               <div className="text-[10px] text-[var(--text-secondary)] mt-1 text-right">
                 {Math.floor(investAmount / tokenPriceNum)} Tokens
               </div>
            </div>

            <GoldButton fullWidth onClick={handleInvest} disabled={isInvesting || property.status !== 'AVAILABLE'}>
              {isInvesting ? 'Confirming in MetaMask...' : 'Invest now'}
            </GoldButton>
          </div>
        </div>
      </div>


      <div className="page-container mt-12">
        
        {/* ═══════════ STATS BAR ═══════════ */}
        <div className="ownly-card grid grid-cols-2 md:grid-cols-5 gap-8 mb-10">
          <div>
            <span className="uppercase-label text-[10px]">VALUATION</span>
            <div className="font-heading font-semibold text-2xl text-white mt-1">{formatINR(valNum)}</div>
          </div>
          <div>
            <span className="uppercase-label text-[10px]">TOKEN PRICE</span>
            <div className="font-heading font-semibold text-2xl text-white mt-1">{formatINR(tokenPriceNum)}</div>
          </div>
          <div>
            <span className="uppercase-label text-[10px]">RENTAL YIELD</span>
            <div className="font-heading font-semibold text-2xl mt-1" style={{ color: 'var(--green)' }}>{grossYieldNum}%</div>
          </div>
          <div>
            <span className="uppercase-label text-[10px]">APPRECIATION</span>
            <div className="font-heading font-semibold text-2xl text-white mt-1">{appreciationNum}%</div>
          </div>
          <div>
            <span className="uppercase-label text-[10px]">FUNDED</span>
            <div className="font-heading font-semibold text-2xl text-white mt-1">{fundedPctNum.toFixed(0)}%</div>
          </div>
        </div>


        {/* ═══════════ FUNDING PROGRESS ═══════════ */}
        <div className="ownly-card mb-12">
          <ProgressBar 
            percentage={Number(funding.funding_percentage)} 
            height={8} 
            showLabel 
            labelText="Pool funded" 
          />
          <div className="flex justify-between items-center mt-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <span>Total tokens: {Number(funding.total_tokens).toLocaleString()}</span>
            <span className="flex gap-4">
              <span className="text-[var(--green)]">NAV last quarter: +2.3%</span>
              <span>Updates: <strong className="text-white">Quarterly</strong></span>
            </span>
          </div>
        </div>

        {/* ═══════════ CONTENT GRID ═══════════ */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-10">
          
          {/* LEFT COLUMN (60%) */}
          <div className="lg:col-span-3 space-y-10">
            <div className="ownly-card">
              <h3 className="font-heading font-semibold text-xl text-white mb-5">About this property</h3>
              <p className="text-sm leading-relaxed mb-8" style={{ color: 'var(--text-secondary)' }}>
                {property.title} sits on a residential title held by a dedicated SPV. Tokens are minted 1:1 against valuation. 
                Rental flows (or project profits) accrue to token holders pro-rata. Quarterly NAV updates reflect verified market comps and RERA-recorded transactions.
              </p>
              
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {property.amenities?.split(',').map((amenity, i) => (
                  <div key={i} className="flex items-center gap-3 p-3 rounded-lg border border-[var(--border-card)]" style={{ background: 'var(--bg-input)' }}>
                    <CheckCircle2 size={16} style={{ color: 'var(--gold)' }} />
                    <span className="text-sm text-white">{amenity.trim()}</span>
                  </div>
                )) || (
                  // Fallbacks if no amenities
                  <>
                    <div className="flex items-center gap-3 p-4 rounded-lg border border-[var(--border-card)]" style={{ background: 'var(--bg-input)' }}>
                      <CheckCircle2 size={16} style={{ color: 'var(--gold)' }} />
                      <span className="text-sm text-white">Prime Location</span>
                    </div>
                    <div className="flex items-center gap-3 p-4 rounded-lg border border-[var(--border-card)]" style={{ background: 'var(--bg-input)' }}>
                      <CheckCircle2 size={16} style={{ color: 'var(--gold)' }} />
                      <span className="text-sm text-white">High Demand Area</span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Site Updates & Activity */}
            {property.source === 'BUILDER' && (
              <div className="ownly-card">
                <h3 className="font-heading font-semibold text-xl text-white mb-6">Site Updates & Activity</h3>
                <div className="space-y-6">
                  {!data.updates || data.updates.length === 0 ? (
                    <p className="text-sm text-[var(--text-muted)] py-4 text-center">
                      No updates posted yet for this project.
                    </p>
                  ) : (
                    data.updates.map((post) => (
                      <div key={post.id} className="border-b border-[var(--border-card)] last:border-b-0 pb-6 last:pb-0">
                        <div className="flex justify-between items-center mb-2">
                          <span className="uppercase-label text-[10px] text-[var(--gold)]">
                            {new Date(post.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' }).toUpperCase()}
                          </span>
                          <span className="text-xs text-[var(--text-secondary)]">{post.author}</span>
                        </div>
                        <h4 className="font-heading font-semibold text-base text-white mb-2">{post.title}</h4>
                        <p className="text-sm text-[var(--text-secondary)] leading-relaxed mb-4">{post.description}</p>
                        
                        {post.photos && Array.isArray(post.photos) && post.photos.length > 0 && (
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                            {post.photos.map((photoSrc, idx) => (
                              <a 
                                key={idx} 
                                href={photoSrc} 
                                target="_blank" 
                                rel="noreferrer" 
                                className="relative group aspect-square rounded overflow-hidden border border-[var(--border-card)]"
                              >
                                <img 
                                  src={photoSrc} 
                                  alt={`Update Photo ${idx + 1}`} 
                                  className="w-full h-full object-cover transition-transform group-hover:scale-105" 
                                />
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT COLUMN (40%) */}
          <div className="lg:col-span-2 space-y-8">
            <div className="ownly-card">
              <span className="uppercase-label-gold">RETURNS BREAKDOWN</span>
              <div className="mt-5 space-y-5">
                <div className="flex justify-between text-sm">
                  <span style={{ color: 'var(--text-secondary)' }}>Rental yield (annual)</span>
                  <span className="text-white font-medium">{Number(financials.gross_yield)}%</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span style={{ color: 'var(--text-secondary)' }}>Capital appreciation est.</span>
                  <span className="text-white font-medium">{Number(financials.annual_appreciation)}%</span>
                </div>
                <div className="flex justify-between items-center pt-5 border-t border-[var(--border-card)]">
                  <span style={{ color: 'var(--text-white)' }} className="font-semibold">Total IRR target</span>
                  <span className="font-heading font-bold text-2xl" style={{ color: 'var(--gold)' }}>
                    {(Number(financials.gross_yield) + Number(financials.annual_appreciation)).toFixed(1)}%
                  </span>
                </div>
              </div>
            </div>

            <div className="ownly-card border-[var(--amber)]/30 bg-[var(--amber)]/5 relative overflow-hidden">
              <div className="absolute top-0 left-0 w-1 h-full bg-[var(--amber)]"></div>
              <h4 className="uppercase-label text-[10px] mb-2" style={{ color: 'var(--amber)' }}>EXIT LIQUIDITY</h4>
              <p className="text-sm leading-relaxed text-white/90">
                Window exits open in <strong className="text-white">April & October</strong>. Or transfer tokens wallet-to-wallet anytime (1.5% brokerage + 18% GST).
              </p>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
