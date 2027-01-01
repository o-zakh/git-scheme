import { CommitNode, RepoState, getBranchColor } from './types';

export interface LayoutNode {
  commit: CommitNode;
  x: number;
  y: number;
  lane: number;
  color: string;
  branches: string[];
  tags: string[];
  isHead: boolean;
  isReachable: boolean;
}

export interface LayoutEdge {
  id: string;
  from: LayoutNode;
  to: LayoutNode;
  isMergeParent: boolean;
  color: string;
  isReachable: boolean;
}

export interface GraphLayout {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  width: number;
  height: number;
  nodeMap: Record<string, LayoutNode>;
}

const COL_GAP = 148;
const ROW_GAP = 112;
const PAD_X = 100;
const PAD_Y = 96;

/**
 * Computes a clean left-to-right Git DAG layout where `main` anchors row 0 (center lane),
 * secondary branches fan symmetrically above and below, and merge edges curve smoothly.
 */
export function computeGraphLayout(
  state: RepoState,
  reachableIds: Set<string>,
  headCommitId: string
): GraphLayout {
  const allCommits = Object.values(state.commits);
  const allBranchNames = Object.keys(state.branches).sort();

  // Map commit -> branches / tags
  const branchesByCommit: Record<string, string[]> = {};
  for (const [bName, cid] of Object.entries(state.branches)) {
    if (!branchesByCommit[cid]) branchesByCommit[cid] = [];
    branchesByCommit[cid].push(bName);
  }
  for (const arr of Object.values(branchesByCommit)) {
    arr.sort((a, b) => (a === 'main' ? -1 : b === 'main' ? 1 : a.localeCompare(b)));
  }

  const tagsByCommit: Record<string, string[]> = {};
  for (const [tName, cid] of Object.entries(state.tags)) {
    if (!tagsByCommit[cid]) tagsByCommit[cid] = [];
    tagsByCommit[cid].push(tName);
  }

  // Compute topological depth (column X index) so every child is strictly to the right of all parents
  const depthMap: Record<string, number> = {};
  const sortedBySeq = [...allCommits].sort((a, b) => a.seq - b.seq);

  function computeDepth(id: string, visiting = new Set<string>()): number {
    if (depthMap[id] !== undefined) return depthMap[id];
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const c = state.commits[id];
    if (!c || c.parentIds.length === 0) {
      depthMap[id] = 0;
      return 0;
    }
    let maxParent = -1;
    for (const pid of c.parentIds) {
      if (state.commits[pid]) {
        maxParent = Math.max(maxParent, computeDepth(pid, visiting));
      }
    }
    depthMap[id] = maxParent + 1;
    return depthMap[id];
  }

  for (const c of sortedBySeq) {
    computeDepth(c.id);
  }

  // Assign deterministic lanes keyed by branchOrigin
  // main/master -> 0; others alternate +1, -1, +2, -2...
  const uniqueOrigins: string[] = [];
  for (const b of allBranchNames) {
    if (!uniqueOrigins.includes(b)) uniqueOrigins.push(b);
  }
  for (const c of sortedBySeq) {
    if (!uniqueOrigins.includes(c.branchOrigin)) {
      uniqueOrigins.push(c.branchOrigin);
    }
  }

  const originLane: Record<string, number> = {};
  const nonMainOrigins = uniqueOrigins.filter((o) => o !== 'main' && o !== 'master');
  if (uniqueOrigins.includes('main')) originLane['main'] = 0;
  if (uniqueOrigins.includes('master')) originLane['master'] = 0;

  // Alternate down (+1) then up (-1) so feature branches sit neatly below main, hotfix above
  nonMainOrigins.sort((a, b) => {
    const aHot = a.startsWith('hotfix') || a.startsWith('bugfix') || a.startsWith('fix');
    const bHot = b.startsWith('hotfix') || b.startsWith('bugfix') || b.startsWith('fix');
    if (aHot !== bHot) return aHot ? -1 : 1;
    return a.localeCompare(b);
  });

  let nextDown = 1;
  let nextUp = -1;
  for (const o of nonMainOrigins) {
    if (o.startsWith('hotfix') || o.startsWith('bugfix') || o.startsWith('fix')) {
      originLane[o] = nextUp--;
    } else if (nextDown <= Math.abs(nextUp)) {
      originLane[o] = nextDown++;
    } else {
      originLane[o] = nextUp--;
    }
  }

  // Resolve lane collisions at the exact same column (depth)
  const occupied = new Set<string>();
  const commitLane: Record<string, number> = {};

  for (const c of sortedBySeq) {
    const col = depthMap[c.id] ?? 0;
    let preferred = originLane[c.branchOrigin] ?? 0;

    // Keep merge commits on the lane of their first parent when available
    if (c.kind === 'merge' && c.parentIds[0] && commitLane[c.parentIds[0]] !== undefined) {
      preferred = commitLane[c.parentIds[0]];
    }

    let lane = preferred;
    if (occupied.has(`${col}:${lane}`)) {
      let step = 1;
      while (true) {
        if (!occupied.has(`${col}:${preferred + step}`)) {
          lane = preferred + step;
          break;
        }
        if (!occupied.has(`${col}:${preferred - step}`)) {
          lane = preferred - step;
          break;
        }
        step++;
      }
    }
    commitLane[c.id] = lane;
    occupied.add(`${col}:${lane}`);
  }

  // Normalize vertical lanes to start at 0 with extra top headroom for branch labels
  const lanes = Object.values(commitLane);
  const minLane = lanes.length > 0 ? Math.min(...lanes) : 0;
  const maxLane = lanes.length > 0 ? Math.max(...lanes) : 0;
  const maxDepth = Math.max(0, ...Object.values(depthMap));

  const nodeMap: Record<string, LayoutNode> = {};
  const nodes: LayoutNode[] = [];

  for (const c of sortedBySeq) {
    const col = depthMap[c.id] ?? 0;
    const lane = commitLane[c.id] ?? 0;
    const normalizedRow = lane - minLane;

    const x = PAD_X + col * COL_GAP;
    const y = PAD_Y + normalizedRow * ROW_GAP + 36; // extra space above top row for branch badges
    const color = getBranchColor(c.branchOrigin, uniqueOrigins);

    const layoutNode: LayoutNode = {
      commit: c,
      x,
      y,
      lane,
      color,
      branches: branchesByCommit[c.id] ?? [],
      tags: tagsByCommit[c.id] ?? [],
      isHead: c.id === headCommitId,
      isReachable: reachableIds.has(c.id),
    };
    nodeMap[c.id] = layoutNode;
    nodes.push(layoutNode);
  }

  const edges: LayoutEdge[] = [];
  for (const node of nodes) {
    node.commit.parentIds.forEach((pid, idx) => {
      const parent = nodeMap[pid];
      if (!parent) return;
      const isMergeParent = idx > 0;
      edges.push({
        id: `${pid}->${node.commit.id}`,
        from: parent,
        to: node,
        isMergeParent,
        color: isMergeParent ? parent.color : node.color,
        isReachable: node.isReachable && parent.isReachable,
      });
    });
  }

  const width = Math.max(760, PAD_X * 2 + maxDepth * COL_GAP + 120);
  const height = Math.max(420, PAD_Y * 2 + (maxLane - minLane) * ROW_GAP + 110);

  return { nodes, edges, width, height, nodeMap };
}
