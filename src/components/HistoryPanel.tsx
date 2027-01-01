import React from 'react';
import { HistoryEntry } from '../git/types';

interface HistoryPanelProps {
  history: HistoryEntry[];
  historyIndex: number;
  onJumpTo: (index: number) => void;
}

export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  history,
  historyIndex,
  onJumpTo,
}) => {
  return (
    <div className="p-5 flex flex-col gap-4">
      <div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Журнал действий
        </h3>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          Нажмите на любой шаг, чтобы мгновенно вернуться к этому состоянию графа.
        </p>
      </div>

      <div className="space-y-1.5">
        {history.map((entry, idx) => {
          const isCurrent = idx === historyIndex;
          const isFuture = idx > historyIndex;

          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => onJumpTo(idx)}
              className={`w-full text-left px-3 py-2.5 rounded-md border transition-colors ${
                isCurrent
                  ? 'border-blue-600/50 bg-blue-50/70 dark:border-blue-500/50 dark:bg-blue-950/30'
                  : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#161B22] hover:bg-slate-50 dark:hover:bg-slate-800/60'
              } ${isFuture ? 'opacity-50' : 'opacity-100'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {entry.label}
                </span>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                  #{idx}
                </span>
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate">
                {entry.command}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
