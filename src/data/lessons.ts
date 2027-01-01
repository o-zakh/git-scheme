import { generateHash, getHeadCommitId, isAncestor } from '../git/engine';
import { LessonDefinition, RepoState } from '../git/types';

function seed(seq: number, message: string, parentIds: string[], branchOrigin = 'main') {
  const id = generateHash(seq, `lesson-${message}`);
  return { id, node: { id, message, parentIds, branchOrigin, seq, kind: 'normal' as const } };
}

function oneCommit(): RepoState {
  const c1 = seed(1, 'Первый снимок', [], 'main');
  return {
    commits: { [c1.id]: c1.node },
    branches: { main: c1.id },
    tags: {},
    head: { type: 'branch', name: 'main' },
    seqCounter: 2,
  };
}

function twoCommitsMain(): RepoState {
  const c1 = seed(1, 'Старт проекта', [], 'main');
  const c2 = seed(2, 'Базовый макет', [c1.id], 'main');
  return {
    commits: { [c1.id]: c1.node, [c2.id]: c2.node },
    branches: { main: c2.id },
    tags: {},
    head: { type: 'branch', name: 'main' },
    seqCounter: 3,
  };
}

function fastForwardReady(): RepoState {
  const c1 = seed(1, 'Старт проекта', [], 'main');
  const c2 = seed(2, 'Шапка сайта', [c1.id], 'main');
  const c3 = seed(3, 'Форма поиска', [c2.id], 'feature');
  const c4 = seed(4, 'Подсветка совпадений', [c3.id], 'feature');
  return {
    commits: {
      [c1.id]: c1.node,
      [c2.id]: c2.node,
      [c3.id]: c3.node,
      [c4.id]: c4.node,
    },
    branches: { main: c2.id, feature: c4.id },
    tags: {},
    head: { type: 'branch', name: 'main' },
    seqCounter: 5,
  };
}

function divergedMergeReady(): RepoState {
  const c1 = seed(1, 'Основа приложения', [], 'main');
  const c2 = seed(2, 'Карточка товара', [c1.id], 'main');
  const c3 = seed(3, 'Обновлён футер', [c2.id], 'main');
  const c4 = seed(4, 'Корзина покупок', [c2.id], 'feature');
  const c5 = seed(5, 'Счётчик товаров', [c4.id], 'feature');
  return {
    commits: {
      [c1.id]: c1.node,
      [c2.id]: c2.node,
      [c3.id]: c3.node,
      [c4.id]: c4.node,
      [c5.id]: c5.node,
    },
    branches: { main: c3.id, feature: c5.id },
    tags: {},
    head: { type: 'branch', name: 'main' },
    seqCounter: 6,
  };
}

function rebaseReady(): RepoState {
  const c1 = seed(1, 'Каркас сервиса', [], 'main');
  const c2 = seed(2, 'Авторизация', [c1.id], 'main');
  const c3 = seed(3, 'Новая таблица', [c2.id], 'main');
  const c4 = seed(4, 'Фильтр дат', [c2.id], 'feature');
  const c5 = seed(5, 'Экспорт отчёта', [c4.id], 'feature');
  return {
    commits: {
      [c1.id]: c1.node,
      [c2.id]: c2.node,
      [c3.id]: c3.node,
      [c4.id]: c4.node,
      [c5.id]: c5.node,
    },
    branches: { main: c3.id, feature: c5.id },
    tags: {},
    head: { type: 'branch', name: 'feature' },
    seqCounter: 6,
  };
}

function cherryPickReady(): RepoState {
  const c1 = seed(1, 'Релиз сайта', [], 'main');
  const c2 = seed(2, 'Новый баннер', [c1.id], 'main');
  const c3 = seed(3, 'Эксперимент А', [c1.id], 'bugfix');
  const c4 = seed(4, 'Фикс кнопки оплаты', [c3.id], 'bugfix');
  return {
    commits: {
      [c1.id]: c1.node,
      [c2.id]: c2.node,
      [c3.id]: c3.node,
      [c4.id]: c4.node,
    },
    branches: { main: c2.id, bugfix: c4.id },
    tags: {},
    head: { type: 'branch', name: 'main' },
    seqCounter: 5,
  };
}

export const TUTORIAL_LESSONS: LessonDefinition[] = [
  {
    id: 'lesson-1-commits',
    number: '01',
    title: 'Первый коммит',
    summary: 'Коммит — это снимок проекта в определённый момент времени. Ветка main всегда указывает на последний коммит.',
    steps: [
      'Создайте 2 новых коммита в ветке main.',
      'Обратите внимание, как указатель main и метка HEAD сдвигаются вправо вместе с каждым коммитом.',
    ],
    tip: 'Нажмите кнопку «Новый коммит» на панели справа или введите команду внизу.',
    commandHint: 'git commit -m "Добавлена навигация"',
    initialState: oneCommit,
    evaluate: (state) => {
      const total = Object.keys(state.commits).length;
      return [
        { id: 'c1', text: 'Создан хотя бы 1 новый коммит', done: total >= 2 },
        { id: 'c2', text: 'Всего в графе не менее 3 коммитов', done: total >= 3 },
      ];
    },
  },
  {
    id: 'lesson-2-branches',
    number: '02',
    title: 'Создание ветки',
    summary: 'Ветка — это лёгкий ярлык-указатель на коммит. В ней можно безопасно пробовать новые идеи, не ломая main.',
    steps: [
      'Создайте новую ветку с любым именем (например, feature).',
      'Переключитесь на неё и сделайте 1 коммит.',
    ],
    tip: 'Создать ветку можно кнопкой «Новая ветка». По умолчанию HEAD переключится на неё автоматически.',
    commandHint: 'git checkout -b feature',
    initialState: twoCommitsMain,
    evaluate: (state) => {
      const branches = Object.keys(state.branches);
      const hasSecondBranch = branches.length >= 2;
      const onNewBranch = state.head.type === 'branch' && state.head.name !== 'main';
      const newBranchAhead =
        Object.entries(state.branches).some(
          ([name, tip]) => name !== 'main' && tip !== state.branches['main']
        );
      return [
        { id: 'b1', text: 'Создана вторая ветка', done: hasSecondBranch },
        { id: 'b2', text: 'HEAD находится на новой ветке', done: onNewBranch },
        { id: 'b3', text: 'Сделан коммит в новой ветке', done: newBranchAhead },
      ];
    },
  },
  {
    id: 'lesson-3-fast-forward',
    number: '03',
    title: 'Быстрое слияние',
    summary: 'Когда main не менялась, пока вы работали в feature, Git просто передвигает указатель main вперёд (Fast-Forward).',
    steps: [
      'Вы сейчас на ветке main. Ветка feature впереди на 2 коммита.',
      'Слейте feature в main, чтобы увидеть быструю перемотку.',
    ],
    tip: 'Можно нажать «Слить» в панели справа либо перетащить ярлык feature прямо на ярлык main.',
    commandHint: 'git merge feature',
    initialState: fastForwardReady,
    evaluate: (state) => {
      const mainTip = state.branches['main'];
      const featTip = state.branches['feature'];
      const merged = Boolean(mainTip && featTip && isAncestor(state, featTip, mainTip));
      return [
        { id: 'ff1', text: 'Ветка feature влита в main', done: merged },
      ];
    },
  },
  {
    id: 'lesson-4-merge-commit',
    number: '04',
    title: 'Слияние двух историй',
    summary: 'Если обе ветки ушли вперёд независимо, Git создаёт особый merge-коммит с двумя родителями, соединяя линии.',
    steps: [
      'Оставайтесь на main и выполните слияние ветки feature.',
      'Посмотрите на новый ромбовидный маркер коммита с двумя входящими линиями.',
    ],
    tip: 'Перетащите ярлык feature на ярлык main или выберите «feature» в блоке «Слияние (Merge)».',
    commandHint: 'git merge feature',
    initialState: divergedMergeReady,
    evaluate: (state) => {
      const mainTip = state.branches['main'];
      const featTip = state.branches['feature'];
      const merged = Boolean(mainTip && featTip && isAncestor(state, featTip, mainTip));
      const hasMergeCommit = Object.values(state.commits).some((c) => c.parentIds.length >= 2);
      return [
        { id: 'm1', text: 'Выполнен merge-коммит с двумя родителями', done: hasMergeCommit },
        { id: 'm2', text: 'main содержит все коммиты из feature', done: merged },
      ];
    },
  },
  {
    id: 'lesson-5-drag-undo',
    number: '05',
    title: 'Перенос ветки и Отмена',
    summary: 'Главный секрет Git: ветка — это просто передвижная метка. Если вы ошиблись с переносом, историю легко вернуть.',
    steps: [
      'Захватите ярлык main мышкой и перетащите его на один из прошлых коммитов.',
      'Увидите, как «оставшиеся» коммиты станут полупрозрачными — они не исчезли сразу.',
      'Нажмите кнопку «Отменить» (или Ctrl+Z), чтобы вернуть ветку обратно.',
    ],
    tip: 'Перетаскивайте именно цветной флажок с названием ветки над кружком коммита.',
    commandHint: 'git reset --hard HEAD~1',
    initialState: divergedMergeReady,
    evaluate: (state, history, undoCount) => {
      const movedBack = history.some((h) => h.command.includes('reset --hard') || h.command.includes('branch -f'));
      return [
        { id: 'd1', text: 'Ветка перенесена на другой коммит', done: movedBack },
        { id: 'd2', text: 'Выполнена отмена действия (Undo)', done: undoCount >= 1 },
      ];
    },
  },
  {
    id: 'lesson-6-rebase',
    number: '06',
    title: 'Чистая история (Rebase)',
    summary: 'Rebase переносит ваши коммиты из feature поверх свежего main, делая граф прямым и удобным для чтения.',
    steps: [
      'Вы находитесь в ветке feature, которая отстала от main.',
      'Перебазируйте feature на main и сравните результат со слиянием.',
    ],
    tip: 'Нажмите «Перебазировать на main» справа. Старые копии коммитов останутся полупрозрачными для наглядности.',
    commandHint: 'git rebase main',
    initialState: rebaseReady,
    evaluate: (state) => {
      const mainTip = state.branches['main'];
      const featTip = state.branches['feature'];
      const rebased = Boolean(
        mainTip &&
          featTip &&
          isAncestor(state, mainTip, featTip) &&
          state.commits[featTip]?.kind === 'rebase'
      );
      return [
        { id: 'r1', text: 'Ветка feature перебазирована поверх main', done: rebased },
      ];
    },
  },
  {
    id: 'lesson-7-cherry-pick',
    number: '07',
    title: 'Точечный Cherry-pick',
    summary: 'Иногда из чужой ветки нужен всего один важный фикс, а не вся ветка целиком. Для этого есть cherry-pick.',
    steps: [
      'Найдите коммит «Фикс кнопки оплаты» в ветке bugfix.',
      'Кликните по нему и нажмите «Cherry-pick» (или перетащите этот коммит на текущий коммит main).',
    ],
    tip: 'После копирования на main появится новый коммит с таким же названием, но новым хешем.',
    commandHint: 'git cherry-pick <хеш>',
    initialState: cherryPickReady,
    evaluate: (state) => {
      const headId = getHeadCommitId(state);
      const hasCherryPick = Object.values(state.commits).some(
        (c) => c.kind === 'cherry-pick' && isAncestor(state, c.id, headId)
      );
      return [
        { id: 'cp1', text: 'Один коммит точечно скопирован в main', done: hasCherryPick },
      ];
    },
  },
];
