import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  FolderOpen,
  Loader2,
  Terminal,
  X,
} from 'lucide-react';
import {
  ImportedRepoResult,
  importFromGitLogText,
  importFromGitSource,
  sourceFromDirectoryHandle,
  sourceFromFileList,
} from '../git/localImport';

interface ImportRepoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImported: (result: ImportedRepoResult) => void;
}

const GIT_LOG_COMMAND =
  'git log --all --date-order --pretty=format:"%H|%P|%D|%at|%an|%s"';

export const ImportRepoModal: React.FC<ImportRepoModalProps> = ({
  isOpen,
  onClose,
  onImported,
}) => {
  const [tab, setTab] = useState<'folder' | 'log'>('folder');
  const [maxCommits, setMaxCommits] = useState<number>(150);
  const [logText, setLogText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const hasDirectoryPicker =
    typeof window !== 'undefined' && 'showDirectoryPicker' in window;

  const handlePickWithFSApi = async () => {
    setError(null);
    setLoading(true);
    try {
      const handle = await (window as any).showDirectoryPicker({ mode: 'read' });
      const source = await sourceFromDirectoryHandle(handle);
      if (!source) {
        setError(
          'В выбранной папке не найден каталог .git (и сама она не похожа на .git). Выберите корень проекта или саму папку .git.'
        );
        return;
      }
      const result = await importFromGitSource(source, maxCommits);
      onImported(result);
      onClose();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        // User simply cancelled the picker
        return;
      }
      setError(err?.message || 'Не удалось прочитать папку репозитория.');
    } finally {
      setLoading(false);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setError(null);
    setLoading(true);
    try {
      const source = sourceFromFileList(files);
      if (!source) {
        setError(
          'В выбранной папке не найдены файлы .git (HEAD, refs, objects). Попробуйте выбрать саму папку .git или используйте вкладку «Из git log».'
        );
        return;
      }
      const result = await importFromGitSource(source, maxCommits);
      onImported(result);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Ошибка при разборе локального репозитория.');
    } finally {
      setLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleImportLog = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const result = importFromGitLogText(logText, maxCommits);
      onImported(result);
      setLogText('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Не удалось разобрать вывод git log.');
    }
  };

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(GIT_LOG_COMMAND);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-[2px] p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-dialog-title"
        className="w-full max-w-lg rounded-xl bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2
              id="import-dialog-title"
              className="text-base font-bold text-slate-900 dark:text-slate-100"
            >
              Импорт репозитория Git
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Всё обрабатывается локально в браузере — файлы никуда не отправляются.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            aria-label="Закрыть окно импорта"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Method Tabs */}
        <div className="px-6 pt-4">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => {
                setTab('folder');
                setError(null);
              }}
              className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === 'folder'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5 shrink-0" />
              Из рабочей папки
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('log');
                setError(null);
              }}
              className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === 'log'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Terminal className="w-3.5 h-3.5 shrink-0" />
              Вставить git log
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">
          {/* Commit depth selector */}
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="text-slate-600 dark:text-slate-400">
              Сколько последних коммитов показать:
            </span>
            <select
              value={maxCommits}
              onChange={(e) => setMaxCommits(Number(e.target.value))}
              className="px-2.5 py-1.5 font-mono text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1117] text-slate-900 dark:text-slate-100"
            >
              <option value={80}>80 коммитов</option>
              <option value={150}>150 коммитов</option>
              <option value={400}>400 коммитов</option>
              <option value={0}>Вся история</option>
            </select>
          </div>

          {tab === 'folder' ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 p-5 text-center space-y-3">
                <FolderOpen className="w-8 h-8 mx-auto text-blue-600 dark:text-blue-400" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                    Выберите папку проекта или скрытую папку <span className="font-mono">.git</span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Поддерживаются обычные объекты, <span className="font-mono">packed-refs</span> и <span className="font-mono">pack</span>-файлы v2. После импорта можно изучать ветки и экспериментировать — ваш реальный репозиторий не изменится.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {hasDirectoryPicker && (
                    <button
                      type="button"
                      onClick={handlePickWithFSApi}
                      disabled={loading}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-60 transition-colors"
                    >
                      {loading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FolderOpen className="w-3.5 h-3.5" />
                      )}
                      {loading ? 'Читаю историю…' : 'Выбрать папку'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={loading}
                    className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors ${
                      hasDirectoryPicker
                        ? 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161B22] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                        : 'bg-blue-600 hover:bg-blue-700 text-white'
                    }`}
                  >
                    {hasDirectoryPicker ? 'Открыть через проводник' : 'Выбрать папку'}
                  </button>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  onChange={handleFileInputChange}
                  className="hidden"
                  {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                />
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Если браузер скрывает папку <span className="font-mono">.git</span>, переключитесь на вкладку «Вставить git log» — она работает в любом браузере и на любой ОС.
              </p>
            </div>
          ) : (
            <form onSubmit={handleImportLog} className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span>1. Выполните команду в папке проекта:</span>
                  <button
                    type="button"
                    onClick={handleCopyCommand}
                    className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3 h-3" />
                        Скопировано
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Копировать
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-2.5 rounded-md bg-[#141923] text-slate-100 font-mono text-[11px] overflow-x-auto select-all">
                  {GIT_LOG_COMMAND}
                </pre>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="git-log-paste"
                  className="block text-xs text-slate-600 dark:text-slate-400"
                >
                  2. Вставьте результат сюда:
                </label>
                <textarea
                  id="git-log-paste"
                  rows={6}
                  value={logText}
                  onChange={(e) => setLogText(e.target.value)}
                  placeholder={'a1b2c3d4...|e5f6a7b8...|HEAD -> main, origin/main|1735718400|Анна|Начальный коммит'}
                  className="w-full px-3 py-2 text-[11px] font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-y"
                />
              </div>

              <button
                type="submit"
                disabled={!logText.trim()}
                className="w-full py-2.5 px-4 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-45 transition-colors"
              >
                Построить граф
              </button>
            </form>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
