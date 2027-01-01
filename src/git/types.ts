export interface CommitNode {
  id: string;
  message: string;
  parentIds: string[];
  /** Visual origin branch for stable lane coloring */
  branchOrigin: string;
  /** Monotonic creation index for deterministic topological ordering */
  seq: number;
  /** Optional annotation for special operations (merge, rebase copy, cherry-pick, revert) */
  kind?: 'normal' | 'merge' | 'rebase' | 'cherry-pick' | 'revert';
  /** Original commit id if copied via rebase/cherry-pick/revert */
  copiedFrom?: string;
  /** Real Git metadata when imported from a local repository */
  fullHash?: string;
  author?: string;
  date?: string;
}

export type HeadRef =
  | { type: 'branch'; name: string }
  | { type: 'detached'; commitId: string };

export interface RepoState {
  commits: Record<string, CommitNode>;
  branches: Record<string, string>;
  tags: Record<string, string>;
  head: HeadRef;
  seqCounter: number;
}

export interface HistoryEntry {
  id: string;
  label: string;
  command: string;
  description: string;
  snapshot: RepoState;
  timestamp: number;
}

export interface ActionResult {
  ok: boolean;
  state: RepoState;
  command: string;
  label: string;
  description: string;
  highlightCommitIds?: string[];
  error?: string;
}

export interface PresetScenario {
  id: string;
  name: string;
  summary: string;
  build: () => RepoState;
}

export interface LessonGoalCheck {
  id: string;
  text: string;
  done: boolean;
}

export interface LessonDefinition {
  id: string;
  number: string;
  title: string;
  summary: string;
  steps: string[];
  tip: string;
  commandHint: string;
  initialState: () => RepoState;
  evaluate: (state: RepoState, history: HistoryEntry[], undoCount: number) => LessonGoalCheck[];
}

export const BRANCH_PALETTE: string[] = [
  '#2563EB', // Cobalt (main)
  '#059669', // Emerald (feature)
  '#D97706', // Amber (release / hotfix alt)
  '#DC2626', // Coral Red (hotfix / bugfix)
  '#0D9488', // Teal
  '#7C3AED', // Indigo-Violet (only for 6th+ branch)
  '#E11D48', // Rose
];

export function getBranchColor(branchName: string, allBranches: string[]): string {
  if (branchName === 'main' || branchName === 'master') return '#2563EB';
  if (branchName.startsWith('hotfix') || branchName.startsWith('bugfix') || branchName.startsWith('fix')) {
    return '#DC2626';
  }
  if (branchName.startsWith('release')) return '#D97706';
  if (branchName.startsWith('feature') || branchName.startsWith('feat')) {
    const featList = allBranches
      .filter((b) => b.startsWith('feature') || b.startsWith('feat'))
      .sort();
    const idx = featList.indexOf(branchName);
    const featColors = ['#059669', '#0D9488', '#D97706', '#7C3AED'];
    return featColors[(idx >= 0 ? idx : 0) % featColors.length];
  }
  const sorted = [...allBranches].sort();
  const idx = sorted.indexOf(branchName);
  const nonMainPalette = ['#059669', '#D97706', '#0D9488', '#DC2626', '#7C3AED', '#E11D48'];
  return nonMainPalette[(idx >= 0 ? idx : Math.abs(hashString(branchName))) % nonMainPalette.length];
}

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  return hash;
}
