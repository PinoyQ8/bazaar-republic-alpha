"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { useChat } from "@ai-sdk/react"; 
import { Message } from "ai";

export default function EldersChatSector() {
  const { pioneer } = useAuth();
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // 1. IGNITE THE MESH LINK (AI-SDK)
  const { messages, input, handleInputChange, handleSubmit, isLoading, error } = useChat({
    api: '/api/adjudicator/chat',
    initialMessages: [
      {
        id: "sys-01",
        role: "system",
        content: "E-NETWORK CHANNEL SECURED. P2P ENCRYPTION ACTIVE. \nADJUDICATOR ONLINE."
      }
    ]
  });

  // 2. AUTO-SCROLL: Keep the viewport locked to the latest logic
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, error, isLoading]);

  // 🛡️ FORMATTING: Terminal-grade timestamping
  const formatTime = (createdAt?: Date) => {
    if (!createdAt) return "LIVE";
    return new Date(createdAt).toLocaleTimeString('en-US', { 
      hour12: false, 
      hour: '2-digit', 
      minute: '2-digit', 
      second: '2-digit' 
    });
  };

  // 🛡️ ERROR PARSING: Safe extraction of Adjudicator rejection payloads
  const parseErrorMessage = (err: Error) => {
    try {
      // Attempt to extract JSON body if available
      const parsed = JSON.parse(err.message);
      return parsed.error || err.message;
    } catch {
      return err.message;
    }
  };

  return (
    <div className="flex flex-col w-full min-w-0 bg-slate-950 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
      <div className="flex flex-col flex-1 w-full rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden">
        {/* Header */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-800 bg-slate-950">
          <Link
            href="/academy"
            aria-label="Back to Academy"
            className="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-amber-300 hover:border-slate-700 transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </Link>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-slate-100 truncate">
              Elders Help Chat
            </h1>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className={`w-2 h-2 rounded-full shrink-0 ${error ? 'bg-rose-500' : 'bg-emerald-500'}`} />
              <p className={`text-[11px] font-mono truncate ${error ? 'text-rose-400' : 'text-emerald-400'}`}>
                {error ? 'Connection paused' : 'Encrypted channel ready'}
              </p>
            </div>
          </div>
        </div>

        {/* Message List */}
        <div className="flex-1 min-h-[280px] max-h-[52dvh] overflow-y-auto px-3.5 py-4 space-y-3">
          {messages.map((msg: Message) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'system' ? "items-center" : msg.role === 'user' ? "items-end" : "items-start"}`}
            >
              {msg.role === 'system' ? (
                <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 my-2">
                  <p className="text-[11px] font-mono text-slate-400 text-center whitespace-pre-wrap">
                    {msg.content}
                  </p>
                </div>
              ) : (
                <div className={`max-w-[85%] flex flex-col ${msg.role === 'user' ? "items-end" : "items-start"}`}>
                  <span className="text-[10px] font-mono text-slate-500 mb-1 px-1">
                    {msg.role === 'user' ? (pioneer?.username || "Pioneer") : "Elder Guide"} · {formatTime(msg.createdAt)}
                  </span>
                  <div className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm ${
                    msg.role === 'user'
                      ? "bg-emerald-600 text-slate-950 font-medium rounded-tr-none"
                      : "bg-slate-950 border border-slate-800 text-slate-200 rounded-tl-none"
                  }`}>
                    {msg.content}
                  </div>
                </div>
              )}
            </div>
          ))}

          {error && (
            <div className="bg-rose-950/60 border border-rose-800/70 rounded-xl px-3.5 py-2.5 w-full">
              <span className="text-[11px] font-mono text-rose-300 font-semibold block mb-0.5">
                Message Blocked
              </span>
              <p className="text-xs text-rose-200 break-words">
                {parseErrorMessage(error)}
              </p>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Form */}
        <div className="p-3 bg-slate-950 border-t border-slate-800">
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={input}
              onChange={handleInputChange}
              placeholder="Ask a question..."
              disabled={isLoading || !!error}
              className="flex-1 min-w-0 min-h-[44px] bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-600 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!input.trim() || isLoading || !!error}
              aria-label="Send message"
              className="min-h-[44px] min-w-[44px] px-3 flex items-center justify-center bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl transition-colors disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed shrink-0 whitespace-nowrap cursor-pointer"
            >
              {isLoading ? (
                <span className="w-4 h-4 border-2 border-slate-700 border-t-slate-950 rounded-full animate-spin motion-reduce:animate-none" />
              ) : (
                <span className="text-xs font-semibold">Send</span>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}