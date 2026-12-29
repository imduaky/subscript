import React, { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import { Box, Checkbox, Chip, Stack, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import CheckIcon from '@mui/icons-material/Check';
import { useTranslation } from 'react-i18next';
import { useApp } from '../context/AppContext.jsx';
import '../styles/table.css';

/**
 * Dual-mode MD3 resource viewer shared across all resource pages:
 * - `bubble` mode (default): centered responsive multi-column MD3 floating bubble cards (2-4+ side-by-side on wide screens)
 * - `table` mode: sleek rounded floating-island resizable weighted table
 *
 * Both modes support sorting, checkbox + right-click multi-selection, left-click edit,
 * and optional long-press (~220ms) drag-and-drop reordering.
 */
export default function ResizableTable({
  columns = [],
  rows = [],
  emptyText = 'No items',
  selectable = false,
  selectedIds = [],
  onSelectionChange,
  onRowClick,
  draggableRows = false,
  onReorder,
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const { viewMode } = useApp();
  const containerRef = useRef(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [manualWidths, setManualWidths] = useState({});
  const [resizingColId, setResizingColId] = useState(null);
  const [sortState, setSortState] = useState({ colId: null, dir: 'asc' });

  const longPressTimerRef = useRef(null);
  const suppressClickRef = useRef(false);
  const [draggingId, setDraggingId] = useState(null);
  const [dragOverInfo, setDragOverInfo] = useState({ id: null, position: 'before' });
  const [lastDroppedId, setLastDroppedId] = useState(null);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const syncWidth = () => {
      if (el.clientWidth > 0) setContainerWidth(el.clientWidth);
    };
    syncWidth();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(syncWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode]);

  const computedWidths = useMemo(() => {
    if (containerWidth <= 0) {
      return Object.fromEntries(columns.map((c) => [c.id, undefined]));
    }
    const checkboxW = selectable ? 44 : 0;
    const available = Math.max(240, containerWidth - checkboxW);

    const base = columns.map((col) => {
      const weight = Number(col.weight ?? 1);
      const minW = Number(col.minWidth ?? 70);
      const prefW = manualWidths[col.id] ?? col.defaultWidth ?? Math.max(minW, weight * 140);
      return { id: col.id, weight, minW, width: prefW };
    });

    const totalPref = base.reduce((acc, c) => acc + c.width, 0);

    if (totalPref < available) {
      const extra = available - totalPref;
      const totalWeight = base.reduce((acc, c) => acc + c.weight, 0) || 1;
      for (const c of base) {
        c.width += (extra * c.weight) / totalWeight;
      }
    } else if (totalPref > available) {
      let deficit = totalPref - available;
      for (let pass = 0; pass < 3 && deficit > 1; pass += 1) {
        const shrinkable = base.filter((c) => c.width > c.minW + 0.5);
        if (shrinkable.length === 0) break;
        const invSum = shrinkable.reduce((acc, c) => acc + 1 / Math.max(0.1, c.weight), 0);
        let reduced = 0;
        for (const c of shrinkable) {
          const share = deficit * ((1 / Math.max(0.1, c.weight)) / invSum);
          const canDrop = c.width - c.minW;
          const actual = Math.min(canDrop, share);
          c.width -= actual;
          reduced += actual;
        }
        deficit -= reduced;
      }
    }

    // Floor rounded pixels and clamp rounding drift so summed widths never trigger a phantom horizontal scrollbar
    const rounded = base.map((c) => ({ ...c, px: Math.floor(c.width) }));
    const hasManual = Object.keys(manualWidths).length > 0;
    const sumPx = rounded.reduce((acc, c) => acc + c.px, 0);
    if (!hasManual && sumPx > available && rounded.length > 0) {
      let excess = sumPx - available;
      for (let i = rounded.length - 1; i >= 0 && excess > 0; i -= 1) {
        const canTrim = Math.max(0, rounded[i].px - rounded[i].minW);
        const trim = Math.min(canTrim, excess);
        rounded[i].px -= trim;
        excess -= trim;
      }
    }

    return Object.fromEntries(rounded.map((c) => [c.id, c.px]));
  }, [columns, containerWidth, manualWidths, selectable]);

  const startResize = (e, colId) => {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startW = computedWidths[colId] || 120;
    const col = columns.find((c) => c.id === colId);
    const minW = col?.minWidth ?? 60;
    setResizingColId(colId);

    const onMove = (moveEvent) => {
      const nextW = Math.max(minW, startW + (moveEvent.clientX - startX));
      setManualWidths((prev) => ({ ...prev, [colId]: nextW }));
    };
    const onUp = () => {
      setResizingColId(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleSortClick = (col) => {
    if (!col.sortable) return;
    setSortState((prev) => {
      if (prev.colId !== col.id) return { colId: col.id, dir: 'asc' };
      if (prev.dir === 'asc') return { colId: col.id, dir: 'desc' };
      return { colId: null, dir: 'asc' };
    });
  };

  const sortedRows = useMemo(() => {
    if (!sortState.colId) return rows;
    const col = columns.find((c) => c.id === sortState.colId);
    if (!col) return rows;
    const copy = [...rows];
    copy.sort((a, b) => {
      const va = col.sortValue ? col.sortValue(a) : a[col.id];
      const vb = col.sortValue ? col.sortValue(b) : b[col.id];
      const sa = String(va ?? '').toLowerCase();
      const sb = String(vb ?? '').toLowerCase();
      const cmp = sa.localeCompare(sb, undefined, { numeric: true });
      return sortState.dir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [rows, columns, sortState]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allSelected = rows.length > 0 && rows.every((r) => selectedSet.has(r.id));
  const someSelected = rows.some((r) => selectedSet.has(r.id)) && !allSelected;

  const toggleRowSelection = useCallback(
    (rowId) => {
      if (!onSelectionChange) return;
      if (selectedSet.has(rowId)) {
        onSelectionChange(selectedIds.filter((id) => id !== rowId));
      } else {
        onSelectionChange([...selectedIds, rowId]);
      }
    },
    [onSelectionChange, selectedIds, selectedSet],
  );

  const toggleSelectAll = () => {
    if (!onSelectionChange) return;
    if (allSelected) onSelectionChange([]);
    else onSelectionChange(rows.map((r) => r.id));
  };

  const handleRowPointerDown = (e, row) => {
    if (!draggableRows || e.button !== 0) return;
    if (e.target.closest('button, input, a, .MuiCheckbox-root, .MuiSwitch-root')) return;

    suppressClickRef.current = false;
    longPressTimerRef.current = setTimeout(() => {
      suppressClickRef.current = true;
      setDraggingId(row.id);
      setDragOverInfo({ id: row.id, position: 'before' });
    }, 220);
  };

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!draggingId) return undefined;
    const handlePointerUp = () => {
      if (draggingId && dragOverInfo.id && draggingId !== dragOverInfo.id && onReorder) {
        const ids = rows.map((r) => r.id);
        const fromIdx = ids.indexOf(draggingId);
        const toIdx = ids.indexOf(dragOverInfo.id);
        if (fromIdx !== -1 && toIdx !== -1) {
          const next = [...ids];
          const [moved] = next.splice(fromIdx, 1);
          let insertIdx = next.indexOf(dragOverInfo.id);
          if (dragOverInfo.position === 'after') insertIdx += 1;
          next.splice(insertIdx, 0, moved);
          onReorder(next);
          setLastDroppedId(draggingId);
          setTimeout(() => setLastDroppedId(null), 680);
        }
      }
      setDraggingId(null);
      setDragOverInfo({ id: null, position: 'before' });
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);
    };
    window.addEventListener('pointerup', handlePointerUp);
    return () => window.removeEventListener('pointerup', handlePointerUp);
  }, [draggingId, dragOverInfo, rows, onReorder]);

  // Partition columns cleanly for MD3 Bubble Card rendering
  const { primaryCol, actionsCol, labelsCol, detailCols, sortableCols } = useMemo(() => {
    const actions = columns.find((c) => c.id === 'actions') || null;
    const nonActions = columns.filter((c) => c.id !== 'actions');
    const primary = nonActions[0] || null;
    const labels = nonActions.find((c) => c.id === 'labels') || null;
    const details = nonActions.filter((c) => c !== primary && c !== labels);
    const sortables = columns.filter((c) => c.sortable && c.label);
    return {
      primaryCol: primary,
      actionsCol: actions,
      labelsCol: labels,
      detailCols: details,
      sortableCols: sortables,
    };
  }, [columns]);

  // === Bubble Grid Mode (default MD3 multi-column responsive bubbles) ===
  if (viewMode === 'bubble') {
    return (
      <Box className="subscript-bubble-scroll">
        <Box className="subscript-bubble-inner">
          {sortedRows.length > 0 && (selectable || sortableCols.length > 0) && (
            <Stack
              direction="row"
              spacing={1}
              alignItems="center"
              flexWrap="wrap"
              useFlexGap
              sx={{ px: 0.5 }}
            >
              {selectable && (
                <Chip
                  size="small"
                  clickable
                  variant={allSelected || someSelected ? 'filled' : 'outlined'}
                  color={allSelected || someSelected ? 'primary' : 'default'}
                  onClick={toggleSelectAll}
                  icon={allSelected ? <CheckIcon sx={{ fontSize: 15 }} /> : undefined}
                  label={
                    selectedIds.length > 0
                      ? `${t('common.selectAll')} (${selectedIds.length}/${rows.length})`
                      : `${t('common.selectAll')} (${rows.length})`
                  }
                  sx={{
                    height: 30,
                    bgcolor: allSelected || someSelected ? undefined : 'var(--sub-card-bg)',
                    borderColor: 'transparent',
                  }}
                />
              )}
              {sortableCols.map((col) => {
                const active = sortState.colId === col.id;
                return (
                  <Chip
                    key={col.id}
                    size="small"
                    clickable
                    color={active ? 'primary' : 'default'}
                    variant={active ? 'filled' : 'outlined'}
                    label={col.label}
                    icon={
                      active ? (
                        sortState.dir === 'asc' ? (
                          <ArrowUpwardIcon sx={{ fontSize: 14 }} />
                        ) : (
                          <ArrowDownwardIcon sx={{ fontSize: 14 }} />
                        )
                      ) : undefined
                    }
                    onClick={() => handleSortClick(col)}
                    sx={{
                      height: 30,
                      bgcolor: active ? undefined : 'var(--sub-card-bg)',
                      borderColor: 'transparent',
                    }}
                  />
                );
              })}
            </Stack>
          )}

          {sortedRows.length === 0 ? (
            <Box className="subscript-bubble-empty">
              <Typography variant="body2" color="text.secondary">
                {emptyText}
              </Typography>
            </Box>
          ) : (
            <Box className="subscript-bubble-grid">
              {sortedRows.map((row) => {
                const isSelected = selectedSet.has(row.id);
                const isDragging = draggingId === row.id;
                const isDropBefore =
                  draggingId &&
                  dragOverInfo.id === row.id &&
                  draggingId !== row.id &&
                  dragOverInfo.position === 'before';
                const isDropAfter =
                  draggingId &&
                  dragOverInfo.id === row.id &&
                  draggingId !== row.id &&
                  dragOverInfo.position === 'after';
                const isFlashing = lastDroppedId === row.id;

                return (
                  <Box
                    key={row.id}
                    className={[
                      'subscript-bubble-card',
                      onRowClick ? 'is-clickable' : '',
                      isSelected ? 'is-selected' : '',
                      isDragging ? 'is-dragging' : '',
                      isDropBefore ? 'is-drop-before' : '',
                      isDropAfter ? 'is-drop-after' : '',
                      isFlashing ? 'is-drop-flash' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onMouseMove={(e) => {
                      if (!draggingId || draggingId === row.id) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const pos = e.clientX - rect.left > rect.width / 2 ? 'after' : 'before';
                      if (dragOverInfo.id !== row.id || dragOverInfo.position !== pos) {
                        setDragOverInfo({ id: row.id, position: pos });
                      }
                    }}
                    onMouseLeave={cancelLongPress}
                    onPointerDown={(e) => handleRowPointerDown(e, row)}
                    onPointerUp={cancelLongPress}
                    onContextMenu={(e) => {
                      if (!selectable) return;
                      e.preventDefault();
                      toggleRowSelection(row.id);
                    }}
                    onClick={(e) => {
                      if (suppressClickRef.current) return;
                      if (
                        e.target.closest(
                          'button, input, a, .MuiCheckbox-root, .MuiChip-clickable, .MuiSwitch-root',
                        )
                      ) {
                        return;
                      }
                      if (selectable && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        toggleRowSelection(row.id);
                        return;
                      }
                      if (onRowClick) onRowClick(row);
                    }}
                  >
                    {/* Bubble Header: Title + Quick Actions (selection highlighted via card border & tint) */}
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
                      <Box sx={{ flex: 1, minWidth: 0, fontWeight: 600, fontSize: '0.94rem' }}>
                        {primaryCol
                          ? primaryCol.render
                            ? primaryCol.render(row)
                            : row[primaryCol.id]
                          : row.name || row.id}
                      </Box>
                      {actionsCol && (
                        <Box sx={{ flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                          {actionsCol.render ? actionsCol.render(row) : row[actionsCol.id]}
                        </Box>
                      )}
                    </Stack>

                    {/* Bubble Body: Tonal Metadata Pills */}
                    {detailCols.length > 0 && (
                      <Stack spacing={0.85} sx={{ minWidth: 0 }}>
                        {detailCols.map((col) => {
                          const content = col.render ? col.render(row) : row[col.id];
                          if (content === null || content === undefined || content === '') {
                            return null;
                          }
                          return (
                            <Stack
                              key={col.id}
                              direction="row"
                              spacing={1}
                              alignItems="center"
                              justifyContent="space-between"
                              sx={{
                                px: 1.25,
                                py: 0.65,
                                borderRadius: '14px',
                                bgcolor: theme.md3.surfaceLow,
                                minWidth: 0,
                              }}
                            >
                              {col.label && (
                                <Typography
                                  variant="caption"
                                  color="text.secondary"
                                  noWrap
                                  sx={{ flexShrink: 0, fontWeight: 500 }}
                                >
                                  {col.label}
                                </Typography>
                              )}
                              <Box
                                sx={{
                                  minWidth: 0,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'flex-end',
                                }}
                              >
                                {content}
                              </Box>
                            </Stack>
                          );
                        })}
                      </Stack>
                    )}

                    {/* Bubble Footer: Labels */}
                    {labelsCol && row.labels && Object.keys(row.labels).length > 0 && (
                      <Box sx={{ pt: 0.25, minWidth: 0 }}>
                        {labelsCol.render ? labelsCol.render(row) : null}
                      </Box>
                    )}
                  </Box>
                );
              })}
            </Box>
          )}
        </Box>
      </Box>
    );
  }

  // === Floating Island Table Mode ===
  const headerBg =
    theme.palette.mode === 'dark' ? theme.md3.surfaceContainer : theme.md3.surfaceLow;
  const selectedBg = `rgba(${theme.md3.primaryRgb}, ${theme.palette.mode === 'dark' ? 0.16 : 0.09})`;
  const hoverBg =
    theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.045)' : 'rgba(15, 23, 42, 0.032)';

  return (
    <Box className="subscript-table-island">
      <Box
        ref={containerRef}
        className="subscript-table-container"
        sx={sortedRows.length === 0 ? { overflowX: 'hidden' } : undefined}
      >
        <table className="subscript-table">
          <thead>
            <tr>
              {selectable && (
                <th style={{ width: 44, backgroundColor: headerBg, padding: '6px 8px' }}>
                  <Checkbox
                    size="small"
                    checked={allSelected}
                    indeterminate={someSelected}
                    onChange={toggleSelectAll}
                  />
                </th>
              )}
              {columns.map((col, idx) => (
                <th
                  key={col.id}
                  style={{
                    width: sortedRows.length === 0 ? undefined : computedWidths[col.id],
                    backgroundColor: headerBg,
                    cursor: col.sortable ? 'pointer' : 'default',
                    position: 'sticky',
                  }}
                  onClick={() => handleSortClick(col)}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, pr: 1.25 }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {col.label}
                    </span>
                    {sortState.colId === col.id &&
                      (sortState.dir === 'asc' ? (
                        <ArrowUpwardIcon sx={{ fontSize: 13 }} />
                      ) : (
                        <ArrowDownwardIcon sx={{ fontSize: 13 }} />
                      ))}
                  </Box>
                  {idx < columns.length - 1 && (
                    <div
                      className={`subscript-col-resizer ${resizingColId === col.id ? 'is-resizing' : ''}`}
                      onPointerDown={(e) => startResize(e, col.id)}
                      onClick={(e) => e.stopPropagation()}
                    />
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length + (selectable ? 1 : 0)}
                  style={{ textAlign: 'center', padding: '44px 12px', opacity: 0.6 }}
                >
                  <Typography variant="body2">{emptyText}</Typography>
                </td>
              </tr>
            ) : (
              sortedRows.map((row) => {
                const isSelected = selectedSet.has(row.id);
                const isDragging = draggingId === row.id;
                const isDropBefore =
                  draggingId &&
                  dragOverInfo.id === row.id &&
                  draggingId !== row.id &&
                  dragOverInfo.position === 'before';
                const isDropAfter =
                  draggingId &&
                  dragOverInfo.id === row.id &&
                  draggingId !== row.id &&
                  dragOverInfo.position === 'after';
                const isFlashing = lastDroppedId === row.id;

                return (
                  <tr
                    key={row.id}
                    className={[
                      onRowClick ? 'is-clickable' : '',
                      isDragging ? 'is-dragging' : '',
                      isDropBefore ? 'is-drop-before' : '',
                      isDropAfter ? 'is-drop-after' : '',
                      isFlashing ? 'is-drop-flash' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    style={{ backgroundColor: isSelected ? selectedBg : undefined }}
                    onMouseMove={(e) => {
                      if (!draggingId || draggingId === row.id) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const pos = e.clientY - rect.top > rect.height / 2 ? 'after' : 'before';
                      if (dragOverInfo.id !== row.id || dragOverInfo.position !== pos) {
                        setDragOverInfo({ id: row.id, position: pos });
                      }
                    }}
                    onMouseEnter={(e) => {
                      if (!draggingId && !isSelected)
                        e.currentTarget.style.backgroundColor = hoverBg;
                    }}
                    onMouseLeave={(e) => {
                      cancelLongPress();
                      if (!isSelected) e.currentTarget.style.backgroundColor = '';
                    }}
                    onPointerDown={(e) => handleRowPointerDown(e, row)}
                    onPointerUp={cancelLongPress}
                    onContextMenu={(e) => {
                      if (!selectable) return;
                      e.preventDefault();
                      toggleRowSelection(row.id);
                    }}
                    onClick={(e) => {
                      if (suppressClickRef.current) return;
                      if (
                        e.target.closest(
                          'button, input, a, .MuiCheckbox-root, .MuiChip-clickable',
                        )
                      ) {
                        return;
                      }
                      if (onRowClick) onRowClick(row);
                    }}
                  >
                    {selectable && (
                      <td style={{ width: 44, padding: '6px 8px' }}>
                        <Checkbox
                          size="small"
                          checked={isSelected}
                          onChange={() => toggleRowSelection(row.id)}
                        />
                      </td>
                    )}
                    {columns.map((col) => (
                      <td key={col.id} style={{ width: computedWidths[col.id] }}>
                        {col.render ? col.render(row) : row[col.id]}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </Box>
    </Box>
  );
}
