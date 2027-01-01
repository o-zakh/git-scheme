import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  FolderOpen,
  Maximize2,
  Moon,
  Redo2,
  Sun,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CommandBar } from './components/CommandBar';
import { GitGraph } from './components/GitGraph';
import { HistoryPanel } from './components/HistoryPanel';
import { ImportRepoModal } from './components/ImportRepoModal';
import { SandboxPanel } from './components/SandboxPanel';
import { TutorialPanel } from './components/TutorialPanel';
import { ImportedRepoResult } from './git/localImport';
import { TUTORIAL_LESSONS } from './data/lessons';
import {
  cherryPick,
  checkout,
  cloneState,
  createBranch,
  createCommit,
  deleteBranch,
  getHeadCommitId,
  getHeadLabel,
  getReachableCommitIds,
  merge,
  moveBranch,
  rebase,
  renameBranch,
  revertCommit,
  runCommand,
  toggleTag,
} from './git/engine';
import { computeGraphLayout } from './git/layout';
import { PRESET_SCENARIOS } from './git/presets';
import { ActionResult, HistoryEntry, RepoState } from './git/types';

type AppMode = 'sandbox' | 'tutorial' | 'history';

const STORAGE_THEME_KEY = 'gitshema-theme';
const STORAGE_PROGRESS_KEY = 'gitshema-lessons-done';

function createInitialHistory(snapshot: RepoState, label: string, description: string): HistoryEntry {
  return {
    id: `init-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label,
    command: 'git init',
    description,
    snapshot: cloneState(snapshot),
    timestamp: Date.now(),
  };
}

export default function App() {
  const [mode, setMode] = useState<AppMode>('sandbox');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const [completedLessons, setCompletedLessons] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_PROGRESS_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [activeLessonIndex, setActiveLessonIndex] = useState(0);
  const [lessonUndoCount, setLessonUndoCount] = useState(0);
  const [scenarioMenuOpen, setScenarioMenuOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const scenarioRef = useRef<HTMLDivElement>(null);

  // Core undo/redo history stack
  const initialRepo = useMemo(() => PRESET_SCENARIOS[0].build(), []);
  const [history, setHistory] = useState<HistoryEntry[]>([
    createInitialHistory(
      initialRepo,
      'Старт: Базовый поток',
      'Потяните цветной ярлык ветки на любой коммит, чтобы сдвинуть её, или нажмите «Обучение» для пошагового курса.'
    ),
  ]);
  const [historyIndex, setHistoryIndex] = useState(0);

  const [selectedCommitId, setSelectedCommitId] = useState<string | null>(null);
  const [highlightIds, setHighlightIds] = useState<string[]>([]);
  const [lastFeedback, setLastFeedback] = useState<{
    command: string;
    message: string;
    isError: boolean;
  }>({
    command: 'git status',
    message:
      'Тяните ветку мышкой на коммит для переноса или на другую ветку для слияния (Merge / Rebase).',
    isError: false,
  });

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 32, y: 40 });
  const stageWrapperRef = useRef<HTMLDivElement>(null);

  const currentRepo = history[historyIndex]?.snapshot ?? initialRepo;
  const headCommitId = getHeadCommitId(currentRepo);
  const headLabel = getHeadLabel(currentRepo);
  const reachableIds = useMemo(() => getReachableCommitIds(currentRepo), [currentRepo]);
  const layout = useMemo(
    () => computeGraphLayout(currentRepo, reachableIds, headCommitId),
    [currentRepo, reachableIds, headCommitId]
  );

  // Apply theme class to document root
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(STORAGE_THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  // Persist tutorial progress
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PROGRESS_KEY, JSON.stringify(completedLessons));
    } catch {
      // ignore storage errors
    }
  }, [completedLessons]);

  // Close scenario popover on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (scenarioRef.current && !scenarioRef.current.contains(e.target as Node)) {
        setScenarioMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  // Auto-clear selection if commit disappears on scenario change
  useEffect(() => {
    if (selectedCommitId && !currentRepo.commits[selectedCommitId]) {
      setSelectedCommitId(null);
    }
  }, [currentRepo, selectedCommitId]);

  const fitGraphToView = useCallback(
    (targetLayout = layout) => {
      const rect = stageWrapperRef.current?.getBoundingClientRect();
      if (!rect) {
        setZoom(1);
        setPan({ x: 32, y: 40 });
        return;
      }
      const scaleX = (rect.width - 48) / targetLayout.width;
      const scaleY = (rect.height - 64) / targetLayout.height;
      const nextZoom = Math.min(1.12, Math.max(0.65, Math.min(scaleX, scaleY)));
      const centeredX = Math.max(16, (rect.width - targetLayout.width * nextZoom) / 2);
      const centeredY = Math.max(16, (rect.height - targetLayout.height * nextZoom) / 2);
      setZoom(Number(nextZoom.toFixed(2)));
      setPan({ x: centeredX, y: centeredY });
    },
    [layout]
  );

  // Initial gentle centering
  useEffect(() => {
    const timer = setTimeout(() => fitGraphToView(), 60);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Clear highlight halo softly after 1.6s
  useEffect(() => {
    if (highlightIds.length === 0) return;
    const t = setTimeout(() => setHighlightIds([]), 1600);
    return () => clearTimeout(t);
  }, [highlightIds]);

  const commitAction = useCallback(
    (result: ActionResult) => {
      if (!result.ok) {
        setLastFeedback({
          command: result.command,
          message: result.error ?? result.description,
          isError: true,
        });
        return;
      }

      const entry: HistoryEntry = {
        id: `step-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: result.label,
        command: result.command,
        description: result.description,
        snapshot: cloneState(result.state),
        timestamp: Date.now(),
      };

      setHistory((prev) => {
        const sliced = prev.slice(0, historyIndex + 1);
        const next = [...sliced, entry].slice(-60);
        return next;
      });
      setHistoryIndex((prev) => Math.min(prev + 1, 59));
      setLastFeedback({
        command: result.command,
        message: result.description,
        isError: false,
      });
      if (result.highlightCommitIds?.length) {
        setHighlightIds(result.highlightCommitIds);
      }
    },
    [historyIndex]
  );

  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;

  const handleUndo = useCallback(() => {
    if (!canUndo) return;
    const targetIdx = historyIndex - 1;
    setHistoryIndex(targetIdx);
    if (mode === 'tutorial') {
      setLessonUndoCount((c) => c + 1);
    }
    const target = history[targetIdx];
    setLastFeedback({
      command: 'undo',
      message: `Отменено действие. Возврат к шагу «${target.label}».`,
      isError: false,
    });
  }, [canUndo, history, historyIndex, mode]);

  const handleRedo = useCallback(() => {
    if (!canRedo) return;
    const targetIdx = historyIndex + 1;
    setHistoryIndex(targetIdx);
    const target = history[targetIdx];
    setLastFeedback({
      command: 'redo',
      message: `Повторено действие «${target.label}».`,
      isError: false,
    });
  }, [canRedo, history, historyIndex]);

  // Global keyboard shortcuts for Undo / Redo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const loadScenario = useCallback(
    (scenarioId: string) => {
      const found = PRESET_SCENARIOS.find((s) => s.id === scenarioId);
      if (!found) return;
      const snap = found.build();
      setHistory([createInitialHistory(snap, `Сценарий: ${found.name}`, found.summary)]);
      setHistoryIndex(0);
      setSelectedCommitId(null);
      setHighlightIds([]);
      setScenarioMenuOpen(false);
      setMode('sandbox');
      setLastFeedback({
        command: 'git reset',
        message: `Загружен сценарий «${found.name}». ${found.summary}`,
        isError: false,
      });
      setTimeout(() => {
        const nextLayout = computeGraphLayout(snap, getReachableCommitIds(snap), getHeadCommitId(snap));
        fitGraphToView(nextLayout);
      }, 40);
    },
    [fitGraphToView]
  );

  const loadLesson = useCallback(
    (index: number) => {
      const lesson = TUTORIAL_LESSONS[index];
      if (!lesson) return;
      const snap = lesson.initialState();
      setActiveLessonIndex(index);
      setLessonUndoCount(0);
      setHistory([createInitialHistory(snap, `Урок ${lesson.number}: ${lesson.title}`, lesson.summary)]);
      setHistoryIndex(0);
      setSelectedCommitId(null);
      setHighlightIds([]);
      setLastFeedback({
        command: `lesson ${lesson.number}`,
        message: lesson.tip,
        isError: false,
      });
      setTimeout(() => {
        const nextLayout = computeGraphLayout(snap, getReachableCommitIds(snap), getHeadCommitId(snap));
        fitGraphToView(nextLayout);
      }, 40);
    },
    [fitGraphToView]
  );

  const handleImportedRepo = useCallback(
    (result: ImportedRepoResult) => {
      const summary =
        result.totalCommitsFound > result.importedCommitCount
          ? `Показаны последние ${result.importedCommitCount} из ${result.totalCommitsFound} коммитов (${result.branchCount} вет.).`
          : `Загружены все ${result.importedCommitCount} коммитов и ${result.branchCount} вет.`;
      setHistory([
        createInitialHistory(
          result.state,
          `Импорт: ${result.repoName}`,
          `${summary} Изменения здесь безопасны и не трогают ваши файлы.`
        ),
      ]);
      setHistoryIndex(0);
      setSelectedCommitId(null);
      setHighlightIds([]);
      setMode('sandbox');
      setLastFeedback({
        command: `import (${result.sourceLabel})`,
        message: `${result.repoName} — ${summary}`,
        isError: false,
      });
      setTimeout(() => {
        const nextLayout = computeGraphLayout(
          result.state,
          getReachableCommitIds(result.state),
          getHeadCommitId(result.state)
        );
        fitGraphToView(nextLayout);
      }, 40);
    },
    [fitGraphToView]
  );

  const handleModeSwitch = (nextMode: AppMode) => {
    setMode(nextMode);
    if (nextMode === 'tutorial') {
      loadLesson(activeLessonIndex);
    }
  };

  // Evaluate live lesson goals using full history so Undo preserves prior move action
  const activeLesson = TUTORIAL_LESSONS[activeLessonIndex];
  const lessonGoals = useMemo(
    () => activeLesson.evaluate(currentRepo, history, lessonUndoCount),
    [activeLesson, currentRepo, history, lessonUndoCount]
  );

  useEffect(() => {
    if (mode !== 'tutorial') return;
    if (lessonGoals.every((g) => g.done) && !completedLessons.includes(activeLesson.id)) {
      setCompletedLessons((prev) => [...prev, activeLesson.id]);
    }
  }, [mode, lessonGoals, activeLesson.id, completedLessons]);

  // Action wrappers supporting optional target branch switch before merge/rebase
  const handleMerge = (sourceRef: string, opts?: { noFF?: boolean; targetBranch?: string }) => {
    if (opts?.targetBranch && !(currentRepo.head.type === 'branch' && currentRepo.head.name === opts.targetBranch)) {
      const switched = checkout(currentRepo, opts.targetBranch);
      if (!switched.ok) {
        commitAction(switched);
        return;
      }
      const merged = merge(switched.state, sourceRef, { noFF: opts.noFF });
      commitAction(merged);
      return;
    }
    commitAction(merge(currentRepo, sourceRef, { noFF: opts?.noFF }));
  };

  const handleRebase = (ontoRef: string, sourceBranch?: string) => {
    if (sourceBranch && !(currentRepo.head.type === 'branch' && currentRepo.head.name === sourceBranch)) {
      const switched = checkout(currentRepo, sourceBranch);
      if (!switched.ok) {
        commitAction(switched);
        return;
      }
      commitAction(rebase(switched.state, ontoRef));
      return;
    }
    commitAction(rebase(currentRepo, ontoRef));
  };

  const handleResetCurrentTo = (commitId: string) => {
    if (currentRepo.head.type === 'branch') {
      commitAction(moveBranch(currentRepo, currentRepo.head.name, commitId));
    } else {
      commitAction(checkout(currentRepo, commitId));
    }
  };

  const totalCommits = Object.keys(currentRepo.commits).length;
  const totalBranches = Object.keys(currentRepo.branches).length;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#F6F7F9] dark:bg-[#0D1117]">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="shrink-0 h-14 flex items-center justify-between gap-8 px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] z-30">
        {/* Zone 1: Single wordmark element */}
        <button
          type="button"
          onClick={() => handleModeSwitch('sandbox')}
          className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
        >
          GitСхема
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav className="flex items-center gap-6 text-sm font-medium h-full">
          {(
            [
              { id: 'sandbox', label: 'Песочница' },
              { id: 'tutorial', label: 'Обучение' },
              { id: 'history', label: 'История' },
            ] as const
          ).map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleModeSwitch(item.id)}
                className={`relative h-full inline-flex items-center whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'text-slate-900 dark:text-slate-100 font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600 dark:bg-blue-400" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action with preset scenario selector */}
        <div ref={scenarioRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setScenarioMenuOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-[#141923] dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
          >
            Сценарии
            <ChevronDown className="w-3.5 h-3.5" />
          </button>

          {scenarioMenuOpen && (
            <div className="absolute right-0 mt-2 w-72 rounded-lg bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-700 shadow-lg p-1.5 z-50">
              {PRESET_SCENARIOS.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => loadScenario(sc.id)}
                  className="w-full text-left px-3 py-2.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {sc.name}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    {sc.summary}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Left Stage: Toolbar + Interactive Graph + Command Bar */}
        <main className="flex-1 flex flex-col min-w-0 min-h-[380px]">
          {/* Workspace Toolbar */}
          <div className="shrink-0 h-11 flex items-center justify-between gap-4 px-4 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-[#161B22]/90">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleUndo}
                disabled={!canUndo}
                title="Отменить (Ctrl+Z)"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Отменить</span>
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!canRedo}
                title="Повторить (Ctrl+Shift+Z)"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <Redo2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Повторить</span>
              </button>
              <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" />
              <button
                type="button"
                onClick={() => setImportModalOpen(true)}
                title="Импортировать локальный репозиторий (.git или git log)"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Импорт .git</span>
              </button>
            </div>

            {/* Clean unboxed metadata */}
            <div className="hidden md:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
              <span>{totalCommits} комм.</span>
              <span aria-hidden="true">·</span>
              <span>{totalBranches} вет.</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-700 dark:text-slate-300">
                HEAD → {headLabel}
              </span>
            </div>

            {/* Zoom & Theme Controls */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.12).toFixed(2))))}
                aria-label="Уменьшить масштаб"
                className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="w-10 text-center text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.85, Number((z + 0.12).toFixed(2))))}
                aria-label="Увеличить масштаб"
                className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => fitGraphToView()}
                title="Вписать граф в экран"
                aria-label="Вписать граф в экран"
                className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
              <span aria-hidden="true" className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" />
              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                aria-label={darkMode ? 'Светлая тема' : 'Тёмная тема'}
                title={darkMode ? 'Светлая тема' : 'Тёмная тема'}
                className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* Detached HEAD Helper Notice */}
          {currentRepo.head.type === 'detached' && (
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  Режим detached HEAD ({currentRepo.head.commitId}). Новые коммиты могут остаться без ветки.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const idx = Object.keys(currentRepo.branches).length + 1;
                  commitAction(createBranch(currentRepo, `saved-${idx}`, undefined, true));
                }}
                className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white font-medium whitespace-nowrap transition-colors"
              >
                Создать ветку здесь
              </button>
            </div>
          )}

          {/* Graph Viewport */}
          <div ref={stageWrapperRef} className="flex-1 min-h-0 relative">
            <GitGraph
              repo={currentRepo}
              layout={layout}
              selectedCommitId={selectedCommitId}
              highlightIds={highlightIds}
              zoom={zoom}
              onZoomChange={setZoom}
              pan={pan}
              onPanChange={setPan}
              onSelectCommit={setSelectedCommitId}
              onCheckoutCommit={(id) => commitAction(checkout(currentRepo, id))}
              onCheckoutBranch={(b) => commitAction(checkout(currentRepo, b))}
              onMoveBranch={(b, id) => commitAction(moveBranch(currentRepo, b, id))}
              onMerge={(src, targetBranch) => handleMerge(src, { targetBranch })}
              onRebase={(onto, srcBranch) => handleRebase(onto, srcBranch)}
              onCherryPick={(id) => commitAction(cherryPick(currentRepo, id))}
              onResetCurrentTo={handleResetCurrentTo}
            />
          </div>

          {/* Bottom Command Bar */}
          <CommandBar
            lastCommand={lastFeedback.command}
            lastMessage={lastFeedback.message}
            lastIsError={lastFeedback.isError}
            onExecute={(raw) => commitAction(runCommand(currentRepo, raw))}
          />
        </main>

        {/* Right Control / Concept Deck */}
        <aside className="w-full lg:w-[356px] xl:w-[376px] shrink-0 max-h-[45vh] lg:max-h-none overflow-y-auto panel-scroll border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22]">
          {mode === 'sandbox' && (
            <SandboxPanel
              repo={currentRepo}
              selectedCommitId={selectedCommitId}
              onClearSelection={() => setSelectedCommitId(null)}
              onCommit={(msg) => commitAction(createCommit(currentRepo, msg))}
              onCreateBranch={(name, checkoutAfter, targetId) =>
                commitAction(createBranch(currentRepo, name, targetId, checkoutAfter))
              }
              onCheckoutBranch={(b) => commitAction(checkout(currentRepo, b))}
              onCheckoutCommit={(id) => commitAction(checkout(currentRepo, id))}
              onDeleteBranch={(b) => commitAction(deleteBranch(currentRepo, b))}
              onRenameBranch={(oldName, newName) =>
                commitAction(renameBranch(currentRepo, oldName, newName))
              }
              onMerge={(src, opts) => handleMerge(src, opts)}
              onRebase={(onto) => handleRebase(onto)}
              onCherryPick={(id) => commitAction(cherryPick(currentRepo, id))}
              onRevert={(id) => commitAction(revertCommit(currentRepo, id))}
              onResetCurrentTo={handleResetCurrentTo}
              onToggleTag={(t, id) => commitAction(toggleTag(currentRepo, t, id))}
            />
          )}

          {mode === 'tutorial' && (
            <TutorialPanel
              lessons={TUTORIAL_LESSONS}
              activeLessonIndex={activeLessonIndex}
              completedIds={completedLessons}
              goals={lessonGoals}
              repo={currentRepo}
              selectedCommitId={selectedCommitId}
              onSelectLesson={loadLesson}
              onResetLesson={() => loadLesson(activeLessonIndex)}
              onCommit={(msg) => commitAction(createCommit(currentRepo, msg))}
              onCreateBranch={(name) => commitAction(createBranch(currentRepo, name, undefined, true))}
              onMerge={(src) => handleMerge(src)}
              onRebase={(onto) => handleRebase(onto)}
              onCherryPick={(id) => commitAction(cherryPick(currentRepo, id))}
            />
          )}

          {mode === 'history' && (
            <HistoryPanel
              history={history}
              historyIndex={historyIndex}
              onJumpTo={(idx) => {
                setHistoryIndex(idx);
                setLastFeedback({
                  command: history[idx].command,
                  message: `Переход к шагу #${idx}: «${history[idx].label}».`,
                  isError: false,
                });
              }}
            />
          )}
        </aside>
      </div>

      <ImportRepoModal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImported={handleImportedRepo}
      />
    </div>
  );
}
