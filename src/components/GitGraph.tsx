import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  GitMerge,
  GripVertical,
  MoveRight,
  RefreshCw,
  Tag,
} from 'lucide-react';
import { GraphLayout, LayoutNode } from '../git/layout';
import { RepoState, getBranchColor } from '../git/types';

export interface DropActionMenu {
  x: number;
  y: number;
  kind: 'branch-on-branch' | 'commit-on-commit';
  sourceLabel: string;
  targetLabel: string;
  sourceCommitId: string;
  targetCommitId: string;
  sourceBranch?: string;
  targetBranch?: string;
}

interface GitGraphProps {
  repo: RepoState;
  layout: GraphLayout;
  selectedCommitId: string | null;
  highlightIds: string[];
  zoom: number;
  onZoomChange: (zoom: number) => void;
  pan: { x: number; y: number };
  onPanChange: (pan: { x: number; y: number }) => void;
  onSelectCommit: (commitId: string | null) => void;
  onCheckoutCommit: (commitId: string) => void;
  onCheckoutBranch: (branchName: string) => void;
  onMoveBranch: (branchName: string, targetCommitId: string) => void;
  onMerge: (sourceRef: string, targetBranch?: string) => void;
  onRebase: (ontoRef: string, sourceBranch?: string) => void;
  onCherryPick: (commitId: string) => void;
  onResetCurrentTo: (commitId: string) => void;
}

type DragState =
  | {
      mode: 'pan';
      startClientX: number;
      startClientY: number;
      origPanX: number;
      origPanY: number;
      moved: boolean;
    }
  | {
      mode: 'branch';
      branchName: string;
      sourceCommitId: string;
      color: string;
      startClientX: number;
      startClientY: number;
      cursorSvgX: number;
      cursorSvgY: number;
      moved: boolean;
    }
  | {
      mode: 'commit';
      commitId: string;
      label: string;
      color: string;
      startClientX: number;
      startClientY: number;
      cursorSvgX: number;
      cursorSvgY: number;
      moved: boolean;
    };

const NODE_RADIUS = 22;

export const GitGraph: React.FC<GitGraphProps> = ({
  repo,
  layout,
  selectedCommitId,
  highlightIds,
  zoom,
  onZoomChange,
  pan,
  onPanChange,
  onSelectCommit,
  onCheckoutCommit,
  onCheckoutBranch,
  onMoveBranch,
  onMerge,
  onRebase,
  onCherryPick,
  onResetCurrentTo,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [hoverCommitId, setHoverCommitId] = useState<string | null>(null);
  const [hoverBranchName, setHoverBranchName] = useState<string | null>(null);
  const [dropMenu, setDropMenu] = useState<DropActionMenu | null>(null);

  const allBranches = useMemo(() => Object.keys(repo.branches).sort(), [repo.branches]);

  // Close popover on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDropMenu(null);
        setDrag(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const clientToSvg = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const findNearestCommit = (svgX: number, svgY: number, excludeId?: string): LayoutNode | null => {
    let best: LayoutNode | null = null;
    let bestDist = 48; // generous hit target for friendly DnD
    for (const n of layout.nodes) {
      if (excludeId && n.commit.id === excludeId) continue;
      const dist = Math.hypot(n.x - svgX, n.y - svgY);
      if (dist < bestDist) {
        bestDist = dist;
        best = n;
      }
    }
    return best;
  };

  const handleBackgroundPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-interactive="true"]')) return;
    setDropMenu(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({
      mode: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
      moved: false,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    const moved = drag.moved || Math.hypot(dx, dy) > 5;

    if (drag.mode === 'pan') {
      onPanChange({ x: drag.origPanX + dx, y: drag.origPanY + dy });
      if (!drag.moved && moved) {
        setDrag({ ...drag, moved: true });
      }
      return;
    }

    const svgPt = clientToSvg(e.clientX, e.clientY);
    setDrag({ ...drag, cursorSvgX: svgPt.x, cursorSvgY: svgPt.y, moved });

    if (moved) {
      // Check if cursor is directly over a branch badge element
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const branchEl = el?.closest('[data-branch-drop]') as HTMLElement | null;
      if (branchEl) {
        const bName = branchEl.getAttribute('data-branch-drop');
        if (bName && (drag.mode !== 'branch' || bName !== drag.branchName)) {
          setHoverBranchName(bName);
          setHoverCommitId(null);
          return;
        }
      }
      setHoverBranchName(null);
      const nearest = findNearestCommit(
        svgPt.x,
        svgPt.y,
        drag.mode === 'commit' ? drag.commitId : drag.sourceCommitId
      );
      setHoverCommitId(nearest?.commit.id ?? null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const rect = containerRef.current?.getBoundingClientRect();

    if (drag.mode === 'pan') {
      if (!drag.moved) {
        onSelectCommit(null);
      }
    } else if (drag.mode === 'branch') {
      if (!drag.moved) {
        // Simple click on branch pill -> checkout
        onCheckoutBranch(drag.branchName);
      } else if (hoverBranchName && hoverBranchName !== drag.branchName && rect) {
        // Dropped branch onto another branch -> show contextual Merge/Rebase/Move popover!
        setDropMenu({
          x: Math.min(Math.max(e.clientX - rect.left, 140), rect.width - 170),
          y: Math.min(Math.max(e.clientY - rect.top, 80), rect.height - 200),
          kind: 'branch-on-branch',
          sourceLabel: drag.branchName,
          targetLabel: hoverBranchName,
          sourceCommitId: drag.sourceCommitId,
          targetCommitId: repo.branches[hoverBranchName],
          sourceBranch: drag.branchName,
          targetBranch: hoverBranchName,
        });
      } else if (hoverCommitId && hoverCommitId !== drag.sourceCommitId) {
        // Dropped branch onto a commit -> move pointer immediately!
        onMoveBranch(drag.branchName, hoverCommitId);
      }
    } else if (drag.mode === 'commit') {
      if (!drag.moved) {
        onSelectCommit(drag.commitId);
      } else if (hoverCommitId && hoverCommitId !== drag.commitId && rect) {
        setDropMenu({
          x: Math.min(Math.max(e.clientX - rect.left, 140), rect.width - 170),
          y: Math.min(Math.max(e.clientY - rect.top, 80), rect.height - 220),
          kind: 'commit-on-commit',
          sourceLabel: drag.label,
          targetLabel: hoverCommitId,
          sourceCommitId: drag.commitId,
          targetCommitId: hoverCommitId,
        });
      }
    }

    setDrag(null);
    setHoverCommitId(null);
    setHoverBranchName(null);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 0.92 : 1.08;
    const nextZoom = Math.min(1.85, Math.max(0.55, zoom * factor));
    const rect = containerRef.current?.getBoundingClientRect();
    if (rect) {
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const newPanX = mx - ((mx - pan.x) / zoom) * nextZoom;
      const newPanY = my - ((my - pan.y) / zoom) * nextZoom;
      onPanChange({ x: newPanX, y: newPanY });
    }
    onZoomChange(nextZoom);
  };

  // Helper to compute smooth cubic Bezier curve between parent and child
  const buildEdgePath = (x1: number, y1: number, x2: number, y2: number) => {
    const dx = Math.abs(x2 - x1);
    const cpOffset = Math.max(48, Math.min(84, dx * 0.52));
    return `M ${x1} ${y1} C ${x1 + cpOffset} ${y1}, ${x2 - cpOffset} ${y2}, ${x2} ${y2}`;
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={handleBackgroundPointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      className={`relative w-full h-full overflow-hidden select-none dot-grid-light ${
        drag?.mode === 'pan' ? 'cursor-grabbing' : drag ? 'cursor-grabbing' : 'cursor-grab'
      }`}
    >
      {/* Transformed SVG & Branch Overlay Layer */}
      <div
        className="absolute top-0 left-0 origin-top-left will-change-transform"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          width: layout.width,
          height: layout.height,
        }}
      >
        <svg
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="overflow-visible pointer-events-none"
        >
          <defs>
            <marker
              id="arrow-active"
              viewBox="0 0 8 8"
              refX="6"
              refY="4"
              markerWidth="5"
              markerHeight="5"
              orient="auto"
            >
              <path d="M 1 1 L 7 4 L 1 7 z" fill="currentColor" />
            </marker>
          </defs>

          {/* Commit-to-commit edges */}
          {layout.edges.map((edge) => {
            const d = buildEdgePath(edge.from.x, edge.from.y, edge.to.x, edge.to.y);
            return (
              <g key={edge.id}>
                <path
                  d={d}
                  fill="none"
                  stroke={edge.color}
                  strokeWidth={edge.isMergeParent ? 2.5 : 3}
                  strokeLinecap="round"
                  strokeDasharray={
                    !edge.isReachable ? '5 6' : edge.isMergeParent ? '6 4' : undefined
                  }
                  opacity={!edge.isReachable ? 0.35 : edge.isMergeParent ? 0.78 : 0.92}
                  style={{ transition: 'd 220ms ease, opacity 180ms ease' }}
                />
              </g>
            );
          })}

          {/* Live dashed drag line */}
          {drag && (drag.mode === 'branch' || drag.mode === 'commit') && drag.moved && (
            (() => {
              const srcNode =
                drag.mode === 'branch'
                  ? layout.nodeMap[drag.sourceCommitId]
                  : layout.nodeMap[drag.commitId];
              if (!srcNode) return null;
              const targetNode = hoverCommitId ? layout.nodeMap[hoverCommitId] : null;
              const tx = targetNode ? targetNode.x : drag.cursorSvgX;
              const ty = targetNode ? targetNode.y : drag.cursorSvgY;
              return (
                <path
                  d={buildEdgePath(srcNode.x, srcNode.y, tx, ty)}
                  fill="none"
                  stroke={drag.color}
                  strokeWidth={2.5}
                  strokeDasharray="6 5"
                  opacity={0.85}
                />
              );
            })()
          )}

          {/* Commit circle nodes */}
          {layout.nodes.map((node) => {
            const isSelected = selectedCommitId === node.commit.id;
            const isHighlighted = highlightIds.includes(node.commit.id);
            const isDropTarget = hoverCommitId === node.commit.id && drag?.moved;
            const isMerge = node.commit.kind === 'merge' || node.commit.parentIds.length >= 2;
            const isCopied = node.commit.kind === 'rebase' || node.commit.kind === 'cherry-pick';
            const isRevert = node.commit.kind === 'revert';

            return (
              <g
                key={node.commit.id}
                transform={`translate(${node.x}, ${node.y})`}
                className="commit-node-enter"
                style={{
                  opacity: node.isReachable ? 1 : 0.42,
                  transition: 'opacity 180ms ease',
                }}
              >
                {/* Drop target dashed halo */}
                {isDropTarget && drag && drag.mode !== 'pan' && (
                  <circle
                    r={NODE_RADIUS + 12}
                    fill={drag.color}
                    fillOpacity={0.12}
                    stroke={drag.color}
                    strokeWidth={2}
                    strokeDasharray="5 4"
                  />
                )}

                {/* Highlight halo for newly created commit */}
                {isHighlighted && !isDropTarget && (
                  <circle
                    r={NODE_RADIUS + 8}
                    fill={node.color}
                    fillOpacity={0.15}
                  />
                )}

                {/* Selection / HEAD ring */}
                {(isSelected || node.isHead) && (
                  <circle
                    r={NODE_RADIUS + 5.5}
                    fill="none"
                    stroke={isSelected ? '#141923' : node.color}
                    strokeWidth={isSelected ? 2 : 1.75}
                    strokeOpacity={isSelected ? 0.85 : 0.55}
                    strokeDasharray={node.isHead && repo.head.type === 'detached' ? '4 3' : undefined}
                    className={isSelected ? 'dark:stroke-slate-100' : undefined}
                  />
                )}

                {/* Main node body */}
                <circle
                  r={NODE_RADIUS}
                  fill="white"
                  stroke={node.color}
                  strokeWidth={isMerge ? 3.5 : 3}
                  strokeDasharray={!node.isReachable ? '4 3' : undefined}
                  className="dark:fill-[#161B22]"
                />

                {/* Distinct inner geometric signifier for accessibility */}
                {isMerge ? (
                  <polygon
                    points="0,-9 9,0 0,9 -9,0"
                    fill={node.color}
                    fillOpacity={0.22}
                    stroke={node.color}
                    strokeWidth={1.75}
                  />
                ) : isCopied ? (
                  <circle
                    r={8}
                    fill={node.color}
                    fillOpacity={0.18}
                    stroke={node.color}
                    strokeWidth={1.6}
                    strokeDasharray="3 2"
                  />
                ) : isRevert ? (
                  <path
                    d="M -6 -6 L 6 6 M 6 -6 L -6 6"
                    stroke={node.color}
                    strokeWidth={2.2}
                    strokeLinecap="round"
                  />
                ) : (
                  <circle
                    r={node.isHead ? 7 : 5.5}
                    fill={node.color}
                  />
                )}
              </g>
            );
          })}
        </svg>

        {/* Interactive HTML Hit Targets & Labels positioned identically over SVG nodes */}
        {layout.nodes.map((node) => {
          const isSelected = selectedCommitId === node.commit.id;
          const isDetachedHead = node.isHead && repo.head.type === 'detached';

          return (
            <React.Fragment key={`overlay-${node.commit.id}`}>
              {/* Stacked draggable Branch badges ABOVE node */}
              {(node.branches.length > 0 || isDetachedHead) && (
                <div
                  className="absolute flex flex-col items-center gap-1"
                  style={{
                    left: node.x,
                    top: node.y - NODE_RADIUS - 12,
                    transform: 'translate(-50%, -100%)',
                  }}
                >
                  {isDetachedHead && (
                    <div
                      data-interactive="true"
                      className="flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-amber-500 text-white shadow-sm whitespace-nowrap"
                    >
                      <span>HEAD</span>
                    </div>
                  )}

                  {node.branches.map((branchName) => {
                    const bColor = getBranchColor(branchName, allBranches);
                    const isActiveBranch =
                      repo.head.type === 'branch' && repo.head.name === branchName;
                    const isBranchHoveredAsTarget = hoverBranchName === branchName && drag?.moved;
                    const isBeingDragged = drag?.mode === 'branch' && drag.branchName === branchName && drag.moved;

                    return (
                      <button
                        key={branchName}
                        type="button"
                        data-interactive="true"
                        data-branch-drop={branchName}
                        title="Клик — переключиться. Перетащите на коммит, чтобы сдвинуть ветку, или на другую ветку для merge/rebase."
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if (e.button !== 0) return;
                          const svgPt = clientToSvg(e.clientX, e.clientY);
                          containerRef.current?.setPointerCapture(e.pointerId);
                          setDropMenu(null);
                          setDrag({
                            mode: 'branch',
                            branchName,
                            sourceCommitId: node.commit.id,
                            color: bColor,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            cursorSvgX: svgPt.x,
                            cursorSvgY: svgPt.y,
                            moved: false,
                          });
                        }}
                        className={`group flex items-center gap-1 pl-1.5 pr-2 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap cursor-grab active:cursor-grabbing transition-transform duration-150 ${
                          isBeingDragged ? 'opacity-40 scale-95' : 'opacity-100'
                        } ${
                          isBranchHoveredAsTarget ? 'scale-110 ring-2 ring-offset-2 ring-blue-600' : ''
                        }`}
                        style={{
                          backgroundColor: isActiveBranch ? bColor : undefined,
                          borderColor: bColor,
                          color: isActiveBranch ? '#FFFFFF' : bColor,
                          borderWidth: 1.5,
                          borderStyle: 'solid',
                          boxShadow: isActiveBranch
                            ? '0 2px 6px rgba(15, 23, 42, 0.14)'
                            : '0 1px 2px rgba(15, 23, 42, 0.05)',
                        }}
                      >
                        <span
                          className={`${
                            isActiveBranch ? '' : 'bg-white dark:bg-[#161B22]'
                          } flex items-center gap-1 rounded-sm`}
                        >
                          <GripVertical className="w-3 h-3 opacity-65 shrink-0" />
                          {isActiveBranch && (
                            <span className="font-mono text-[10px] font-semibold opacity-90 pr-1 border-r border-white/30">
                              HEAD
                            </span>
                          )}
                          <span className="font-mono font-semibold">{branchName}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Clickable & Draggable Commit Circle Hitbox */}
              <button
                type="button"
                data-interactive="true"
                aria-label={`Коммит ${node.commit.id}: ${node.commit.message}`}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onCheckoutCommit(node.commit.id);
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  if (e.button !== 0) return;
                  const svgPt = clientToSvg(e.clientX, e.clientY);
                  containerRef.current?.setPointerCapture(e.pointerId);
                  setDropMenu(null);
                  setDrag({
                    mode: 'commit',
                    commitId: node.commit.id,
                    label: node.commit.id,
                    color: node.color,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    cursorSvgX: svgPt.x,
                    cursorSvgY: svgPt.y,
                    moved: false,
                  });
                }}
                className="absolute rounded-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600"
                style={{
                  left: node.x - NODE_RADIUS - 2,
                  top: node.y - NODE_RADIUS - 2,
                  width: (NODE_RADIUS + 2) * 2,
                  height: (NODE_RADIUS + 2) * 2,
                }}
              />

              {/* Hash + Commit message + Tags BELOW node */}
              <div
                className="absolute flex flex-col items-center text-center pointer-events-none"
                style={{
                  left: node.x,
                  top: node.y + NODE_RADIUS + 9,
                  transform: 'translateX(-50%)',
                  width: 132,
                  opacity: node.isReachable ? 1 : 0.45,
                }}
              >
                <span
                  className={`font-mono text-[11px] leading-tight tabular-nums ${
                    isSelected
                      ? 'text-blue-600 dark:text-blue-400 font-semibold'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {node.commit.id}
                </span>
                <span className="mt-0.5 text-[11px] leading-snug font-medium text-slate-700 dark:text-slate-300 line-clamp-2">
                  {node.commit.message}
                </span>
                {node.tags.length > 0 && (
                  <div className="mt-1 flex items-center gap-1 text-[10px] font-mono text-amber-700 dark:text-amber-400">
                    <Tag className="w-2.5 h-2.5 shrink-0" />
                    <span>{node.tags.join(', ')}</span>
                  </div>
                )}
              </div>
            </React.Fragment>
          );
        })}
      </div>

      {/* Drag Ghost Chip rendered in container coordinates (outside transformed layer) */}
      {drag && (drag.mode === 'branch' || drag.mode === 'commit') && drag.moved && (
        <div
          className="pointer-events-none absolute z-50 px-2.5 py-1 rounded-md text-xs font-mono font-semibold text-white shadow-lg flex items-center gap-1.5"
          style={{
            backgroundColor: drag.color,
            left: pan.x + drag.cursorSvgX * zoom + 14,
            top: pan.y + drag.cursorSvgY * zoom - 14,
          }}
        >
          <span>{drag.mode === 'branch' ? drag.branchName : drag.commitId}</span>
          {hoverBranchName && (
            <span className="font-sans font-normal opacity-90">
              → {hoverBranchName}
            </span>
          )}
          {hoverCommitId && (
            <span className="font-sans font-normal opacity-90">
              → {hoverCommitId}
            </span>
          )}
        </div>
      )}

      {/* Live drag instruction hint in bottom-left when dragging */}
      {drag && (drag.mode === 'branch' || drag.mode === 'commit') && drag.moved && (
        <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-lg bg-[#141923] dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium shadow-md whitespace-nowrap">
          {drag.mode === 'branch'
            ? hoverBranchName
              ? `Отпустите, чтобы объединить «${drag.branchName}» и «${hoverBranchName}»`
              : hoverCommitId
              ? `Отпустите, чтобы перенести ветку «${drag.branchName}» на ${hoverCommitId}`
              : `Перетащите «${drag.branchName}» на коммит (перенос) или на другую ветку (слияние)`
            : hoverCommitId
            ? `Отпустите на ${hoverCommitId}, чтобы выбрать действие`
            : `Перетащите коммит ${drag.commitId} на другой коммит для merge / cherry-pick / rebase`}
        </div>
      )}

      {/* Contextual Action Popover after dropping branch-on-branch or commit-on-commit */}
      {dropMenu && (
        <div
          data-interactive="true"
          className="absolute z-40 w-64 rounded-lg bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-700 shadow-lg p-1.5"
          style={{ left: dropMenu.x, top: dropMenu.y }}
        >
          <div className="px-2.5 py-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 mb-1">
            {dropMenu.kind === 'branch-on-branch'
              ? `«${dropMenu.sourceLabel}» → «${dropMenu.targetLabel}»`
              : `Коммит ${dropMenu.sourceLabel} → ${dropMenu.targetLabel}`}
          </div>

          {dropMenu.kind === 'branch-on-branch' &&
            dropMenu.sourceBranch &&
            dropMenu.targetBranch && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onMerge(dropMenu.sourceBranch!, dropMenu.targetBranch!);
                    setDropMenu(null);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium rounded-md text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <GitMerge className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>
                    Слить «{dropMenu.sourceBranch}» в «{dropMenu.targetBranch}»
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onRebase(dropMenu.sourceBranch!, dropMenu.targetBranch!);
                    setDropMenu(null);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium rounded-md text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <RefreshCw className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    Rebase «{dropMenu.targetBranch}» на «{dropMenu.sourceBranch}»
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onMoveBranch(dropMenu.sourceBranch!, dropMenu.targetCommitId);
                    setDropMenu(null);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium rounded-md text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <MoveRight className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    Перенести «{dropMenu.sourceBranch}» сюда
                  </span>
                </button>
              </>
            )}

          {dropMenu.kind === 'commit-on-commit' && (
            <>
              <button
                type="button"
                onClick={() => {
                  onCherryPick(dropMenu.sourceCommitId);
                  setDropMenu(null);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium rounded-md text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Copy className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Cherry-pick {dropMenu.sourceCommitId} на HEAD</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onMerge(dropMenu.sourceCommitId);
                  setDropMenu(null);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium rounded-md text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <GitMerge className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>Слить {dropMenu.sourceCommitId} в HEAD</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetCurrentTo(dropMenu.targetCommitId);
                  setDropMenu(null);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium rounded-md text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <MoveRight className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>Сдвинуть текущую ветку на {dropMenu.targetCommitId}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setDropMenu(null)}
            className="w-full mt-1 px-2.5 py-1.5 text-center text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
          >
            Отмена
          </button>
        </div>
      )}

      {/* Subtle Canvas Legend (unboxed clean inline metadata) */}
      <div className="pointer-events-none absolute bottom-3 left-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 bg-[#F6F7F9]/85 dark:bg-[#0D1117]/85 px-2 py-1 rounded">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-slate-500" />
          Обычный коммит
        </span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rotate-45 border-[1.5px] border-slate-500" />
          Merge
        </span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-full border border-dashed border-slate-500" />
          Копия (Rebase / Cherry-pick)
        </span>
        <span aria-hidden="true">·</span>
        <span>Тяните ветку на коммит или на другую ветку</span>
      </div>
    </div>
  );
};
