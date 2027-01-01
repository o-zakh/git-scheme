import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  MoveRight,
  RefreshCw,
  RotateCcw,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { getHeadCommitId, getHeadLabel } from '../git/engine';
import { RepoState, getBranchColor } from '../git/types';

interface SandboxPanelProps {
  repo: RepoState;
  selectedCommitId: string | null;
  onClearSelection: () => void;
  onCommit: (message: string) => void;
  onCreateBranch: (name: string, checkoutAfter: boolean, targetCommitId?: string) => void;
  onCheckoutBranch: (name: string) => void;
  onCheckoutCommit: (id: string) => void;
  onDeleteBranch: (name: string) => void;
  onRenameBranch: (oldName: string, newName: string) => void;
  onMerge: (sourceRef: string, options?: { noFF?: boolean }) => void;
  onRebase: (ontoRef: string) => void;
  onCherryPick: (commitId: string) => void;
  onRevert: (commitId: string) => void;
  onResetCurrentTo: (commitId: string) => void;
  onToggleTag: (tagName: string, commitId: string) => void;
}

export const SandboxPanel: React.FC<SandboxPanelProps> = ({
  repo,
  selectedCommitId,
  onClearSelection,
  onCommit,
  onCreateBranch,
  onCheckoutBranch,
  onCheckoutCommit,
  onDeleteBranch,
  onRenameBranch,
  onMerge,
  onRebase,
  onCherryPick,
  onRevert,
  onResetCurrentTo,
  onToggleTag,
}) => {
  const [commitMsg, setCommitMsg] = useState('');
  const [branchName, setBranchName] = useState('');
  const [checkoutOnCreate, setCheckoutOnCreate] = useState(true);
  const [mergeTarget, setMergeTarget] = useState('');
  const [noFF, setNoFF] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [renamingBranch, setRenamingBranch] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const allBranches = useMemo(() => Object.keys(repo.branches).sort(), [repo.branches]);
  const headLabel = getHeadLabel(repo);
  const headCommitId = getHeadCommitId(repo);
  const otherBranches = allBranches.filter(
    (b) => !(repo.head.type === 'branch' && repo.head.name === b)
  );
  const effectiveMergeSource =
    otherBranches.includes(mergeTarget) ? mergeTarget : otherBranches[0] ?? '';

  const selectedCommit = selectedCommitId ? repo.commits[selectedCommitId] : null;
  const selectedTags = selectedCommit
    ? Object.entries(repo.tags)
        .filter(([, cid]) => cid === selectedCommit.id)
        .map(([t]) => t)
    : [];

  const handleCommitSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCommit(commitMsg);
    setCommitMsg('');
  };

  const handleBranchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchName.trim()) return;
    onCreateBranch(branchName, checkoutOnCreate);
    setBranchName('');
  };

  const handleTagSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCommit || !tagInput.trim()) return;
    onToggleTag(tagInput, selectedCommit.id);
    setTagInput('');
  };

  const kindLabel = (kind?: string, parentCount = 1) => {
    if (kind === 'merge' || parentCount >= 2) return 'Merge-коммит';
    if (kind === 'rebase') return 'Копия (rebase)';
    if (kind === 'cherry-pick') return 'Копия (cherry-pick)';
    if (kind === 'revert') return 'Отмена (revert)';
    return 'Обычный коммит';
  };

  return (
    <div className="flex flex-col divide-y divide-slate-200 dark:divide-slate-800">
      {/* Selected Commit Inspector */}
      {selectedCommit && (
        <section className="p-5 bg-slate-50/70 dark:bg-slate-900/40">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                  {selectedCommit.id}
                </span>
                <span aria-hidden="true">·</span>
                <span>{kindLabel(selectedCommit.kind, selectedCommit.parentIds.length)}</span>
              </div>
              <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                {selectedCommit.message}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClearSelection}
              aria-label="Закрыть инспектор коммита"
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-2.5 text-xs text-slate-500 dark:text-slate-400 space-y-1">
            {selectedCommit.author && (
              <div>
                Автор:{' '}
                <span className="text-slate-700 dark:text-slate-300">
                  {selectedCommit.author}
                  {selectedCommit.date ? ` · ${selectedCommit.date}` : ''}
                </span>
              </div>
            )}
            {selectedCommit.fullHash && selectedCommit.fullHash !== selectedCommit.id && (
              <div className="truncate">
                Хеш:{' '}
                <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 select-all">
                  {selectedCommit.fullHash}
                </span>
              </div>
            )}
            <div>
              Родители:{' '}
              {selectedCommit.parentIds.length > 0 ? (
                <span className="font-mono text-slate-700 dark:text-slate-300">
                  {selectedCommit.parentIds.join(', ')}
                </span>
              ) : (
                <span>нет (корневой)</span>
              )}
            </div>
            {selectedCommit.copiedFrom && (
              <div>
                Скопирован из:{' '}
                <span className="font-mono text-slate-700 dark:text-slate-300">
                  {selectedCommit.copiedFrom}
                </span>
              </div>
            )}
            {selectedTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <span>Теги:</span>
                {selectedTags.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => onToggleTag(t, selectedCommit.id)}
                    className="inline-flex items-center gap-1 font-mono text-amber-700 dark:text-amber-400 hover:underline"
                    title="Нажмите, чтобы снять тег"
                  >
                    <Tag className="w-3 h-3" />
                    {t} ×
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onCheckoutCommit(selectedCommit.id)}
              disabled={selectedCommit.id === headCommitId && repo.head.type === 'detached'}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161B22] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 transition-colors whitespace-nowrap"
            >
              <MoveRight className="w-3.5 h-3.5 shrink-0" />
              Checkout сюда
            </button>
            <button
              type="button"
              onClick={() => onCherryPick(selectedCommit.id)}
              disabled={selectedCommit.id === headCommitId}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161B22] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 transition-colors whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5 shrink-0" />
              Cherry-pick
            </button>
            <button
              type="button"
              onClick={() => onMerge(selectedCommit.id)}
              disabled={selectedCommit.id === headCommitId}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161B22] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 transition-colors whitespace-nowrap"
            >
              <GitMerge className="w-3.5 h-3.5 shrink-0" />
              Слить в HEAD
            </button>
            <button
              type="button"
              onClick={() => onRevert(selectedCommit.id)}
              disabled={selectedCommit.parentIds.length === 0}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161B22] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              Revert
            </button>
          </div>

          <button
            type="button"
            onClick={() => onResetCurrentTo(selectedCommit.id)}
            disabled={selectedCommit.id === headCommitId}
            className="mt-2 w-full flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 disabled:opacity-45 transition-colors"
          >
            Перенести текущую ветку «{headLabel}» на {selectedCommit.id}
          </button>

          <form onSubmit={handleTagSubmit} className="mt-3 flex gap-2">
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="Добавить тег (напр. v2.0)"
              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161B22] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 whitespace-nowrap"
            >
              Тег
            </button>
          </form>
        </section>
      )}

      {/* Create Commit */}
      <section className="p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Новый коммит
          </h3>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            в {headLabel}
          </span>
        </div>
        <form onSubmit={handleCommitSubmit} className="space-y-2.5">
          <input
            type="text"
            value={commitMsg}
            onChange={(e) => setCommitMsg(e.target.value)}
            placeholder="Описание изменений (необязательно)"
            className="w-full px-3 py-2 text-sm rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
          <button
            type="submit"
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-md bg-blue-600 hover:bg-blue-700 text-white transition-colors"
          >
            <GitCommitHorizontal className="w-4 h-4 shrink-0" />
            Сделать коммит
          </button>
        </form>
      </section>

      {/* Create Branch */}
      <section className="p-5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
          Новая ветка
        </h3>
        <form onSubmit={handleBranchSubmit} className="space-y-2.5">
          <div className="flex gap-2">
            <input
              type="text"
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
              placeholder="feature/cart"
              className="flex-1 min-w-0 px-3 py-2 text-sm font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
            <button
              type="submit"
              className="flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161B22] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 whitespace-nowrap transition-colors"
            >
              <GitBranch className="w-4 h-4 shrink-0" />
              Создать
            </button>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={checkoutOnCreate}
              onChange={(e) => setCheckoutOnCreate(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            Сразу переключиться на новую ветку
          </label>
        </form>
      </section>

      {/* Merge & Rebase */}
      <section className="p-5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
          Объединить ветки
        </h3>
        {otherBranches.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Создайте хотя бы вторую ветку, чтобы попробовать слияние (Merge) или перебазирование (Rebase).
          </p>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>Выбрана:</span>
              <select
                value={effectiveMergeSource}
                onChange={(e) => setMergeTarget(e.target.value)}
                aria-label="Выберите ветку для слияния или перебазирования"
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] text-slate-900 dark:text-slate-100"
              >
                {otherBranches.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onMerge(effectiveMergeSource, { noFF })}
                className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-700 text-white transition-colors whitespace-nowrap"
              >
                <GitMerge className="w-3.5 h-3.5 shrink-0" />
                Слить в {headLabel}
              </button>
              <button
                type="button"
                onClick={() => onRebase(effectiveMergeSource)}
                className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161B22] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 transition-colors whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                Rebase на неё
              </button>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={noFF}
                onChange={(e) => setNoFF(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Всегда создавать merge-коммит (--no-ff)
            </label>
          </div>
        )}
      </section>

      {/* Branches List */}
      <section className="p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Ветки
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {allBranches.length}
          </span>
        </div>
        <div className="space-y-1">
          {allBranches.map((name) => {
            const color = getBranchColor(name, allBranches);
            const isActive = repo.head.type === 'branch' && repo.head.name === name;
            const tip = repo.branches[name];
            const isEditing = renamingBranch === name;

            return (
              <div
                key={name}
                className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-md transition-colors ${
                  isActive
                    ? 'bg-slate-100 dark:bg-slate-800/80'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                {isEditing ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (renameValue.trim() && renameValue !== name) {
                        onRenameBranch(name, renameValue);
                      }
                      setRenamingBranch(null);
                    }}
                    className="flex flex-1 items-center gap-1.5"
                  >
                    <input
                      autoFocus
                      type="text"
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onBlur={() => setRenamingBranch(null)}
                      className="flex-1 min-w-0 px-2 py-0.5 text-xs font-mono rounded border border-blue-500 bg-white dark:bg-[#0D1117]"
                    />
                    <button
                      type="submit"
                      onMouseDown={(e) => e.preventDefault()}
                      className="p-1 text-emerald-600"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onCheckoutBranch(name)}
                      className="flex flex-1 items-center gap-2 min-w-0 text-left"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: color }}
                      />
                      <span
                        className={`text-xs font-mono truncate ${
                          isActive
                            ? 'font-semibold text-slate-900 dark:text-slate-100'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {name}
                      </span>
                      {isActive && (
                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          HEAD
                        </span>
                      )}
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {tip}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingBranch(name);
                          setRenameValue(name);
                        }}
                        title="Переименовать"
                        className="opacity-0 group-hover:opacity-100 px-1 text-[10px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-opacity"
                      >
                        имя
                      </button>
                      {!isActive && allBranches.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeleteBranch(name)}
                          aria-label={`Удалить ветку ${name}`}
                          className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-red-600 transition-opacity"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
