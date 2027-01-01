import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  Copy,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  Lightbulb,
  RefreshCw,
  RotateCcw,
  Terminal,
} from 'lucide-react';
import { getHeadCommitId, getHeadLabel } from '../git/engine';
import { LessonDefinition, LessonGoalCheck, RepoState } from '../git/types';

interface TutorialPanelProps {
  lessons: LessonDefinition[];
  activeLessonIndex: number;
  completedIds: string[];
  goals: LessonGoalCheck[];
  repo: RepoState;
  selectedCommitId: string | null;
  onSelectLesson: (index: number) => void;
  onResetLesson: () => void;
  onCommit: (msg: string) => void;
  onCreateBranch: (name: string) => void;
  onMerge: (sourceRef: string) => void;
  onRebase: (ontoRef: string) => void;
  onCherryPick: (commitId: string) => void;
}

export const TutorialPanel: React.FC<TutorialPanelProps> = ({
  lessons,
  activeLessonIndex,
  completedIds,
  goals,
  repo,
  selectedCommitId,
  onSelectLesson,
  onResetLesson,
  onCommit,
  onCreateBranch,
  onMerge,
  onRebase,
  onCherryPick,
}) => {
  const [showCommand, setShowCommand] = useState(false);
  const [quickBranch, setQuickBranch] = useState('feature');
  const [quickMsg, setQuickMsg] = useState('');

  const lesson = lessons[activeLessonIndex];
  const allDone = goals.every((g) => g.done);
  const isLast = activeLessonIndex === lessons.length - 1;
  const headLabel = getHeadLabel(repo);
  const headCommitId = getHeadCommitId(repo);
  const selectedCommit = selectedCommitId ? repo.commits[selectedCommitId] : null;
  const otherBranches = Object.keys(repo.branches).filter(
    (b) => !(repo.head.type === 'branch' && repo.head.name === b)
  );

  return (
    <div className="flex flex-col divide-y divide-slate-200 dark:divide-slate-800">
      {/* Compact lesson selector strip */}
      <section className="p-5">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Курс для новичков
          </span>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {completedIds.length} / {lessons.length} пройдено
          </span>
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {lessons.map((item, idx) => {
            const isCurrent = idx === activeLessonIndex;
            const isDone = completedIds.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setShowCommand(false);
                  onSelectLesson(idx);
                }}
                title={`${item.number}. ${item.title}`}
                className={`h-8 rounded-md text-xs font-mono font-semibold tabular-nums transition-colors ${
                  isCurrent
                    ? 'bg-blue-600 text-white'
                    : isDone
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700'
                }`}
              >
                {item.number}
              </button>
            );
          })}
        </div>
      </section>

      {/* Current lesson card */}
      <section className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Урок {lesson.number} из {String(lessons.length).padStart(2, '0')}
            </div>
            <h2 className="mt-1 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-tight">
              {lesson.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onResetLesson}
            title="Начать урок заново"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {lesson.summary}
        </p>

        {/* Live Goal Checklist */}
        <div className="space-y-2 pt-1">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Цель урока
          </div>
          {goals.map((goal) => (
            <div
              key={goal.id}
              className={`flex items-start gap-2.5 text-sm leading-snug ${
                goal.done
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-700 dark:text-slate-300'
              }`}
            >
              {goal.done ? (
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Circle className="w-4 h-4 mt-0.5 shrink-0 text-slate-300 dark:text-slate-600" />
              )}
              <span className={goal.done ? 'line-through opacity-80' : ''}>{goal.text}</span>
            </div>
          ))}
        </div>

        {/* Success banner when completed */}
        {allDone && (
          <div className="rounded-lg p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900">
            <div className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">
              Отлично, урок пройден!
            </div>
            <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400 leading-relaxed">
              {isLast
                ? 'Вы освоили все базовые операции Git. Переключайтесь в «Песочница» для свободных экспериментов!'
                : 'Можете поэкспериментировать с текущим графом или перейти к следующему шагу.'}
            </p>
            {!isLast && (
              <button
                type="button"
                onClick={() => {
                  setShowCommand(false);
                  onSelectLesson(activeLessonIndex + 1);
                }}
                className="mt-3 w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
              >
                Следующий урок
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Helpful Tip */}
        <div className="rounded-lg p-3 bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-2">
          <div className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <Lightbulb className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{lesson.tip}</span>
          </div>
          <button
            type="button"
            onClick={() => setShowCommand((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
          >
            <Terminal className="w-3.5 h-3.5" />
            {showCommand ? 'Скрыть команду' : 'Показать команду Git'}
          </button>
          {showCommand && (
            <div className="font-mono text-xs px-2.5 py-2 rounded bg-[#141923] text-slate-100 select-all">
              {lesson.commandHint}
            </div>
          )}
        </div>
      </section>

      {/* Compact Action Shortcuts so learners never have to leave Tutorial mode */}
      <section className="p-5 space-y-3">
        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
          Быстрые действия
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onCommit(quickMsg);
            setQuickMsg('');
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={quickMsg}
            onChange={(e) => setQuickMsg(e.target.value)}
            placeholder="Коммит..."
            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
          <button
            type="submit"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap transition-colors"
          >
            <GitCommitHorizontal className="w-3.5 h-3.5 shrink-0" />
            Коммит
          </button>
        </form>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!quickBranch.trim()) return;
            onCreateBranch(quickBranch);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={quickBranch}
            onChange={(e) => setQuickBranch(e.target.value)}
            placeholder="Имя ветки"
            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
          <button
            type="submit"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161B22] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 whitespace-nowrap transition-colors"
          >
            <GitBranch className="w-3.5 h-3.5 shrink-0" />
            Ветка
          </button>
        </form>

        {otherBranches.length > 0 && (
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => onMerge(otherBranches[0])}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap transition-colors"
            >
              <GitMerge className="w-3.5 h-3.5 shrink-0" />
              Слить {otherBranches[0]}
            </button>
            <button
              type="button"
              onClick={() => onRebase(otherBranches[0])}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161B22] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 whitespace-nowrap transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              Rebase на {otherBranches[0]}
            </button>
          </div>
        )}

        {selectedCommit && selectedCommit.id !== headCommitId && (
          <div className="rounded-md p-2.5 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-mono font-semibold text-blue-600 dark:text-blue-400">
                {selectedCommit.id}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                {selectedCommit.message}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onCherryPick(selectedCommit.id)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap shrink-0 transition-colors"
            >
              <Copy className="w-3.5 h-3.5 shrink-0" />
              Cherry-pick
            </button>
          </div>
        )}

        <div className="text-[11px] text-slate-500 dark:text-slate-400">
          Активная ветка: <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{headLabel}</span>
        </div>
      </section>
    </div>
  );
};
