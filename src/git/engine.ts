import { ActionResult, CommitNode, RepoState } from './types';

const SHORT_HEX_POOL = '0123456789abcdef';

export function generateHash(seq: number, salt = ''): string {
  const seedStr = `git-shema-${seq}-${salt}`;
  let h1 = 0xdeadbeef ^ seedStr.length;
  let h2 = 0x41c6ce57 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) {
    const ch = seedStr.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const combined = ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16)).slice(0, 6);
  if (combined.length === 6) return combined;
  let out = combined;
  while (out.length < 6) {
    out += SHORT_HEX_POOL[(seq + out.length) % 16];
  }
  return out;
}

export function cloneState(state: RepoState): RepoState {
  const commits: Record<string, CommitNode> = {};
  for (const [id, c] of Object.entries(state.commits)) {
    commits[id] = { ...c, parentIds: [...c.parentIds] };
  }
  return {
    commits,
    branches: { ...state.branches },
    tags: { ...state.tags },
    head:
      state.head.type === 'branch'
        ? { type: 'branch', name: state.head.name }
        : { type: 'detached', commitId: state.head.commitId },
    seqCounter: state.seqCounter,
  };
}

export function getHeadCommitId(state: RepoState): string {
  if (state.head.type === 'branch') {
    return state.branches[state.head.name];
  }
  return state.head.commitId;
}

export function getHeadLabel(state: RepoState): string {
  return state.head.type === 'branch' ? state.head.name : state.head.commitId.slice(0, 6);
}

export function resolveRef(state: RepoState, ref: string): string | null {
  const cleaned = ref.trim();
  if (!cleaned) return null;
  if (cleaned === 'HEAD') return getHeadCommitId(state);
  if (cleaned.startsWith('HEAD~')) {
    const steps = parseInt(cleaned.slice(5), 10);
    if (!Number.isFinite(steps) || steps < 0) return null;
    let cur = getHeadCommitId(state);
    for (let i = 0; i < steps; i++) {
      const node = state.commits[cur];
      if (!node || node.parentIds.length === 0) return null;
      cur = node.parentIds[0];
    }
    return cur;
  }
  if (state.branches[cleaned]) return state.branches[cleaned];
  if (state.tags[cleaned]) return state.tags[cleaned];
  if (state.commits[cleaned]) return cleaned;
  // Partial hash prefix match
  const matched = Object.keys(state.commits).find((id) => id.startsWith(cleaned));
  return matched ?? null;
}

export function isAncestor(state: RepoState, maybeAncestorId: string, commitId: string): boolean {
  if (maybeAncestorId === commitId) return true;
  const visited = new Set<string>();
  const stack = [commitId];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (visited.has(current)) continue;
    visited.add(current);
    const node = state.commits[current];
    if (!node) continue;
    for (const pid of node.parentIds) {
      if (pid === maybeAncestorId) return true;
      stack.push(pid);
    }
  }
  return false;
}

export function getAllAncestors(state: RepoState, commitId: string): Set<string> {
  const set = new Set<string>();
  const stack = [commitId];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (set.has(current)) continue;
    set.add(current);
    const node = state.commits[current];
    if (!node) continue;
    for (const pid of node.parentIds) {
      stack.push(pid);
    }
  }
  return set;
}

export function getReachableCommitIds(state: RepoState): Set<string> {
  const reachable = new Set<string>();
  const roots = [
    ...Object.values(state.branches),
    ...Object.values(state.tags),
    getHeadCommitId(state),
  ];
  for (const r of roots) {
    if (!r || !state.commits[r]) continue;
    for (const id of getAllAncestors(state, r)) {
      reachable.add(id);
    }
  }
  return reachable;
}

export function findMergeBase(state: RepoState, idA: string, idB: string): string | null {
  const ancA = getAllAncestors(state, idA);
  // BFS from idB to find closest common ancestor by sequence depth
  const visited = new Set<string>();
  const queue = [idB];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    if (ancA.has(cur)) return cur;
    const node = state.commits[cur];
    if (node) {
      for (const pid of node.parentIds) {
        queue.push(pid);
      }
    }
  }
  return null;
}

export function getCommitsToReplay(state: RepoState, baseId: string, tipId: string): CommitNode[] {
  const baseAncestors = getAllAncestors(state, baseId);
  const visited = new Set<string>();
  const collected: CommitNode[] = [];

  function walk(id: string) {
    if (visited.has(id) || baseAncestors.has(id)) return;
    visited.add(id);
    const node = state.commits[id];
    if (!node) return;
    if (node.parentIds[0]) {
      walk(node.parentIds[0]);
    }
    collected.push(node);
  }

  walk(tipId);
  return collected;
}

export function createCommit(
  state: RepoState,
  message: string,
  opts?: { kind?: CommitNode['kind']; copiedFrom?: string; extraParentId?: string }
): ActionResult {
  const next = cloneState(state);
  const headId = getHeadCommitId(next);
  const cleanMsg = message.trim() || `Изменения #${next.seqCounter}`;
  const originBranch =
    next.head.type === 'branch' ? next.head.name : next.commits[headId]?.branchOrigin ?? 'main';

  const id = uniqueHash(next, cleanMsg);
  const parentIds = opts?.extraParentId ? [headId, opts.extraParentId] : [headId];

  next.commits[id] = {
    id,
    message: cleanMsg,
    parentIds,
    branchOrigin: originBranch,
    seq: next.seqCounter++,
    kind: opts?.kind ?? 'normal',
    copiedFrom: opts?.copiedFrom,
  };

  if (next.head.type === 'branch') {
    next.branches[next.head.name] = id;
  } else {
    next.head = { type: 'detached', commitId: id };
  }

  return {
    ok: true,
    state: next,
    command: `git commit -m "${cleanMsg}"`,
    label: `Коммит «${truncate(cleanMsg, 26)}»`,
    description:
      next.head.type === 'branch'
        ? `Создан новый коммит ${id} в ветке «${next.head.name}». Указатель ветки сдвинулся вперёд.`
        : `Создан коммит ${id} в режиме отсоединённого HEAD. Создайте ветку, чтобы не потерять его.`,
    highlightCommitIds: [id],
  };
}

export function createBranch(
  state: RepoState,
  name: string,
  targetRef?: string,
  checkoutAfter = true
): ActionResult {
  const cleanName = sanitizeBranchName(name);
  if (!cleanName) {
    return fail(state, `git branch ${name}`, 'Введите корректное имя ветки (без пробелов).');
  }
  if (state.branches[cleanName]) {
    return fail(state, `git branch ${cleanName}`, `Ветка «${cleanName}» уже существует.`);
  }
  const targetId = targetRef ? resolveRef(state, targetRef) : getHeadCommitId(state);
  if (!targetId || !state.commits[targetId]) {
    return fail(state, `git branch ${cleanName}`, 'Целевой коммит не найден.');
  }

  const next = cloneState(state);
  next.branches[cleanName] = targetId;
  if (checkoutAfter) {
    next.head = { type: 'branch', name: cleanName };
  }

  const cmd = checkoutAfter
    ? `git checkout -b ${cleanName}${targetRef ? ` ${targetRef}` : ''}`
    : `git branch ${cleanName}${targetRef ? ` ${targetRef}` : ''}`;

  return {
    ok: true,
    state: next,
    command: cmd,
    label: checkoutAfter ? `Новая ветка «${cleanName}»` : `Создана ветка «${cleanName}»`,
    description: checkoutAfter
      ? `Создана ветка «${cleanName}» на коммите ${targetId} и выполнена проверка (HEAD переключён на неё).`
      : `Создан указатель ветки «${cleanName}» на коммите ${targetId}. Вы остались на прежней ветке.`,
    highlightCommitIds: [targetId],
  };
}

export function checkout(state: RepoState, target: string): ActionResult {
  const clean = target.trim();
  const next = cloneState(state);

  if (next.branches[clean]) {
    next.head = { type: 'branch', name: clean };
    const cid = next.branches[clean];
    return {
      ok: true,
      state: next,
      command: `git switch ${clean}`,
      label: `Переход на «${clean}»`,
      description: `Указатель HEAD теперь указывает на ветку «${clean}» (коммит ${cid}).`,
      highlightCommitIds: [cid],
    };
  }

  const resolvedId = resolveRef(next, clean);
  if (resolvedId && next.commits[resolvedId]) {
    next.head = { type: 'detached', commitId: resolvedId };
    return {
      ok: true,
      state: next,
      command: `git checkout ${resolvedId}`,
      label: `HEAD на ${resolvedId}`,
      description: `Режим detached HEAD: вы смотрите на коммит ${resolvedId} напрямую, без привязки к ветке.`,
      highlightCommitIds: [resolvedId],
    };
  }

  return fail(state, `git switch ${clean}`, `Ветка или коммит «${clean}» не найдены.`);
}

export function moveBranch(state: RepoState, branchName: string, targetCommitId: string): ActionResult {
  if (!state.branches[branchName]) {
    return fail(state, `git branch -f ${branchName} ${targetCommitId}`, `Ветка «${branchName}» не найдена.`);
  }
  if (!state.commits[targetCommitId]) {
    return fail(state, `git branch -f ${branchName} ${targetCommitId}`, 'Целевой коммит не найден.');
  }
  const currentTarget = state.branches[branchName];
  if (currentTarget === targetCommitId) {
    return fail(state, `git branch -f ${branchName} ${targetCommitId}`, `Ветка «${branchName}» уже указывает на этот коммит.`);
  }

  const next = cloneState(state);
  next.branches[branchName] = targetCommitId;
  const isCurrent = next.head.type === 'branch' && next.head.name === branchName;
  const cmd = isCurrent
    ? `git reset --hard ${targetCommitId}`
    : `git branch -f ${branchName} ${targetCommitId}`;

  return {
    ok: true,
    state: next,
    command: cmd,
    label: `Ветка «${branchName}» → ${targetCommitId}`,
    description: isCurrent
      ? `Текущая ветка «${branchName}» переставлена с ${currentTarget} на ${targetCommitId}. Недостижимые коммиты стали полупрозрачными.`
      : `Указатель ветки «${branchName}» перенесён с ${currentTarget} на ${targetCommitId}. История коммитов не удалена мгновенно.`,
    highlightCommitIds: [targetCommitId],
  };
}

export function renameBranch(state: RepoState, oldName: string, newName: string): ActionResult {
  const cleanNew = sanitizeBranchName(newName);
  if (!state.branches[oldName]) {
    return fail(state, `git branch -m ${oldName} ${cleanNew}`, `Ветка «${oldName}» не найдена.`);
  }
  if (!cleanNew) {
    return fail(state, `git branch -m ${oldName} ${newName}`, 'Введите корректное новое имя.');
  }
  if (state.branches[cleanNew]) {
    return fail(state, `git branch -m ${oldName} ${cleanNew}`, `Ветка «${cleanNew}» уже существует.`);
  }

  const next = cloneState(state);
  next.branches[cleanNew] = next.branches[oldName];
  delete next.branches[oldName];
  if (next.head.type === 'branch' && next.head.name === oldName) {
    next.head = { type: 'branch', name: cleanNew };
  }

  return {
    ok: true,
    state: next,
    command: `git branch -m ${oldName} ${cleanNew}`,
    label: `«${oldName}» → «${cleanNew}»`,
    description: `Ветка «${oldName}» переименована в «${cleanNew}». Все коммиты остались на месте.`,
    highlightCommitIds: [next.branches[cleanNew]],
  };
}

export function deleteBranch(state: RepoState, branchName: string): ActionResult {
  if (!state.branches[branchName]) {
    return fail(state, `git branch -D ${branchName}`, `Ветка «${branchName}» не найдена.`);
  }
  if (Object.keys(state.branches).length <= 1) {
    return fail(state, `git branch -D ${branchName}`, 'Нельзя удалить единственную ветку в репозитории.');
  }
  if (state.head.type === 'branch' && state.head.name === branchName) {
    return fail(
      state,
      `git branch -D ${branchName}`,
      `Сначала переключитесь на другую ветку, прежде чем удалять «${branchName}».`
    );
  }

  const next = cloneState(state);
  const oldTip = next.branches[branchName];
  delete next.branches[branchName];

  return {
    ok: true,
    state: next,
    command: `git branch -D ${branchName}`,
    label: `Удалена ветка «${branchName}»`,
    description: `Указатель «${branchName}» удалён. Коммит ${oldTip} останется в графе, если на него ссылается другая ветка.`,
  };
}

export function merge(
  state: RepoState,
  sourceRef: string,
  options?: { noFF?: boolean }
): ActionResult {
  const cleanSource = sourceRef.trim();
  const sourceId = resolveRef(state, cleanSource);
  if (!sourceId || !state.commits[sourceId]) {
    return fail(state, `git merge ${cleanSource}`, `Ветка или коммит «${cleanSource}» не найдены.`);
  }

  const targetId = getHeadCommitId(state);
  const targetLabel = getHeadLabel(state);

  if (sourceId === targetId || isAncestor(state, sourceId, targetId)) {
    return fail(
      state,
      `git merge ${cleanSource}`,
      `Все изменения из «${cleanSource}» уже находятся в «${targetLabel}» (Already up to date).`
    );
  }

  const next = cloneState(state);

  // Fast-forward merge if HEAD is ancestor of source
  if (!options?.noFF && isAncestor(next, targetId, sourceId)) {
    if (next.head.type === 'branch') {
      next.branches[next.head.name] = sourceId;
    } else {
      next.head = { type: 'detached', commitId: sourceId };
    }
    return {
      ok: true,
      state: next,
      command: `git merge ${cleanSource}`,
      label: `Fast-forward «${cleanSource}» → «${targetLabel}»`,
      description: `Быстрая перемотка: ветка «${targetLabel}» не имела новых коммитов, поэтому указатель просто передвинулся на ${sourceId}.`,
      highlightCommitIds: [sourceId],
    };
  }

  // Real 2-parent merge commit
  const mergeMsg = `Слияние ${cleanSource} в ${targetLabel}`;
  const id = uniqueHash(next, mergeMsg);
  const originBranch =
    next.head.type === 'branch' ? next.head.name : next.commits[targetId]?.branchOrigin ?? 'main';

  next.commits[id] = {
    id,
    message: mergeMsg,
    parentIds: [targetId, sourceId],
    branchOrigin: originBranch,
    seq: next.seqCounter++,
    kind: 'merge',
  };

  if (next.head.type === 'branch') {
    next.branches[next.head.name] = id;
  } else {
    next.head = { type: 'detached', commitId: id };
  }

  return {
    ok: true,
    state: next,
    command: `git merge ${options?.noFF ? '--no-ff ' : ''}${cleanSource}`,
    label: `Merge «${cleanSource}» → «${targetLabel}»`,
    description: `Создан merge-коммит ${id} с двумя родителями (${targetId} и ${sourceId}). Обе ветки теперь объединены.`,
    highlightCommitIds: [id],
  };
}

export function rebase(state: RepoState, ontoRef: string): ActionResult {
  const cleanOnto = ontoRef.trim();
  const ontoId = resolveRef(state, cleanOnto);
  if (!ontoId || !state.commits[ontoId]) {
    return fail(state, `git rebase ${cleanOnto}`, `Ветка или коммит «${cleanOnto}» не найдены.`);
  }

  const headId = getHeadCommitId(state);
  const headLabel = getHeadLabel(state);

  if (headId === ontoId || isAncestor(state, ontoId, headId)) {
    return fail(
      state,
      `git rebase ${cleanOnto}`,
      `Ветка «${headLabel}» уже включает все коммиты из «${cleanOnto}». Перебазирование не требуется.`
    );
  }

  const next = cloneState(state);

  // Fast-forward case for rebase
  if (isAncestor(next, headId, ontoId)) {
    if (next.head.type === 'branch') {
      next.branches[next.head.name] = ontoId;
    } else {
      next.head = { type: 'detached', commitId: ontoId };
    }
    return {
      ok: true,
      state: next,
      command: `git rebase ${cleanOnto}`,
      label: `Rebase «${headLabel}» на «${cleanOnto}»`,
      description: `История линейна: указатель «${headLabel}» просто сдвинулся на ${ontoId}.`,
      highlightCommitIds: [ontoId],
    };
  }

  const mergeBase = findMergeBase(next, headId, ontoId);
  if (!mergeBase) {
    return fail(state, `git rebase ${cleanOnto}`, 'Не найден общий предок для перебазирования.');
  }

  const commitsToCopy = getCommitsToReplay(next, mergeBase, headId);
  if (commitsToCopy.length === 0) {
    return fail(state, `git rebase ${cleanOnto}`, 'Нет новых коммитов для переноса.');
  }

  let currentParent = ontoId;
  const createdIds: string[] = [];
  const originBranch = next.head.type === 'branch' ? next.head.name : 'main';

  for (const orig of commitsToCopy) {
    // Skip merge commits in simple linear rebase replay
    const newId = uniqueHash(next, `rebase-${orig.id}-${orig.message}`);
    next.commits[newId] = {
      id: newId,
      message: orig.message,
      parentIds: [currentParent],
      branchOrigin: originBranch,
      seq: next.seqCounter++,
      kind: 'rebase',
      copiedFrom: orig.id,
    };
    currentParent = newId;
    createdIds.push(newId);
  }

  if (next.head.type === 'branch') {
    next.branches[next.head.name] = currentParent;
  } else {
    next.head = { type: 'detached', commitId: currentParent };
  }

  return {
    ok: true,
    state: next,
    command: `git rebase ${cleanOnto}`,
    label: `Rebase «${headLabel}» → «${cleanOnto}»`,
    description: `Скопировано коммитов: ${createdIds.length}. Они получили новые хеши и выстроились поверх «${cleanOnto}», а старые стали полупрозрачными.`,
    highlightCommitIds: createdIds,
  };
}

export function cherryPick(state: RepoState, sourceCommitRef: string): ActionResult {
  const srcId = resolveRef(state, sourceCommitRef);
  if (!srcId || !state.commits[srcId]) {
    return fail(state, `git cherry-pick ${sourceCommitRef}`, `Коммит «${sourceCommitRef}» не найден.`);
  }
  const headId = getHeadCommitId(state);
  if (srcId === headId) {
    return fail(state, `git cherry-pick ${srcId}`, 'Нельзя скопировать текущий коммит сам на себя.');
  }

  const next = cloneState(state);
  const src = next.commits[srcId];
  const newId = uniqueHash(next, `cp-${srcId}-${src.message}`);
  const originBranch =
    next.head.type === 'branch' ? next.head.name : next.commits[headId]?.branchOrigin ?? 'main';

  next.commits[newId] = {
    id: newId,
    message: src.message,
    parentIds: [headId],
    branchOrigin: originBranch,
    seq: next.seqCounter++,
    kind: 'cherry-pick',
    copiedFrom: srcId,
  };

  if (next.head.type === 'branch') {
    next.branches[next.head.name] = newId;
  } else {
    next.head = { type: 'detached', commitId: newId };
  }

  return {
    ok: true,
    state: next,
    command: `git cherry-pick ${srcId}`,
    label: `Cherry-pick ${srcId}`,
    description: `Коммит «${truncate(src.message, 28)}» скопирован на текущую ветку под новым хешем ${newId}.`,
    highlightCommitIds: [newId],
  };
}

export function revertCommit(state: RepoState, targetRef: string): ActionResult {
  const targetId = resolveRef(state, targetRef);
  if (!targetId || !state.commits[targetId]) {
    return fail(state, `git revert ${targetRef}`, `Коммит «${targetRef}» не найден.`);
  }
  const orig = state.commits[targetId];
  if (orig.parentIds.length === 0) {
    return fail(state, `git revert ${targetId}`, 'Нельзя отменить самый первый (корневой) коммит.');
  }
  const res = createCommit(state, `Отмена: ${truncate(orig.message, 26)}`, {
    kind: 'revert',
    copiedFrom: targetId,
  });
  return {
    ...res,
    command: `git revert ${targetId}`,
    label: `Revert ${targetId}`,
    description: `Создан новый коммит, отменяющий изменения из ${targetId}. История остаётся безопасной для команды.`,
  };
}

export function toggleTag(state: RepoState, tagName: string, targetCommitId: string): ActionResult {
  const cleanTag = sanitizeBranchName(tagName);
  if (!cleanTag) {
    return fail(state, `git tag ${tagName}`, 'Введите корректное имя тега.');
  }
  if (!state.commits[targetCommitId]) {
    return fail(state, `git tag ${cleanTag}`, 'Коммит не найден.');
  }

  const next = cloneState(state);
  if (next.tags[cleanTag] === targetCommitId) {
    delete next.tags[cleanTag];
    return {
      ok: true,
      state: next,
      command: `git tag -d ${cleanTag}`,
      label: `Удалён тег «${cleanTag}»`,
      description: `Метка «${cleanTag}» снята с коммита ${targetCommitId}.`,
      highlightCommitIds: [targetCommitId],
    };
  }

  next.tags[cleanTag] = targetCommitId;
  return {
    ok: true,
    state: next,
    command: `git tag ${cleanTag} ${targetCommitId}`,
    label: `Тег «${cleanTag}» → ${targetCommitId}`,
    description: `Установлена неизменяемая метка «${cleanTag}» на коммит ${targetCommitId}.`,
    highlightCommitIds: [targetCommitId],
  };
}

export function runCommand(state: RepoState, rawInput: string): ActionResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return fail(state, '', 'Введите команду, например: git commit -m "Фикс"');
  }
  const normalized = trimmed.replace(/^git\s+/i, '');
  const tokens = tokenize(normalized);
  const sub = tokens[0]?.toLowerCase();

  switch (sub) {
    case 'commit': {
      const mIdx = tokens.findIndex((t) => t === '-m' || t === '--message');
      const msg = mIdx >= 0 && tokens[mIdx + 1] ? tokens[mIdx + 1] : `Изменения #${state.seqCounter}`;
      return createCommit(state, msg);
    }
    case 'branch': {
      if (tokens[1] === '-f' && tokens[2] && tokens[3]) {
        const targetId = resolveRef(state, tokens[3]);
        if (!targetId) return fail(state, trimmed, `Не удалось найти «${tokens[3]}».`);
        return moveBranch(state, tokens[2], targetId);
      }
      if ((tokens[1] === '-d' || tokens[1] === '-D') && tokens[2]) {
        return deleteBranch(state, tokens[2]);
      }
      if ((tokens[1] === '-m' || tokens[1] === '-M') && tokens[2] && tokens[3]) {
        return renameBranch(state, tokens[2], tokens[3]);
      }
      if (tokens[1]) {
        return createBranch(state, tokens[1], tokens[2], false);
      }
      return fail(state, trimmed, 'Использование: git branch <имя> или git branch -D <имя>');
    }
    case 'checkout': {
      if ((tokens[1] === '-b' || tokens[1] === '-B') && tokens[2]) {
        return createBranch(state, tokens[2], tokens[3], true);
      }
      if (tokens[1]) {
        return checkout(state, tokens[1]);
      }
      return fail(state, trimmed, 'Использование: git checkout <ветка|хеш> или -b <новая>');
    }
    case 'switch': {
      if ((tokens[1] === '-c' || tokens[1] === '--create') && tokens[2]) {
        return createBranch(state, tokens[2], tokens[3], true);
      }
      if (tokens[1]) {
        return checkout(state, tokens[1]);
      }
      return fail(state, trimmed, 'Использование: git switch <ветка> или -c <новая>');
    }
    case 'merge': {
      const noFF = tokens.includes('--no-ff');
      const branchArg = tokens.slice(1).find((t) => !t.startsWith('-'));
      if (!branchArg) return fail(state, trimmed, 'Укажите ветку: git merge <ветка>');
      return merge(state, branchArg, { noFF });
    }
    case 'rebase': {
      const ontoArg = tokens.slice(1).find((t) => !t.startsWith('-'));
      if (!ontoArg) return fail(state, trimmed, 'Укажите ветку: git rebase <цель>');
      return rebase(state, ontoArg);
    }
    case 'cherry-pick': {
      const ref = tokens[1];
      if (!ref) return fail(state, trimmed, 'Укажите коммит: git cherry-pick <хеш>');
      return cherryPick(state, ref);
    }
    case 'revert': {
      const ref = tokens[1];
      if (!ref) return fail(state, trimmed, 'Укажите коммит: git revert <хеш>');
      return revertCommit(state, ref);
    }
    case 'reset': {
      const targetArg = tokens.slice(1).find((t) => !t.startsWith('-')) ?? 'HEAD~1';
      const targetId = resolveRef(state, targetArg);
      if (!targetId) return fail(state, trimmed, `Коммит «${targetArg}» не найден.`);
      if (state.head.type === 'branch') {
        return moveBranch(state, state.head.name, targetId);
      }
      return checkout(state, targetId);
    }
    case 'tag': {
      if (tokens[1] === '-d' && tokens[2]) {
        const cid = state.tags[tokens[2]];
        if (!cid) return fail(state, trimmed, `Тег «${tokens[2]}» не найден.`);
        return toggleTag(state, tokens[2], cid);
      }
      if (tokens[1]) {
        const cid = tokens[2] ? resolveRef(state, tokens[2]) : getHeadCommitId(state);
        if (!cid) return fail(state, trimmed, 'Целевой коммит не найден.');
        return toggleTag(state, tokens[1], cid);
      }
      return fail(state, trimmed, 'Использование: git tag <имя> [коммит]');
    }
    default:
      return fail(
        state,
        trimmed,
        'Поддерживаются: commit, branch, checkout, switch, merge, rebase, cherry-pick, revert, reset, tag.'
      );
  }
}

function uniqueHash(state: RepoState, salt: string): string {
  let attempt = 0;
  let id = generateHash(state.seqCounter, `${salt}-${attempt}`);
  while (state.commits[id]) {
    attempt++;
    id = generateHash(state.seqCounter, `${salt}-${attempt}`);
  }
  return id;
}

function fail(state: RepoState, command: string, error: string): ActionResult {
  return {
    ok: false,
    state,
    command,
    label: 'Действие не выполнено',
    description: error,
    error,
  };
}

export function sanitizeBranchName(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9а-яА-ЯёЁ/_.-]/g, '')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
}

function truncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen - 1).trimEnd() + '…';
}

function tokenize(str: string): string[] {
  const result: string[] = [];
  const regex = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(str)) !== null) {
    result.push(match[1] ?? match[2] ?? match[3]);
  }
  return result;
}
