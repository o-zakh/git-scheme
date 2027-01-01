import React, { useState } from 'react';
import { CornerDownLeft, Terminal } from 'lucide-react';

interface CommandBarProps {
  lastCommand: string;
  lastMessage: string;
  lastIsError: boolean;
  onExecute: (raw: string) => void;
}

export const CommandBar: React.FC<CommandBarProps> = ({
  lastCommand,
  lastMessage,
  lastIsError,
  onExecute,
}) => {
  const [value, setValue] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    onExecute(value);
    setValue('');
  };

  return (
    <div className="shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] px-4 py-2.5">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
        <form onSubmit={handleSubmit} className="flex items-center gap-2 sm:w-[380px] shrink-0">
          <Terminal className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder='git commit -m "Правки" или git merge feature'
            aria-label="Ввод команды Git"
            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
          <button
            type="submit"
            aria-label="Выполнить команду"
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <CornerDownLeft className="w-3.5 h-3.5" />
          </button>
        </form>

        <div className="flex-1 min-w-0 flex items-center gap-2.5 text-xs overflow-hidden">
          {lastCommand && (
            <span className="font-mono font-medium text-slate-700 dark:text-slate-200 shrink-0 hidden md:inline">
              {lastCommand}
            </span>
          )}
          {lastCommand && (
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 hidden md:inline">
              ·
            </span>
          )}
          <span
            className={`truncate ${
              lastIsError
                ? 'text-red-600 dark:text-red-400 font-medium'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {lastMessage}
          </span>
        </div>
      </div>
    </div>
  );
};
