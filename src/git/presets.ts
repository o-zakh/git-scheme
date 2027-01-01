import { generateHash } from './engine';
import { PresetScenario, RepoState } from './types';

function makeSeed(seq: number, message: string, parentIds: string[], branchOrigin: string) {
  const id = generateHash(seq, message);
  return { id, node: { id, message, parentIds, branchOrigin, seq, kind: 'normal' as const } };
}

export function buildCleanStart(): RepoState {
  const c1 = makeSeed(1, 'Начальный коммит', [], 'main');
  return {
    commits: { [c1.id]: c1.node },
    branches: { main: c1.id },
    tags: { 'v0.1': c1.id },
    head: { type: 'branch', name: 'main' },
    seqCounter: 2,
  };
}

export function buildBasicFlow(): RepoState {
  const c1 = makeSeed(1, 'Инициализация проекта', [], 'main');
  const c2 = makeSeed(2, 'Базовая вёрстка', [c1.id], 'main');
  const c3 = makeSeed(3, 'Форма входа', [c2.id], 'feature');
  const c4 = makeSeed(4, 'Валидация полей', [c3.id], 'feature');
  const c5 = makeSeed(5, 'Обновлён README', [c2.id], 'main');

  return {
    commits: {
      [c1.id]: c1.node,
      [c2.id]: c2.node,
      [c3.id]: c3.node,
      [c4.id]: c4.node,
      [c5.id]: c5.node,
    },
    branches: {
      main: c5.id,
      feature: c4.id,
    },
    tags: { 'v1.0': c2.id },
    head: { type: 'branch', name: 'main' },
    seqCounter: 6,
  };
}

export function buildDivergedRebase(): RepoState {
  const c1 = makeSeed(1, 'Каркас API', [], 'main');
  const c2 = makeSeed(2, 'Модель данных', [c1.id], 'main');
  const c3 = makeSeed(3, 'Поиск по тегам', [c2.id], 'main');
  const c4 = makeSeed(4, 'Тёмная тема', [c2.id], 'feature');
  const c5 = makeSeed(5, 'Контраст кнопок', [c4.id], 'feature');
  const c6 = makeSeed(6, 'Иконки меню', [c5.id], 'feature');

  return {
    commits: {
      [c1.id]: c1.node,
      [c2.id]: c2.node,
      [c3.id]: c3.node,
      [c4.id]: c4.node,
      [c5.id]: c5.node,
      [c6.id]: c6.node,
    },
    branches: {
      main: c3.id,
      feature: c6.id,
    },
    tags: {},
    head: { type: 'branch', name: 'feature' },
    seqCounter: 7,
  };
}

export function buildHotfixScenario(): RepoState {
  const c1 = makeSeed(1, 'Старт сервиса', [], 'main');
  const c2 = makeSeed(2, 'Страница оплаты', [c1.id], 'main');
  const c3 = makeSeed(3, 'Релиз 1.0', [c2.id], 'main');
  const c4 = makeSeed(4, 'Новый профиль', [c3.id], 'feature');
  const c5 = makeSeed(5, 'Загрузка аватара', [c4.id], 'feature');
  const c6 = makeSeed(6, 'Фикс расчёта налога', [c3.id], 'hotfix');
  const c7 = makeSeed(7, 'Тест на сумму 0', [c6.id], 'hotfix');

  return {
    commits: {
      [c1.id]: c1.node,
      [c2.id]: c2.node,
      [c3.id]: c3.node,
      [c4.id]: c4.node,
      [c5.id]: c5.node,
      [c6.id]: c6.node,
      [c7.id]: c7.node,
    },
    branches: {
      main: c3.id,
      feature: c5.id,
      hotfix: c7.id,
    },
    tags: { 'v1.0': c3.id },
    head: { type: 'branch', name: 'main' },
    seqCounter: 8,
  };
}

export const PRESET_SCENARIOS: PresetScenario[] = [
  {
    id: 'basic',
    name: 'Базовый поток',
    summary: 'main и feature разошлись — удобно пробовать слияние и перенос веток.',
    build: buildBasicFlow,
  },
  {
    id: 'hotfix',
    name: 'Срочный фикс',
    summary: 'Три ветки: main, feature и hotfix для практики cherry-pick и merge.',
    build: buildHotfixScenario,
  },
  {
    id: 'rebase',
    name: 'Для rebase',
    summary: 'Активная ветка feature отстала от main — попробуйте перебазировать её.',
    build: buildDivergedRebase,
  },
  {
    id: 'clean',
    name: 'Чистый старт',
    summary: 'Всего один коммит и ветка main — постройте свой граф с нуля.',
    build: buildCleanStart,
  },
];
