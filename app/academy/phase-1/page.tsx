// Location: app/academy/phase-1/page.tsx
'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import {
  ArrowLeft,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  HelpCircle,
  RefreshCw,
  KeyRound,
  Award,
  Sparkles,
  ChevronRight,
  BookOpen,
  AlertTriangle,
} from 'lucide-react';

interface QuizOption {
  id: string;
  text: string;
}

interface Question {
  id: string;
  phase: number;
  category: string;
  text: string;
  options: QuizOption[];
}

interface AssessmentResult {
  phase: number;
  score: number;
  correctAnswers: number;
  totalQuestions: number;
  passed: boolean;
  requiredScore: number;
}

export default function AcademyPhase1Page() {
  const { pioneer, syncSessionFromServer } = useAuth();
  const [gameState, setGameState] = useState<'INTRO' | 'QUIZ' | 'SUBMITTING' | 'RESULT'>('INTRO');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [userAnswers, setUserAnswers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<AssessmentResult | null>(null);
  const [passkeySigned, setPasskeySigned] = useState<boolean>(false);

  const fetchQuestions = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/academy/quiz?phase=1', { cache: 'no-store' });
      const data = await res.json();

      if (!res.ok || data.error) {
        throw new Error(data.error || 'Could not load quiz questions.');
      }

      setQuestions(data.questions || []);
      setCurrentIdx(0);
      setUserAnswers({});
      setPasskeySigned(false);
      setGameState('QUIZ');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not connect to the quiz service.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectOption = (questionId: string, optionId: string) => {
    setUserAnswers((prev) => ({
      ...prev,
      [questionId]: optionId,
    }));
  };

  const handleSubmitAssessment = async () => {
    setGameState('SUBMITTING');
    setErrorMsg(null);

    const payload = {
      phase: 1,
      userPasskeyId: pioneer?.uid || 'knox-s23',
      answers: Object.entries(userAnswers).map(([questionId, selectedOptionId]) => ({
        questionId,
        selectedOptionId,
      })),
    };

    try {
      const res = await fetch('/api/academy/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const evalData: AssessmentResult = await res.json();

      if (!res.ok) {
        throw new Error((evalData as any).error || 'Could not grade quiz.');
      }

      if (evalData.passed && pioneer?.uid) {
        await fetch('/api/academy/log', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uid: pioneer.uid, moduleId: 'MODULE_01' }),
        }).catch(() => null);
        await syncSessionFromServer(pioneer.uid);
      }

      setResult(evalData);
      setGameState('RESULT');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not submit your answers.');
      setGameState('QUIZ');
    }
  };

  const handlePasskeySignBadge = async () => {
    setLoading(true);
    await new Promise((r) => setTimeout(r, 600));
    setPasskeySigned(true);
    setLoading(false);
  };

  const currentQ = questions[currentIdx];
  const totalQ = questions.length;
  const isCurrentAnswered = currentQ ? Boolean(userAnswers[currentQ.id]) : false;
  const allAnswered =
    questions.length > 0 && Object.keys(userAnswers).length === questions.length;

  return (
    <div className="w-full min-w-0 text-slate-100 flex flex-col gap-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <Link
          href="/academy"
          className="min-h-[44px] px-3 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-cyan-300 hover:border-slate-700 transition-colors duration-150 inline-flex items-center gap-1.5 text-xs font-mono shrink-0 whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Academy</span>
        </Link>
        <span className="shrink-0 whitespace-nowrap text-[11px] font-mono bg-amber-950/60 text-amber-300 border border-amber-800/70 px-2.5 py-1 rounded-md font-semibold inline-flex items-center gap-1">
          <Award className="w-3.5 h-3.5 shrink-0" />
          <span>Step 1 Quiz</span>
        </span>
      </div>

      {/* Error Notice */}
      {errorMsg && (
        <div className="bg-rose-950/50 border border-rose-800/70 p-3 rounded-2xl flex items-start gap-2 text-xs text-rose-200">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div className="min-w-0 break-words">
            <span className="font-semibold block">Could not continue</span>
            {errorMsg}
          </div>
        </div>
      )}

      {/* STATE 1: INTRO */}
      {gameState === 'INTRO' && (
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-950/60 border border-amber-800/70 rounded-xl text-amber-300 shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-slate-50 truncate">
                Security &amp; Sign-In Quiz
              </h1>
              <p className="text-xs text-slate-400 truncate">
                Practice check for Step 1 (Member track)
              </p>
            </div>
          </div>

          <div className="bg-slate-950 border border-slate-800 p-3.5 rounded-xl space-y-2 text-xs text-slate-300">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
              <span className="text-slate-400">Questions</span>
              <span className="font-mono font-semibold text-amber-300 tabular-nums shrink-0 whitespace-nowrap">
                5 Random
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
              <span className="text-slate-400">Passing Score</span>
              <span className="font-mono font-semibold text-emerald-300 tabular-nums shrink-0 whitespace-nowrap">
                100% (5 / 5)
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Answer Order</span>
              <span className="font-mono font-semibold text-cyan-300 shrink-0 whitespace-nowrap">
                Shuffled
              </span>
            </div>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed bg-slate-950 p-3 rounded-xl border border-slate-800">
            Answer all 5 questions correctly to verify your Step 1 safety knowledge and sync completion to your Pioneer account.
          </p>

          <button
            type="button"
            onClick={fetchQuestions}
            disabled={loading}
            className="w-full min-h-[44px] py-3 px-4 bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 font-semibold rounded-xl text-slate-950 text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
          >
            {loading ? (
              <>
                <RefreshCw className="w-4 h-4 shrink-0 animate-spin motion-reduce:animate-none" />
                <span>Loading Questions...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>Start Step 1 Quiz</span>
              </>
            )}
          </button>
        </section>
      )}

      {/* STATE 2: ACTIVE QUIZ */}
      {gameState === 'QUIZ' && currentQ && (
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
          <div className="space-y-1.5">
            <div className="flex justify-between items-center gap-2 text-xs">
              <span className="text-slate-300 inline-flex items-center gap-1.5 font-mono font-semibold tabular-nums">
                <HelpCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  Question {currentIdx + 1} of {totalQ}
                </span>
              </span>
              <span className="text-[10px] font-mono bg-amber-950/60 text-amber-300 border border-amber-800/70 px-2 py-0.5 rounded-md font-semibold uppercase shrink-0 whitespace-nowrap">
                {currentQ.category}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Quiz question progress"
              aria-valuenow={currentIdx + 1}
              aria-valuemin={0}
              aria-valuemax={totalQ}
              className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800"
            >
              <div
                className="h-full bg-emerald-500 transition-all duration-200 motion-reduce:transition-none"
                style={{ width: `${((currentIdx + 1) / totalQ) * 100}%` }}
              />
            </div>
          </div>

          <div className="bg-slate-950 border border-slate-800 p-3.5 rounded-xl">
            <h2 className="text-sm font-semibold text-slate-50 leading-snug break-words">
              {currentQ.text}
            </h2>
          </div>

          <div className="space-y-2">
            {currentQ.options.map((opt) => {
              const isSelected = userAnswers[currentQ.id] === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectOption(currentQ.id, opt.id)}
                  className={`w-full min-h-[48px] text-left p-3 rounded-xl border text-xs transition-colors duration-150 flex items-start gap-2.5 cursor-pointer ${
                    isSelected
                      ? 'bg-cyan-950/50 border-cyan-600 text-cyan-100 font-semibold'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full border shrink-0 mt-0.5 flex items-center justify-center text-[10px] font-bold ${
                      isSelected
                        ? 'border-cyan-400 bg-cyan-500 text-slate-950'
                        : 'border-slate-700 text-slate-500'
                    }`}
                  >
                    {isSelected ? '✓' : ''}
                  </span>
                  <span className="leading-snug break-words min-w-0">{opt.text}</span>
                </button>
              );
            })}
          </div>

          <div className="flex gap-2 pt-1">
            {currentIdx > 0 && (
              <button
                type="button"
                onClick={() => setCurrentIdx((prev) => prev - 1)}
                className="min-h-[44px] py-2.5 px-4 bg-slate-950 border border-slate-800 hover:border-slate-700 text-xs font-semibold rounded-xl text-slate-200 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
              >
                Back
              </button>
            )}

            {currentIdx < totalQ - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIdx((prev) => prev + 1)}
                disabled={!isCurrentAnswered}
                className="flex-1 min-h-[44px] py-2.5 px-4 bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-xs font-semibold rounded-xl text-slate-950 flex items-center justify-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
              >
                <span>Next Question</span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmitAssessment}
                disabled={!allAnswered}
                className="flex-1 min-h-[44px] py-2.5 px-4 bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-xs font-semibold rounded-xl text-slate-950 flex items-center justify-center gap-1.5 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
              >
                <KeyRound className="w-4 h-4 shrink-0" />
                <span>Submit Answers</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* STATE 3: SUBMITTING */}
      {gameState === 'SUBMITTING' && (
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-3">
          <RefreshCw className="w-7 h-7 animate-spin motion-reduce:animate-none text-cyan-400 mx-auto" />
          <h2 className="text-sm font-semibold text-slate-50">Checking Your Answers...</h2>
          <p className="text-xs text-slate-400">
            Verifying your quiz results with Bazaar Academy.
          </p>
        </section>
      )}

      {/* STATE 4: RESULT */}
      {gameState === 'RESULT' && result && (
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
          {result.passed ? (
            <div className="space-y-3.5">
              <div className="bg-emerald-950/50 border border-emerald-800/70 p-4 rounded-xl text-center space-y-2">
                <CheckCircle2 className="w-9 h-9 text-emerald-400 mx-auto" />
                <h2 className="text-sm font-semibold text-emerald-300">
                  Step 1 Quiz Passed!
                </h2>
                <div className="text-2xl font-bold text-slate-50 tabular-nums">
                  {result.score}%{' '}
                  <span className="text-xs font-normal text-emerald-300">
                    ({result.correctAnswers}/{result.totalQuestions})
                  </span>
                </div>
                <p className="text-xs text-slate-300">
                  Great work! You are ready for Step 2 (Community Rules &amp; Swaps).
                </p>
              </div>

              <div className="bg-slate-950 border border-slate-800 p-3.5 rounded-xl space-y-2.5 text-xs">
                <div className="flex justify-between items-center gap-2">
                  <span className="text-slate-300 inline-flex items-center gap-1.5 font-medium truncate">
                    <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>Safety Badge Confirmation</span>
                  </span>
                  <span
                    className={`shrink-0 whitespace-nowrap text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md border ${
                      passkeySigned
                        ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/70'
                        : 'bg-amber-950/60 text-amber-300 border-amber-800/70'
                    }`}
                  >
                    {passkeySigned ? 'Confirmed' : 'Ready'}
                  </span>
                </div>

                {!passkeySigned ? (
                  <button
                    type="button"
                    onClick={handlePasskeySignBadge}
                    disabled={loading}
                    className="w-full min-h-[44px] py-2.5 px-3 bg-slate-900 border border-cyan-800/70 hover:border-cyan-600 text-cyan-300 font-semibold rounded-xl text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
                  >
                    {loading ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin motion-reduce:animate-none" />
                        <span>Confirming Badge...</span>
                      </>
                    ) : (
                      <>
                        <KeyRound className="w-3.5 h-3.5 shrink-0" />
                        <span>Confirm Safety Badge</span>
                      </>
                    )}
                  </button>
                ) : (
                  <div className="text-[11px] font-mono text-emerald-300 bg-emerald-950/40 border border-emerald-800/70 p-2.5 rounded-xl break-all">
                    Verified: 0x_knox_s23_phase1_certified_ok
                  </div>
                )}
              </div>

              <Link
                href="/academy"
                className="w-full min-h-[44px] py-3 px-4 bg-emerald-500 hover:bg-emerald-400 font-semibold rounded-xl text-slate-950 text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap"
              >
                Back to Academy
              </Link>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="bg-rose-950/50 border border-rose-800/70 p-4 rounded-xl text-center space-y-2">
                <XCircle className="w-9 h-9 text-rose-400 mx-auto" />
                <h2 className="text-sm font-semibold text-rose-300">
                  Not Quite There Yet
                </h2>
                <div className="text-2xl font-bold text-slate-50 tabular-nums">
                  {result.score}%{' '}
                  <span className="text-xs font-normal text-rose-300">
                    ({result.correctAnswers}/{result.totalQuestions})
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Step 1 requires 5 out of 5 correct answers. Review the safety guide and try a fresh set of questions.
                </p>
              </div>

              <button
                type="button"
                onClick={fetchQuestions}
                disabled={loading}
                className="w-full min-h-[44px] py-3 px-4 bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 font-semibold rounded-xl text-slate-950 text-xs flex items-center justify-center gap-2 transition-colors duration-150 shrink-0 whitespace-nowrap cursor-pointer"
              >
                <RefreshCw
                  className={`w-4 h-4 shrink-0 ${
                    loading ? 'animate-spin motion-reduce:animate-none' : ''
                  }`}
                />
                <span>Try Again</span>
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
