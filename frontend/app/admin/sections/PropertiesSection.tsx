'use client';

import React, { useState, useEffect } from 'react';
import { propertiesAPI, adminAPI } from '@/lib/api';
import Badge from '@/components/Badge';
import ProgressBar from '@/components/ProgressBar';
import { formatINR } from '@/lib/constants';
import { Building2, Plus, Trash2, Search, X, Globe, ShieldCheck, Sparkles, CheckCircle2, ArrowRight, TrendingUp, History } from 'lucide-react';
import type { PropertyListing, ReraProperty, ValuationHistory } from '@/types';

export default function PropertiesSection() {
  const [properties, setProperties] = useState<PropertyListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [showReraSection, setShowReraSection] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<number | null>(null);

  // Manual Form State
  const [form, setForm] = useState({
    title: '', property_type: 'Residential', location: '', developer: '',
    size_sqft: '', building_age: '', total_floors: '', amenities: '', rera_id: '',
    property_price: '', transaction_costs: '', gross_yield: '', net_yield: '',
    annual_appreciation: '', predicted_roi: '',
    total_tokens: '', token_price: '', funding_closing_date: '',
    leasing_strategy: 'Long-term', occupancy_rate: '', projected_annual_rent: '',
    image_url: '', investment_tag: 'High Yield',
  });
  const [submitting, setSubmitting] = useState(false);

  // RERA Search State
  const [reraQuery, setReraQuery] = useState('');
  const [reraResults, setReraResults] = useState<ReraProperty[]>([]);
  const [loadingRera, setLoadingRera] = useState(false);
  const [selectedReraProp, setSelectedReraProp] = useState<ReraProperty | null>(null);
  const [importSuccessMsg, setImportSuccessMsg] = useState<string | null>(null);

  // Dynamic Valuation Modal State
  const [valuationModalProp, setValuationModalProp] = useState<PropertyListing | null>(null);
  const [newValuationInput, setNewValuationInput] = useState('');
  const [valuationNotes, setValuationNotes] = useState('');
  const [valuationSource, setValuationSource] = useState('Quarterly Appraisal');
  const [valuationLoading, setValuationLoading] = useState(false);
  const [valuationSuccess, setValuationSuccess] = useState<string | null>(null);
  const [valuationError, setValuationError] = useState<string | null>(null);
  const [valuationHistory, setValuationHistory] = useState<ValuationHistory[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  useEffect(() => { 
    fetchProperties(); 
  }, []);

  const fetchProperties = async () => {
    try { 
      const res = await propertiesAPI.getAll(); 
      setProperties(res.data.properties || []); 
    } catch { 
      setProperties([]); 
    } finally { 
      setLoading(false); 
    }
  };

  const handleFetchRera = async (queryToSearch = reraQuery) => {
    setLoadingRera(true);
    try {
      const res = await propertiesAPI.searchRera(queryToSearch);
      setReraResults(res.data.rera_properties || []);
    } catch (e) {
      console.error(e);
      setReraResults([]);
    } finally {
      setLoadingRera(false);
    }
  };

  const handleOpenReraSection = () => {
    setShowReraSection(true);
    setShowAddForm(false);
    handleFetchRera('');
  };

  const handleOpenManualForm = () => {
    setShowAddForm(true);
    setShowReraSection(false);
  };

  const handleOpenValuationModal = async (prop: PropertyListing) => {
    setValuationModalProp(prop);
    setNewValuationInput(String(prop.current_valuation || prop.property_price || ''));
    setValuationNotes('');
    setValuationSource('Quarterly Appraisal');
    setValuationSuccess(null);
    setValuationError(null);
    setHistoryLoading(true);
    try {
      const res = await propertiesAPI.getValuationHistory(prop.id);
      setValuationHistory(res.data.history || []);
    } catch (e) {
      console.error(e);
      setValuationHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleUpdateValuation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valuationModalProp) return;
    const val = Number(newValuationInput);
    if (!val || isNaN(val) || val <= 0) {
      setValuationError('Please enter a valid positive valuation amount');
      return;
    }

    setValuationLoading(true);
    setValuationError(null);
    setValuationSuccess(null);

    try {
      const res = await propertiesAPI.updateValuation(valuationModalProp.id, {
        current_valuation: val,
        notes: valuationNotes,
        source: valuationSource,
      });

      setValuationSuccess(`Valuation updated to ${formatINR(val)}! NAV per token is now ${formatINR(res.data.valuation.current_nav)}.`);
      
      // Refresh properties list to show latest valuation & NAV
      await fetchProperties();

      // Refresh history list
      const histRes = await propertiesAPI.getValuationHistory(valuationModalProp.id);
      setValuationHistory(histRes.data.history || []);
    } catch (err: unknown) {
      console.error(err);
      const axiosErr = err as { response?: { data?: { error?: string } } };
      setValuationError(axiosErr.response?.data?.error || 'Failed to update property valuation');
    } finally {
      setValuationLoading(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await propertiesAPI.add({
        title: form.title, 
        property_type: form.property_type, 
        status: 'AVAILABLE',
        location: form.location, 
        developer: form.developer, 
        size_sqft: Number(form.size_sqft), 
        building_age: Number(form.building_age), 
        total_floors: Number(form.total_floors), 
        amenities: form.amenities, 
        rera_id: form.rera_id,
        property_price: Number(form.property_price), 
        transaction_costs: Number(form.transaction_costs), 
        total_investment_cost: Number(form.property_price) + Number(form.transaction_costs), 
        price_per_sqft: Math.round(Number(form.property_price) / Number(form.size_sqft)), 
        gross_yield: Number(form.gross_yield), 
        net_yield: Number(form.net_yield), 
        annual_appreciation: Number(form.annual_appreciation), 
        total_tokens: Number(form.total_tokens), 
        token_price: Number(form.token_price), 
        funding_closing_date: form.funding_closing_date, 
        current_valuation: Number(form.property_price),
        leasing_strategy: form.leasing_strategy, 
        occupancy_rate: Number(form.occupancy_rate), 
        projected_annual_rent: Number(form.projected_annual_rent),
        image_url: form.image_url, 
        investment_tag: form.investment_tag
      });
      setShowAddForm(false);
      fetchProperties();
    } catch (e) { 
      console.error(e); 
    } finally { 
      setSubmitting(false); 
    }
  };

  const handleImportRera = async (reraProp: ReraProperty) => {
    setSubmitting(true);
    try {
      await propertiesAPI.add({
        title: reraProp.title,
        property_type: reraProp.property_type || 'Residential',
        status: 'AVAILABLE',
        location: reraProp.location,
        developer: reraProp.developer,
        size_sqft: Number(reraProp.size_sqft),
        building_age: Number(reraProp.building_age || 1),
        total_floors: Number(reraProp.total_floors || 20),
        amenities: reraProp.amenities,
        rera_id: reraProp.rera_id,
        property_price: Number(reraProp.property_price),
        transaction_costs: Number(reraProp.transaction_costs),
        total_investment_cost: Number(reraProp.property_price) + Number(reraProp.transaction_costs),
        price_per_sqft: Math.round(Number(reraProp.property_price) / Number(reraProp.size_sqft)),
        gross_yield: Number(reraProp.gross_yield),
        net_yield: Number(reraProp.net_yield),
        annual_appreciation: Number(reraProp.annual_appreciation),
        total_tokens: Number(reraProp.total_tokens),
        token_price: Number(reraProp.token_price),
        funding_closing_date: reraProp.funding_closing_date || '2026-12-31',
        current_valuation: Number(reraProp.property_price),
        leasing_strategy: reraProp.leasing_strategy || 'Long-term',
        occupancy_rate: Number(reraProp.occupancy_rate || 95),
        projected_annual_rent: Number(reraProp.projected_annual_rent || 1000000),
        image_url: reraProp.image_url,
        investment_tag: reraProp.investment_tag || 'High Yield'
      });
      setSelectedReraProp(null);
      setImportSuccessMsg(`Successfully fetched & published "${reraProp.title}" to Users Marketplace!`);
      setTimeout(() => setImportSuccessMsg(null), 5000);
      fetchProperties();
    } catch (e) {
      console.error(e);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    try { 
      await adminAPI.deleteProperty(id); 
      setProperties(prev => prev.filter(p => p.id !== id)); 
    } catch (e) { 
      console.error(e); 
    } finally { 
      setDeleteConfirm(null); 
    }
  };

  const filtered = properties.filter(p =>
    !search || `${p.title} ${p.location} ${p.developer} ${p.rera_id || ''}`.toLowerCase().includes(search.toLowerCase())
  );

  if (loading) return <div className="flex justify-center py-20"><div className="w-8 h-8 rounded-full border-2 border-t-transparent animate-spin" style={{ borderColor: 'var(--gold)', borderTopColor: 'transparent' }} /></div>;

  return (
    <div>
      {/* Success Banner */}
      {importSuccessMsg && (
        <div className="mb-6 p-4 rounded-xl flex items-center justify-between gap-3 border" style={{ background: 'rgba(34, 197, 94, 0.1)', borderColor: 'rgba(34, 197, 94, 0.3)', color: '#4ade80' }}>
          <div className="flex items-center gap-3 font-medium text-sm">
            <CheckCircle2 size={18} />
            {importSuccessMsg}
          </div>
          <button onClick={() => setImportSuccessMsg(null)} className="text-gray-400 hover:text-white"><X size={16} /></button>
        </div>
      )}

      {/* Header Actions */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
        <div className="relative w-full sm:w-72">
          <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search properties..." className="ownly-input !pl-11 !py-2.5 !rounded-full" />
        </div>
        
        <div className="flex flex-wrap gap-2.5 w-full sm:w-auto">
          <button 
            onClick={() => {
              if (showReraSection) setShowReraSection(false);
              else handleOpenReraSection();
            }} 
            className={`text-sm py-2.5 px-4 rounded-full font-medium transition-all flex items-center gap-2 ${
              showReraSection 
                ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-black shadow-lg shadow-amber-500/20' 
                : 'border border-amber-500/40 text-amber-400 hover:bg-amber-500/10'
            }`}
          >
            {showReraSection ? <><X size={14} /> Close RERA Fetcher</> : <><Globe size={14} /> Fetch via MahaRERA Portal</>}
          </button>

          <button 
            onClick={() => {
              if (showAddForm) setShowAddForm(false);
              else handleOpenManualForm();
            }} 
            className="btn-gold text-sm !rounded-full"
          >
            {showAddForm ? <><X size={14} /> Cancel</> : <><Plus size={14} /> Add Property (Manual)</>}
          </button>
        </div>
      </div>

      {/* MahaRERA Property Fetcher Section */}
      {showReraSection && (
        <div className="ownly-card mb-10 border border-amber-500/30 bg-gradient-to-b from-[var(--bg-card)] to-amber-950/10">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6 pb-6 border-b border-[var(--border-color)]">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <ShieldCheck size={18} className="text-amber-400" />
                <h3 className="font-heading font-semibold text-xl text-white">MahaRERA & Open Property Integration</h3>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">Search RERA registered projects by RERA ID (e.g. P51800022487), location, or developer. Review & directly import to users view.</p>
            </div>
            
            {/* RERA Search Bar */}
            <div className="flex gap-2 w-full md:w-auto">
              <div className="relative flex-1 md:w-80">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-amber-500/70" />
                <input 
                  value={reraQuery} 
                  onChange={e => {
                    setReraQuery(e.target.value);
                    handleFetchRera(e.target.value);
                  }}
                  placeholder="Enter RERA ID, City, or Builder..." 
                  className="ownly-input !pl-10 !py-2 text-sm !border-amber-500/40" 
                />
              </div>
              <button 
                onClick={() => handleFetchRera(reraQuery)}
                className="btn-gold !py-2 !px-4 text-xs flex items-center gap-1.5"
              >
                <Sparkles size={14} /> Fetch
              </button>
            </div>
          </div>

          {/* RERA Results List */}
          {loadingRera ? (
            <div className="py-12 text-center">
              <div className="w-8 h-8 rounded-full border-2 border-t-transparent animate-spin mx-auto mb-3" style={{ borderColor: 'var(--gold)', borderTopColor: 'transparent' }} />
              <p className="text-xs text-[var(--text-secondary)]">Querying MahaRERA Registry Database...</p>
            </div>
          ) : reraResults.length === 0 ? (
            <div className="text-center py-10">
              <p className="text-sm text-[var(--text-secondary)]">No RERA properties found matching "{reraQuery}". Try searching "Bandra", "Thane", "Godrej", or RERA ID "P51800022487".</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {reraResults.map((rp) => (
                <div key={rp.rera_id} className="p-5 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] hover:border-amber-500/50 transition-all flex flex-col justify-between">
                  <div>
                    <div className="flex justify-between items-start gap-2 mb-3">
                      <span className="text-[10px] uppercase font-semibold px-2.5 py-1 rounded-md bg-amber-500/10 text-amber-400 border border-amber-500/20 flex items-center gap-1">
                        <ShieldCheck size={11} /> RERA ID: {rp.rera_id}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-[var(--bg-input)] text-gray-300 font-medium">
                        {rp.property_type}
                      </span>
                    </div>

                    <div className="flex gap-4 mb-4">
                      {rp.image_url && (
                        <img 
                          src={rp.image_url} 
                          alt={rp.title} 
                          className="w-24 h-24 object-cover rounded-xl border border-[var(--border-color)] flex-shrink-0"
                        />
                      )}
                      <div>
                        <h4 className="font-heading font-semibold text-base text-white mb-1">{rp.title}</h4>
                        <p className="text-xs text-amber-200/80 font-medium mb-1">📍 {rp.location}</p>
                        <p className="text-xs text-[var(--text-secondary)]">Developer: <span className="text-gray-200">{rp.developer}</span></p>
                        <p className="text-xs text-[var(--text-secondary)] mt-1">Size: <span className="text-gray-200">{rp.size_sqft} sqft</span> · Yield: <span className="text-green-400 font-semibold">{rp.gross_yield}%</span></p>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[var(--border-color)] flex items-center justify-between gap-3">
                    <div>
                      <span className="uppercase-label text-[9px] block">PROPERTY VALUATION</span>
                      <span className="font-heading font-semibold text-white text-sm">{formatINR(rp.property_price)}</span>
                    </div>
                    <button 
                      onClick={() => setSelectedReraProp(rp)}
                      className="btn-gold !py-2 !px-3.5 text-xs flex items-center gap-1.5"
                    >
                      Review & Publish <ArrowRight size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Manual Add Form */}
      {showAddForm && (
        <div className="ownly-card mb-10">
          <h3 className="font-heading font-semibold text-xl text-white mb-6">List New Property (Manual Entry)</h3>
          <form onSubmit={handleAdd}>
            <div className="space-y-8">
              {/* Property Details */}
              <div>
                <span className="uppercase-label-gold text-[10px] block mb-4">PROPERTY DETAILS</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {[
                    { l: 'Title', k: 'title', ph: 'Skyline Towers, Bandra' },
                    { l: 'Location', k: 'location', ph: 'Bandra West, Mumbai' },
                    { l: 'Developer', k: 'developer', ph: 'Oberoi Realty' },
                    { l: 'RERA ID', k: 'rera_id', ph: 'P51800022487' },
                    { l: 'Size (sqft)', k: 'size_sqft', ph: '1200', t: 'number' },
                    { l: 'Building Age', k: 'building_age', ph: '2', t: 'number' },
                    { l: 'Total Floors', k: 'total_floors', ph: '45', t: 'number' },
                  ].map(f => (
                    <div key={f.k}><label className="uppercase-label block mb-2">{f.l}</label><input value={(form as any)[f.k]} onChange={e => setForm({ ...form, [f.k]: e.target.value })} placeholder={f.ph} type={f.t || 'text'} className="ownly-input" required /></div>
                  ))}
                  <div><label className="uppercase-label block mb-2">Type</label><select value={form.property_type} onChange={e => setForm({ ...form, property_type: e.target.value })} className="ownly-input"><option>Residential</option><option>Commercial</option><option>Hospitality</option><option>Mixed-Use</option></select></div>
                  <div className="sm:col-span-2 lg:col-span-3"><label className="uppercase-label block mb-2">Amenities (comma-separated)</label><input value={form.amenities} onChange={e => setForm({ ...form, amenities: e.target.value })} placeholder="Pool, Gym, 24/7 Security" className="ownly-input" /></div>
                </div>
              </div>

              {/* Financials */}
              <div>
                <span className="uppercase-label-gold text-[10px] block mb-4">FINANCIALS</span>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
                  {[
                    { l: 'Property Price (₹)', k: 'property_price', ph: '18500000' },
                    { l: 'Transaction Costs (₹)', k: 'transaction_costs', ph: '1295000' },
                    { l: 'Gross Yield (%)', k: 'gross_yield', ph: '9.4' },
                    { l: 'Net Yield (%)', k: 'net_yield', ph: '7.8' },
                    { l: 'Annual Appreciation (%)', k: 'annual_appreciation', ph: '5.2' },
                    { l: 'Predicted ROI (%)', k: 'predicted_roi', ph: '14.6' },
                  ].map(f => (
                    <div key={f.k}><label className="uppercase-label block mb-2">{f.l}</label><input value={(form as any)[f.k]} onChange={e => setForm({ ...form, [f.k]: e.target.value })} placeholder={f.ph} type="number" step="any" className="ownly-input" required /></div>
                  ))}
                </div>
              </div>

              {/* Funding + Leasing */}
              <div>
                <span className="uppercase-label-gold text-[10px] block mb-4">FUNDING & LEASING</span>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
                  <div><label className="uppercase-label block mb-2">Total Tokens</label><input value={form.total_tokens} onChange={e => setForm({ ...form, total_tokens: e.target.value })} placeholder="5000" type="number" className="ownly-input" required /></div>
                  <div><label className="uppercase-label block mb-2">Token Price (₹)</label><input value={form.token_price} onChange={e => setForm({ ...form, token_price: e.target.value })} placeholder="3700" type="number" className="ownly-input" required /></div>
                  <div><label className="uppercase-label block mb-2">Funding Close Date</label><input value={form.funding_closing_date} onChange={e => setForm({ ...form, funding_closing_date: e.target.value })} type="date" className="ownly-input" required /></div>
                  <div><label className="uppercase-label block mb-2">Leasing Strategy</label><select value={form.leasing_strategy} onChange={e => setForm({ ...form, leasing_strategy: e.target.value })} className="ownly-input"><option>Long-term</option><option>Short-term</option><option>Holiday rental</option></select></div>
                  <div><label className="uppercase-label block mb-2">Occupancy (%)</label><input value={form.occupancy_rate} onChange={e => setForm({ ...form, occupancy_rate: e.target.value })} placeholder="95" type="number" className="ownly-input" /></div>
                  <div><label className="uppercase-label block mb-2">Annual Rent (₹)</label><input value={form.projected_annual_rent} onChange={e => setForm({ ...form, projected_annual_rent: e.target.value })} placeholder="1739000" type="number" className="ownly-input" /></div>
                  <div>
                    <label className="uppercase-label block mb-2">Property Image</label>
                    <label 
                      className="border border-dashed border-[var(--border-input)] rounded-xl p-2.5 text-center cursor-pointer transition-colors hover:border-[var(--gold)] block"
                      style={{ background: 'var(--bg-input)' }}
                    >
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            const reader = new FileReader();
                            reader.onloadend = () => {
                              setForm({ ...form, image_url: reader.result as string });
                            };
                            reader.readAsDataURL(file);
                          }
                        }}
                      />
                      {form.image_url ? (
                        <span className="text-xs text-[var(--gold)] font-medium truncate block max-w-[200px] mx-auto">
                          ✓ Image Selected (Click to change)
                        </span>
                      ) : (
                        <span className="text-xs text-[var(--text-secondary)]">
                          📷 Upload Image File
                        </span>
                      )}
                    </label>
                  </div>
                  <div><label className="uppercase-label block mb-2">Investment Tag</label><select value={form.investment_tag} onChange={e => setForm({ ...form, investment_tag: e.target.value })} className="ownly-input"><option>High Yield</option><option>Value Add</option><option>Long Term</option><option>Pre-Construction</option></select></div>
                </div>
              </div>
            </div>
            <div className="mt-8"><button type="submit" disabled={submitting} className="btn-gold w-full justify-center !py-3.5">{submitting ? 'Listing...' : '✦ List Property on Marketplace'}</button></div>
          </form>
        </div>
      )}

      {/* RERA Property Review & Publish Modal */}
      {selectedReraProp && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="ownly-card max-w-2xl w-full max-h-[90vh] overflow-y-auto border border-amber-500/40">
            <div className="flex justify-between items-start mb-6">
              <div>
                <span className="text-[10px] font-bold text-amber-400 uppercase tracking-widest block mb-1">MahaRERA Property Review</span>
                <h3 className="font-heading font-semibold text-2xl text-white">{selectedReraProp.title}</h3>
                <span className="text-xs text-amber-300/80">📍 {selectedReraProp.location} · RERA #{selectedReraProp.rera_id}</span>
              </div>
              <button onClick={() => setSelectedReraProp(null)} className="text-gray-400 hover:text-white p-1"><X size={20} /></button>
            </div>

            <div className="space-y-6">
              {/* Image preview */}
              {selectedReraProp.image_url && (
                <img src={selectedReraProp.image_url} alt={selectedReraProp.title} className="w-full h-48 object-cover rounded-xl border border-[var(--border-color)]" />
              )}

              {/* Property Details Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 p-4 rounded-xl bg-[var(--bg-input)] text-xs">
                <div><span className="text-[var(--text-secondary)] block mb-0.5">Developer</span><span className="text-white font-medium">{selectedReraProp.developer}</span></div>
                <div><span className="text-[var(--text-secondary)] block mb-0.5">Type</span><span className="text-white font-medium">{selectedReraProp.property_type}</span></div>
                <div><span className="text-[var(--text-secondary)] block mb-0.5">Size</span><span className="text-white font-medium">{selectedReraProp.size_sqft} sqft</span></div>
                <div><span className="text-[var(--text-secondary)] block mb-0.5">Price</span><span className="text-white font-medium">{formatINR(selectedReraProp.property_price)}</span></div>
                <div><span className="text-[var(--text-secondary)] block mb-0.5">Gross Yield</span><span className="text-green-400 font-semibold">{selectedReraProp.gross_yield}%</span></div>
                <div><span className="text-[var(--text-secondary)] block mb-0.5">Status</span><span className="text-amber-400 font-semibold">{selectedReraProp.rera_status}</span></div>
              </div>

              {/* Amenities */}
              <div>
                <span className="uppercase-label text-[10px] block mb-2">AMENITIES & FEATURES</span>
                <p className="text-xs text-gray-300 bg-[var(--bg-input)] p-3 rounded-lg">{selectedReraProp.amenities}</p>
              </div>

              {/* Editable Parameters */}
              <div className="p-4 rounded-xl border border-[var(--border-color)] bg-black/30 space-y-4">
                <span className="uppercase-label-gold text-[10px] block">TOKEN & FUNDING CONFIGURATION</span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="uppercase-label block mb-1 text-[10px]">Total Tokens</label>
                    <input 
                      type="number" 
                      value={selectedReraProp.total_tokens} 
                      onChange={e => setSelectedReraProp({ ...selectedReraProp, total_tokens: Number(e.target.value) })}
                      className="ownly-input !py-2 text-xs" 
                    />
                  </div>
                  <div>
                    <label className="uppercase-label block mb-1 text-[10px]">Token Price (₹)</label>
                    <input 
                      type="number" 
                      value={selectedReraProp.token_price} 
                      onChange={e => setSelectedReraProp({ ...selectedReraProp, token_price: Number(e.target.value) })}
                      className="ownly-input !py-2 text-xs" 
                    />
                  </div>
                  <div>
                    <label className="uppercase-label block mb-1 text-[10px]">Closing Date</label>
                    <input 
                      type="date" 
                      value={selectedReraProp.funding_closing_date} 
                      onChange={e => setSelectedReraProp({ ...selectedReraProp, funding_closing_date: e.target.value })}
                      className="ownly-input !py-2 text-xs" 
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-8 flex gap-3">
              <button 
                onClick={() => handleImportRera(selectedReraProp)}
                disabled={submitting} 
                className="btn-gold flex-1 justify-center !py-3 text-sm"
              >
                {submitting ? 'Publishing Property...' : '✦ Confirm & Publish to Users Marketplace'}
              </button>
              <button 
                onClick={() => setSelectedReraProp(null)}
                className="btn-outline !py-3 px-5 text-sm"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Properties List */}
      {filtered.length === 0 ? (
        <div className="ownly-card text-center py-16"><Building2 size={40} className="mx-auto mb-4" style={{ color: 'var(--text-muted)' }} /><p className="text-[var(--text-secondary)]">No properties found.</p></div>
      ) : (
        <div className="space-y-4">
          {filtered.map(p => (
            <div key={p.id} className="ownly-card">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                <div className="flex-1">
                  <div className="flex items-center gap-2.5 mb-2 flex-wrap">
                    <Badge variant={p.status === 'AVAILABLE' ? 'live' : 'muted'}>{p.status}</Badge>
                    <Badge variant="muted">{p.property_type}</Badge>
                    {p.investment_tag && <Badge variant="funding">{p.investment_tag}</Badge>}
                    {p.rera_id && (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20">
                        RERA: {p.rera_id}
                      </span>
                    )}
                  </div>
                  <h3 className="font-heading font-semibold text-lg text-white">{p.title}</h3>
                  <span className="text-xs text-[var(--text-secondary)]">📍 {p.location} · {p.developer}</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
                  <div>
                    <span className="uppercase-label text-[10px]">VALUATION</span>
                    <div className="font-heading font-semibold text-white mt-1">
                      {formatINR(Number(p.current_valuation || p.property_price))}
                    </div>
                  </div>
                  <div>
                    <span className="uppercase-label text-[10px]">NAV / TOKEN</span>
                    <div className="font-heading font-semibold mt-1" style={{ color: 'var(--gold)' }}>
                      {formatINR(Number(p.current_nav || p.token_price || 0))}
                    </div>
                  </div>
                  <div>
                    <span className="uppercase-label text-[10px]">YIELD</span>
                    <div className="font-heading font-semibold mt-1" style={{ color: 'var(--green)' }}>
                      {Number(p.gross_yield)}%
                    </div>
                  </div>
                  <div>
                    <span className="uppercase-label text-[10px]">FUNDED</span>
                    <div className="font-heading font-semibold text-white mt-1">
                      {Number(p.funding_percentage).toFixed(0)}%
                    </div>
                  </div>
                </div>
                <div className="flex gap-2 items-center flex-wrap">
                  <button
                    onClick={() => handleOpenValuationModal(p)}
                    className="btn-outline !py-2 !px-3.5 text-xs flex items-center gap-1.5 font-medium"
                    style={{ borderColor: 'var(--gold)', color: 'var(--gold)' }}
                  >
                    <TrendingUp size={13} /> Update Valuation
                  </button>
                  {deleteConfirm === p.id ? (
                    <><button onClick={() => handleDelete(p.id)} className="btn-danger !py-2 !px-4 text-xs">Confirm</button><button onClick={() => setDeleteConfirm(null)} className="btn-outline !py-2 !px-4 text-xs">Cancel</button></>
                  ) : (
                    <button onClick={() => setDeleteConfirm(p.id)} className="btn-outline !py-2 !px-3.5 text-xs" style={{ borderColor: 'var(--red)', color: 'var(--red)' }}><Trash2 size={12} /> Remove</button>
                  )}
                </div>
              </div>
              <div className="mt-4"><ProgressBar percentage={Number(p.funding_percentage)} height={4} /></div>
            </div>
          ))}
        </div>
      )}

      {/* ═══════════ VALUATION UPDATE MODAL ═══════════ */}
      {valuationModalProp && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onClick={() => { setValuationModalProp(null); setValuationSuccess(null); setValuationError(null); }}
        >
          <div 
            className="ownly-card w-full max-w-xl mx-auto max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between pb-4 border-b border-[var(--border-card)] mb-6">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[var(--gold)]">
                  <TrendingUp size={22} />
                </div>
                <div>
                  <h3 className="font-heading font-semibold text-xl text-white">Update Property Valuation</h3>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    {valuationModalProp.title} · {valuationModalProp.location}
                  </p>
                </div>
              </div>
              <button 
                onClick={() => { setValuationModalProp(null); setValuationSuccess(null); setValuationError(null); }}
                className="text-[var(--text-muted)] hover:text-white transition-colors p-1"
              >
                <X size={20} />
              </button>
            </div>

            {/* Current Metrics Card */}
            <div className="grid grid-cols-3 gap-3 p-4 rounded-xl bg-[var(--bg-input)] border border-[var(--border-card)] mb-6 text-xs">
              <div>
                <span className="text-[var(--text-secondary)] block text-[10px] uppercase-label">Current Valuation</span>
                <span className="font-heading font-bold text-white text-base mt-1 block">
                  {formatINR(Number(valuationModalProp.current_valuation || valuationModalProp.property_price))}
                </span>
              </div>
              <div>
                <span className="text-[var(--text-secondary)] block text-[10px] uppercase-label">Total Tokens</span>
                <span className="font-heading font-bold text-white text-base mt-1 block font-mono">
                  {Number(valuationModalProp.total_tokens).toLocaleString()}
                </span>
              </div>
              <div>
                <span className="text-[var(--text-secondary)] block text-[10px] uppercase-label">Current NAV / Token</span>
                <span className="font-heading font-bold text-base mt-1 block" style={{ color: 'var(--gold)' }}>
                  {formatINR(Number(valuationModalProp.current_nav || valuationModalProp.token_price || 0))}
                </span>
              </div>
            </div>

            {/* Success / Error alerts */}
            {valuationSuccess && (
              <div className="mb-5 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
                <CheckCircle2 size={16} className="shrink-0" />
                <span>{valuationSuccess}</span>
              </div>
            )}
            {valuationError && (
              <div className="mb-5 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                <X size={16} className="shrink-0" />
                <span>{valuationError}</span>
              </div>
            )}

            {/* Update Form */}
            <form onSubmit={handleUpdateValuation} className="space-y-5">
              <div>
                <label className="uppercase-label block mb-2 text-[10px]">
                  New Property Valuation (₹) <span className="text-amber-400">*</span>
                </label>
                <input
                  type="number"
                  step="any"
                  min="1"
                  required
                  value={newValuationInput}
                  onChange={e => setNewValuationInput(e.target.value)}
                  placeholder="e.g. 11000000"
                  className="ownly-input text-base font-mono"
                />
              </div>

              {/* Real-time NAV Preview */}
              {(() => {
                const val = Number(newValuationInput);
                const totalTokens = Number(valuationModalProp.total_tokens) || 1;
                const prevVal = Number(valuationModalProp.current_valuation || valuationModalProp.property_price) || 0;
                if (!val || val <= 0) return null;

                const projectedNav = val / totalTokens;
                const prevNav = Number(valuationModalProp.current_nav || valuationModalProp.token_price) || (prevVal / totalTokens);
                const appreciation = prevVal > 0 ? ((val - prevVal) / prevVal) * 100 : 0;

                return (
                  <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-2">
                    <span className="uppercase-label-gold text-[10px] block">Live NAV & Appreciation Projection</span>
                    <div className="grid grid-cols-2 gap-4 pt-1">
                      <div>
                        <span className="text-[11px] text-[var(--text-secondary)]">Projected NAV per Token:</span>
                        <div className="text-lg font-bold text-white font-mono mt-0.5">
                          {formatINR(projectedNav)}
                        </div>
                      </div>
                      <div>
                        <span className="text-[11px] text-[var(--text-secondary)]">Valuation Change:</span>
                        <div 
                          className="text-lg font-bold font-mono mt-0.5"
                          style={{ color: appreciation >= 0 ? 'var(--green)' : 'var(--red)' }}
                        >
                          {appreciation >= 0 ? '+' : ''}{appreciation.toFixed(2)}%
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="uppercase-label block mb-2 text-[10px]">Valuation Source</label>
                  <select 
                    value={valuationSource} 
                    onChange={e => setValuationSource(e.target.value)}
                    className="ownly-input text-xs"
                  >
                    <option value="Quarterly Appraisal">Quarterly Appraisal</option>
                    <option value="Annual Revaluation">Annual Revaluation</option>
                    <option value="Independent Market Audit">Independent Market Audit</option>
                    <option value="Algorithmic Index Adjustment">Algorithmic Index Adjustment</option>
                    <option value="Manual Administrator Update">Manual Administrator Update</option>
                  </select>
                </div>
                <div>
                  <label className="uppercase-label block mb-2 text-[10px]">Appraiser / Reference Note</label>
                  <input
                    type="text"
                    value={valuationNotes}
                    onChange={e => setValuationNotes(e.target.value)}
                    placeholder="e.g. Knight Frank Q2 Valuation Report"
                    className="ownly-input text-xs"
                  />
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => { setValuationModalProp(null); setValuationSuccess(null); setValuationError(null); }}
                  className="btn-outline flex-1 justify-center !py-3 text-sm"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={valuationLoading || !newValuationInput || Number(newValuationInput) <= 0}
                  className="btn-gold flex-1 justify-center !py-3 text-sm font-semibold"
                >
                  {valuationLoading ? 'Updating Valuation...' : 'Confirm Valuation Update'}
                </button>
              </div>
            </form>

            {/* Valuation History Section */}
            <div className="mt-8 pt-6 border-t border-[var(--border-card)]">
              <div className="flex items-center gap-2 mb-4">
                <History size={15} className="text-[var(--gold)]" />
                <h4 className="font-heading font-semibold text-sm text-white">Valuation Audit Trail</h4>
              </div>

              {historyLoading ? (
                <div className="text-xs text-[var(--text-secondary)] py-4 text-center">Loading audit history...</div>
              ) : valuationHistory.length === 0 ? (
                <div className="text-xs text-[var(--text-secondary)] py-4 text-center">
                  No previous valuation revisions recorded for this property.
                </div>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {valuationHistory.map((item) => (
                    <div 
                      key={item.id} 
                      className="p-3 rounded-lg bg-[var(--bg-input)] border border-[var(--border-card)] text-xs flex justify-between items-center gap-3"
                    >
                      <div>
                        <div className="text-white font-medium flex items-center gap-2">
                          <span>{formatINR(Number(item.new_valuation))}</span>
                          <span className="text-[10px] text-[var(--text-secondary)]">
                            (NAV: {formatINR(Number(item.new_nav || 0))})
                          </span>
                        </div>
                        <div className="text-[10px] text-[var(--text-secondary)] mt-0.5">
                          {item.source} {item.notes ? `· "${item.notes}"` : ''} · by {item.admin_fname ? `${item.admin_fname} ${item.admin_lname}` : 'Admin'}
                        </div>
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)] text-right font-mono shrink-0">
                        {new Date(item.created_at).toLocaleDateString()}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
