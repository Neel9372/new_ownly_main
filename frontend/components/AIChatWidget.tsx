'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { MessageCircle, X, Send, Loader2, Bot, ChevronDown } from 'lucide-react';
import { aiAPI } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import AIChatMessage from './AIChatMessage';
import type { ChatMessage } from '@/types';

// ── Types ────────────────────────────────────────────────────────────────────

interface LocalMessage extends ChatMessage {
  isError?: boolean;
}

// ── Constants ───────────────────────────────────────────────────────────────

const VISITOR_PLACEHOLDER = 'Ask me about OWNLY — properties, how it works, getting started…';
const INVESTOR_PLACEHOLDER = 'Ask about your portfolio, properties, rental income…';
const BUILDER_PLACEHOLDER = 'Ask about your projects, milestones, funding status…';

const WELCOME_MESSAGES: Record<string, string> = {
  VISITOR:  'Hello! I\'m the OWNLY Assistant. I can help you understand how fractional real estate investing works, explore available properties, and answer questions about the platform. How can I help?',
  INVESTOR: 'Welcome back! I can help you explore properties, check illustrative return figures, or answer questions about your investments. What would you like to know?',
  BUILDER:  'Hello! I can help you understand the project submission process, milestone structure, and funding timelines. What can I assist you with?',
  ADMIN:    'Hello! I can help you find platform information and property details. What would you like to know?',
};

const MAX_GUEST_HISTORY = 20;

// ── Component ────────────────────────────────────────────────────────────────

export default function AIChatWidget() {
  const { user } = useAuth();
  const role = user?.role || 'VISITOR';

  const [isOpen, setIsOpen]         = useState(false);
  const [messages, setMessages]     = useState<LocalMessage[]>([]);
  const [input, setInput]           = useState('');
  const [isLoading, setIsLoading]   = useState(false);
  const [sessionId, setSessionId]   = useState<number | null>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);

  const messagesEndRef  = useRef<HTMLDivElement>(null);
  const inputRef        = useRef<HTMLTextAreaElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // ── Auto-scroll ────────────────────────────────────────────────────────────
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(() => {
    if (isOpen && messages.length > 0) {
      scrollToBottom();
    }
  }, [messages, isOpen, scrollToBottom]);

  // ── Scroll button visibility ──────────────────────────────────────────────
  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBtn(distanceFromBottom > 120);
  };

  // ── Initialise welcome message on open ────────────────────────────────────
  useEffect(() => {
    if (isOpen && messages.length === 0) {
      const welcome: LocalMessage = {
        role: 'assistant',
        content: WELCOME_MESSAGES[role] || WELCOME_MESSAGES.VISITOR,
      };
      setMessages([welcome]);
    }
  }, [isOpen, role]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Focus input on open ───────────────────────────────────────────────────
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [isOpen]);

  // ── Reset when user logs in/out ───────────────────────────────────────────
  useEffect(() => {
    setMessages([]);
    setSessionId(null);
    setInput('');
  }, [user?.id]);

  // ── Send message ──────────────────────────────────────────────────────────
  const sendMessage = useCallback(async () => {
    const trimmed = input.trim();
    if (!trimmed || isLoading) return;

    const userMsg: LocalMessage = { role: 'user', content: trimmed };
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setIsLoading(true);

    try {
      // Build request payload
      const payload: Parameters<typeof aiAPI.chat>[0] = {
        message: trimmed,
        session_id: sessionId,
      };

      // Visitors: send conversation history from browser memory
      if (!user) {
        const guestHistory = messages
          .slice(-MAX_GUEST_HISTORY)
          .filter(m => !m.isError)
          .map(m => ({ role: m.role, content: m.content }));
        payload.guest_history = guestHistory;
      }

      const res = await aiAPI.chat(payload);

      const assistantMsg: LocalMessage = {
        role: 'assistant',
        content: res.data.reply,
      };
      setMessages(prev => [...prev, assistantMsg]);

      // Persist session ID for authenticated users
      if (user && res.data.session_id) {
        setSessionId(res.data.session_id);
      }
    } catch (err: unknown) {
      const errorText =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Something went wrong. Please try again.';
      const errorMsg: LocalMessage = {
        role: 'assistant',
        content: `⚠️ ${errorText}`,
        isError: true,
      };
      setMessages(prev => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [input, isLoading, messages, sessionId, user]);

  // ── Keyboard handler ──────────────────────────────────────────────────────
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  // ── Textarea auto-resize ──────────────────────────────────────────────────
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
  };

  // ── Placeholder ───────────────────────────────────────────────────────────
  const placeholder =
    role === 'INVESTOR' ? INVESTOR_PLACEHOLDER :
    role === 'BUILDER'  ? BUILDER_PLACEHOLDER  :
    VISITOR_PLACEHOLDER;

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <>
      {/* ── Floating trigger button ─────────────────────────────────────── */}
      <button
        id="ownly-ai-chat-trigger"
        onClick={() => setIsOpen(o => !o)}
        aria-label={isOpen ? 'Close OWNLY Assistant' : 'Open OWNLY Assistant'}
        style={{
          position: 'fixed',
          bottom: '28px',
          right: '28px',
          zIndex: 9000,
          width: '60px',
          height: '60px',
          borderRadius: '50%',
          background: isOpen ? '#183525' : '#244E37',
          border: '2px solid rgba(255,255,255,0.15)',
          boxShadow: '0 8px 32px rgba(36,78,55,0.35)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transition: 'all 0.25s cubic-bezier(0.34,1.56,0.64,1)',
          transform: isOpen ? 'scale(0.9) rotate(90deg)' : 'scale(1) rotate(0deg)',
        }}
      >
        {isOpen
          ? <X size={26} color="#fff" strokeWidth={2.5} />
          : <MessageCircle size={26} color="#fff" strokeWidth={2} />}
      </button>

      {/* ── Chat panel ──────────────────────────────────────────────────── */}
      {isOpen && (
        <div
          id="ownly-ai-chat-panel"
          style={{
            position: 'fixed',
            bottom: '104px',
            right: '28px',
            zIndex: 8999,
            width: 'min(420px, calc(100vw - 32px))',
            height: 'min(600px, calc(100vh - 160px))',
            background: '#FFFFFF',
            borderRadius: '20px',
            boxShadow: '0 24px 80px rgba(34,29,24,0.18), 0 4px 16px rgba(34,29,24,0.08)',
            border: '1.5px solid #E0D9CF',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            animation: 'ownlySlideUp 0.3s cubic-bezier(0.34,1.56,0.64,1)',
          }}
        >
          {/* Header */}
          <div style={{
            background: 'linear-gradient(135deg, #244E37 0%, #1a3d2b 100%)',
            padding: '16px 20px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            flexShrink: 0,
          }}>
            <div style={{
              width: '40px', height: '40px', borderRadius: '12px',
              background: 'rgba(255,255,255,0.15)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              flexShrink: 0,
            }}>
              <Bot size={22} color="#fff" />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ color: '#fff', fontWeight: 700, fontSize: '15px', letterSpacing: '-0.2px' }}>
                OWNLY Assistant
              </div>
              <div style={{ color: 'rgba(255,255,255,0.65)', fontSize: '12px', marginTop: '1px' }}>
                {user ? `Signed in as ${role.charAt(0) + role.slice(1).toLowerCase()}` : 'Ask me anything'}
              </div>
            </div>
            {/* Gold accent dot */}
            <div style={{
              width: '8px', height: '8px', borderRadius: '50%',
              background: '#C68132',
              boxShadow: '0 0 8px rgba(198,129,50,0.6)',
              animation: 'ownlyPulse 2s infinite',
            }} />
          </div>

          {/* Messages area */}
          <div
            ref={scrollContainerRef}
            onScroll={handleScroll}
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              background: '#F6F4EF',
            }}
          >
            {messages.map((msg, i) => (
              <AIChatMessage key={i} message={msg} isError={msg.isError} />
            ))}

            {isLoading && (
              <div style={{
                display: 'flex', alignItems: 'center', gap: '8px',
                padding: '10px 14px', borderRadius: '14px 14px 14px 4px',
                background: '#fff', border: '1px solid #E0D9CF',
                width: 'fit-content', maxWidth: '80%',
              }}>
                <Loader2 size={14} color="#244E37" style={{ animation: 'spin 1s linear infinite' }} />
                <span style={{ color: '#7C8889', fontSize: '13px' }}>Thinking…</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Scroll-to-bottom button */}
          {showScrollBtn && (
            <button
              onClick={scrollToBottom}
              style={{
                position: 'absolute', bottom: '76px', right: '16px',
                width: '32px', height: '32px', borderRadius: '50%',
                background: '#244E37', border: 'none', cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                boxShadow: '0 4px 12px rgba(36,78,55,0.3)',
                zIndex: 10,
              }}
            >
              <ChevronDown size={16} color="#fff" />
            </button>
          )}

          {/* Disclaimer strip */}
          <div style={{
            padding: '6px 16px',
            background: '#FFF9F0',
            borderTop: '1px solid #F3E9DD',
            color: '#A36724',
            fontSize: '10.5px',
            textAlign: 'center',
            flexShrink: 0,
            lineHeight: 1.4,
          }}>
            ⚠️ For information only — not financial advice. Verify all figures independently.
          </div>

          {/* Input area */}
          <div style={{
            padding: '12px 14px',
            background: '#FFFFFF',
            borderTop: '1.5px solid #E0D9CF',
            display: 'flex',
            alignItems: 'flex-end',
            gap: '10px',
            flexShrink: 0,
          }}>
            <textarea
              ref={inputRef}
              id="ownly-ai-chat-input"
              rows={1}
              value={input}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              disabled={isLoading}
              style={{
                flex: 1,
                resize: 'none',
                border: '1.5px solid #D5CDC1',
                borderRadius: '12px',
                padding: '10px 14px',
                fontSize: '14px',
                fontFamily: 'Inter, sans-serif',
                color: '#221D18',
                background: '#FAFAF8',
                outline: 'none',
                lineHeight: 1.5,
                minHeight: '42px',
                maxHeight: '120px',
                overflowY: 'auto',
                transition: 'border-color 0.15s',
              }}
              onFocus={e => (e.target.style.borderColor = '#244E37')}
              onBlur={e => (e.target.style.borderColor = '#D5CDC1')}
            />
            <button
              id="ownly-ai-chat-send"
              onClick={sendMessage}
              disabled={!input.trim() || isLoading}
              aria-label="Send message"
              style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                background: input.trim() && !isLoading ? '#244E37' : '#D5CDC1',
                border: 'none',
                cursor: input.trim() && !isLoading ? 'pointer' : 'not-allowed',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                transition: 'background 0.15s, transform 0.1s',
              }}
              onMouseDown={e => { if (input.trim() && !isLoading) (e.currentTarget as HTMLButtonElement).style.transform = 'scale(0.92)'; }}
              onMouseUp={e => { (e.currentTarget as HTMLButtonElement).style.transform = 'scale(1)'; }}
            >
              <Send size={17} color="#fff" strokeWidth={2.5} />
            </button>
          </div>
        </div>
      )}

      {/* ── Keyframe animations ──────────────────────────────────────────── */}
      <style>{`
        @keyframes ownlySlideUp {
          from { opacity: 0; transform: translateY(20px) scale(0.97); }
          to   { opacity: 1; transform: translateY(0)   scale(1); }
        }
        @keyframes ownlyPulse {
          0%, 100% { opacity: 1; }
          50%      { opacity: 0.4; }
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to   { transform: rotate(360deg); }
        }
      `}</style>
    </>
  );
}
