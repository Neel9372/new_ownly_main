'use client';

import React from 'react';
import type { ChatMessage } from '@/types';

interface Props {
  message: ChatMessage;
  isError?: boolean;
}

// ── Minimal inline markdown renderer ─────────────────────────────────────────
// Handles: **bold**, *italic*, `code`, ```blocks```, headings, bullets, links.
// react-markdown is not in the current deps; this avoids adding it for Phase 2.
function renderMarkdown(text: string): React.ReactNode[] {
  const lines = text.split('\n');
  const nodes: React.ReactNode[] = [];
  let codeBlock: string[] = [];
  let inCode = false;
  let key = 0;

  for (const line of lines) {
    if (line.startsWith('```')) {
      if (inCode) {
        nodes.push(
          <pre key={key++} style={{
            background: '#1E1E1E', color: '#D4D4D4',
            borderRadius: '8px', padding: '12px', margin: '6px 0',
            overflowX: 'auto', fontSize: '12px', lineHeight: 1.6,
            fontFamily: 'Consolas, monospace',
          }}>
            <code>{codeBlock.join('\n')}</code>
          </pre>
        );
        codeBlock = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }

    if (inCode) {
      codeBlock.push(line);
      continue;
    }

    if (line.startsWith('### ')) {
      nodes.push(<h3 key={key++} style={{ fontSize: '13px', fontWeight: 700, margin: '8px 0 4px', color: '#221D18' }}>{inlineFormat(line.slice(4))}</h3>);
    } else if (line.startsWith('## ')) {
      nodes.push(<h2 key={key++} style={{ fontSize: '14px', fontWeight: 700, margin: '8px 0 4px', color: '#221D18' }}>{inlineFormat(line.slice(3))}</h2>);
    } else if (line.startsWith('# ')) {
      nodes.push(<h1 key={key++} style={{ fontSize: '15px', fontWeight: 800, margin: '8px 0 4px', color: '#221D18' }}>{inlineFormat(line.slice(2))}</h1>);
    } else if (/^[-*] /.test(line)) {
      nodes.push(
        <li key={key++} style={{ marginLeft: '16px', marginBottom: '2px', fontSize: '13px', color: '#4F5B5C', lineHeight: 1.55 }}>
          {inlineFormat(line.slice(2))}
        </li>
      );
    } else if (line.trim() === '') {
      nodes.push(<div key={key++} style={{ height: '6px' }} />);
    } else {
      nodes.push(
        <p key={key++} style={{ margin: '2px 0', fontSize: '13px', color: '#4F5B5C', lineHeight: 1.6 }}>
          {inlineFormat(line)}
        </p>
      );
    }
  }

  return nodes;
}

function inlineFormat(text: string): React.ReactNode {
  // Process: **bold**, *italic*, `inline code`, [link](url)
  const parts: React.ReactNode[] = [];
  let remaining = text;
  let key = 0;

  while (remaining.length > 0) {
    // **bold**
    const boldMatch = remaining.match(/\*\*(.+?)\*\*/);
    // *italic*
    const italicMatch = remaining.match(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/);
    // `code`
    const codeMatch = remaining.match(/`(.+?)`/);
    // [link](url)
    const linkMatch = remaining.match(/\[(.+?)\]\((https?:\/\/[^\s)]+)\)/);

    // Find earliest match
    const candidates = [
      boldMatch   && { index: boldMatch.index!,   len: boldMatch[0].length,   type: 'bold',   content: boldMatch[1] },
      italicMatch && { index: italicMatch.index!, len: italicMatch[0].length, type: 'italic', content: italicMatch[1] },
      codeMatch   && { index: codeMatch.index!,   len: codeMatch[0].length,   type: 'code',   content: codeMatch[1] },
      linkMatch   && { index: linkMatch.index!,   len: linkMatch[0].length,   type: 'link',   content: linkMatch[1], href: linkMatch[2] },
    ].filter(Boolean) as Array<{ index: number; len: number; type: string; content: string; href?: string }>;

    if (candidates.length === 0) {
      parts.push(<span key={key++}>{remaining}</span>);
      break;
    }

    const earliest = candidates.reduce((a, b) => a.index < b.index ? a : b);

    if (earliest.index > 0) {
      parts.push(<span key={key++}>{remaining.slice(0, earliest.index)}</span>);
    }

    if (earliest.type === 'bold') {
      parts.push(<strong key={key++} style={{ fontWeight: 700, color: '#221D18' }}>{earliest.content}</strong>);
    } else if (earliest.type === 'italic') {
      parts.push(<em key={key++}>{earliest.content}</em>);
    } else if (earliest.type === 'code') {
      parts.push(
        <code key={key++} style={{
          background: '#F0EDE8', borderRadius: '4px', padding: '1px 5px',
          fontSize: '12px', fontFamily: 'Consolas, monospace', color: '#244E37',
        }}>
          {earliest.content}
        </code>
      );
    } else if (earliest.type === 'link') {
      parts.push(
        <a key={key++} href={earliest.href} target="_blank" rel="noopener noreferrer"
          style={{ color: '#244E37', textDecoration: 'underline', fontWeight: 600 }}>
          {earliest.content}
        </a>
      );
    }

    remaining = remaining.slice(earliest.index + earliest.len);
  }

  return <>{parts}</>;
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function AIChatMessage({ message, isError }: Props) {
  const isUser = message.role === 'user';

  return (
    <div style={{
      display: 'flex',
      justifyContent: isUser ? 'flex-end' : 'flex-start',
      alignItems: 'flex-end',
      gap: '8px',
    }}>
      {/* Assistant avatar */}
      {!isUser && (
        <div style={{
          width: '28px', height: '28px', borderRadius: '50%',
          background: '#244E37',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          flexShrink: 0, marginBottom: '2px',
        }}>
          <span style={{ fontSize: '13px' }}>🏠</span>
        </div>
      )}

      {/* Bubble */}
      <div style={{
        maxWidth: '82%',
        padding: '10px 14px',
        borderRadius: isUser ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
        background: isUser
          ? 'linear-gradient(135deg, #244E37 0%, #1a3d2b 100%)'
          : isError ? '#FFF5F5' : '#FFFFFF',
        border: isError ? '1px solid #FFC0C0' : isUser ? 'none' : '1px solid #E0D9CF',
        boxShadow: isUser
          ? '0 2px 8px rgba(36,78,55,0.2)'
          : '0 1px 4px rgba(34,29,24,0.06)',
        color: isUser ? '#fff' : '#221D18',
        wordBreak: 'break-word',
      }}>
        {isUser ? (
          <p style={{ margin: 0, fontSize: '13px', lineHeight: 1.6, color: '#fff' }}>
            {message.content}
          </p>
        ) : (
          <div style={{ fontSize: '13px', lineHeight: 1.6 }}>
            {renderMarkdown(message.content)}
          </div>
        )}
      </div>

      {/* User avatar */}
      {isUser && (
        <div style={{
          width: '28px', height: '28px', borderRadius: '50%',
          background: '#C68132',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          flexShrink: 0, marginBottom: '2px',
          fontSize: '11px', fontWeight: 700, color: '#fff',
        }}>
          You
        </div>
      )}
    </div>
  );
}
