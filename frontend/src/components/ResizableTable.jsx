import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Box, Checkbox, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import '../styles/table.css';

/**
 * Full-width edge-to-edge table with:
 * - Weighted responsive column width allocation
 * - Always-visible column resize handle (stays highlighted while dragging, pointer/touch friendly)
 * - Clickable column header sorting
 * - Universal single/multi-selection via checkbox + right-click row toggle
 * - Left-click row immediate edit
 * - Optional long-press (~250ms) drag-and-drop row reordering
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
  const containerRef = useRef(null);
  const [containerWidth, setContainerWidth] = useState(960);
  const [manualWidths, setManualWidths] = useState({});
  const [resizingColId, setResizingColId] = useState(null);
  const [sortState, setSortState] = useState({ colId: null, dir: 'asc' });

  const longPressTimerRef = useRef(null);
  const suppressClickRef = useRef(false);
  const [draggingId, setDraggingId] = useState(null);
  const [dragOverInfo, setDragOverInfo] = useState({ id: null, position: 'before' });
  const [lastDroppedId, setLastDroppedId] = useState(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setContainerWidth(entry.contentRect.width);
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const computedWidths = useMemo(() => {
    const checkboxW = selectable ? 44 : 0;
    const available = Math.max(320, containerWidth - checkboxW);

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

    return Object.fromEntries(base.map((c) => [c.id, Math.round(c.width)]));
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
    if (e.target.closest('button, input, a, .MuiCheckbox-root')) return;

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

  const headerBg = theme.palette.mode === 'dark' ? '#1a1e23' : '#f1f5f9';
  const selectedBg =
    theme.palette.mode === 'dark' ? 'rgba(79, 195, 247, 0.14)' : 'rgba(2, 136, 209, 0.08)';
  const hoverBg =
    theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.04)' : 'rgba(15, 23, 42, 0.03)';

  return (
    <Box
      ref={containerRef}
      className="subscript-table-container"
      sx={{ bgcolor: 'background.paper' }}
    >
      <table className="subscript-table">
        <thead>
          <tr>
            {selectable && (
              <th style={{ width: 44, backgroundColor: headerBg, padding: '4px 8px' }}>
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
                  width: computedWidths[col.id],
                  backgroundColor: headerBg,
                  cursor: col.sortable ? 'pointer' : 'default',
                  position: 'sticky',
                }}
                onClick={() => handleSortClick(col)}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, pr: 1.25 }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{col.label}</span>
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
                style={{ textAlign: 'center', padding: '40px 12px', opacity: 0.6 }}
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
                    if (!draggingId && !isSelected) e.currentTarget.style.backgroundColor = hoverBg;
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
                    if (e.target.closest('button, input, a, .MuiCheckbox-root, .MuiChip-clickable')) {
                      return;
                    }
                    if (onRowClick) onRowClick(row);
                  }}
                >
                  {selectable && (
                    <td style={{ width: 44, padding: '4px 8px' }}>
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
  );
}
