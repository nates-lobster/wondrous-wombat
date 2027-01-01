import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Portal, Z_POPOVER } from './Portal';

interface AnchoredPopoverProps {
  open: boolean;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  align?: 'start' | 'end';
  side?: 'bottom' | 'top';
  matchWidth?: boolean;
  minWidth?: number;
  maxHeight?: number;
  zIndex?: number;
  children: React.ReactNode;
}

export function AnchoredPopover({
  open,
  onClose,
  anchorRef,
  align = 'start',
  side = 'bottom',
  matchWidth = false,
  minWidth = 220,
  maxHeight = 320,
  zIndex = Z_POPOVER,
  children,
}: AnchoredPopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width?: number;
    minW?: number;
    maxW: number;
    maxH: number;
  }>({
    top: -9999,
    left: -9999,
    maxW: minWidth,
    maxH: maxHeight,
  });

  const reposition = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const gap = 6;

    const maxW = Math.max(120, vw - margin * 2);
    const effectiveMinW = Math.min(minWidth, maxW);
    const panelW = matchWidth
      ? Math.min(rect.width, maxW)
      : Math.min(maxW, Math.max(effectiveMinW, panelRef.current?.offsetWidth || effectiveMinW));

    const spaceBelow = vh - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;
    const estH = Math.min(maxHeight, panelRef.current?.scrollHeight || maxHeight);

    let useTop = side === 'top';
    if (side === 'bottom' && spaceBelow < Math.min(estH, 200) && spaceAbove > spaceBelow) {
      useTop = true;
    } else if (side === 'top' && spaceAbove < Math.min(estH, 200) && spaceBelow > spaceAbove) {
      useTop = false;
    }

    const availH = Math.max(140, Math.min(maxHeight, useTop ? spaceAbove : spaceBelow));
    const renderedH = Math.min(availH, panelRef.current?.offsetHeight || availH);
    const top = useTop ? Math.max(margin, rect.top - renderedH - gap) : Math.min(vh - margin - renderedH, rect.bottom + gap);

    let left = align === 'end' ? rect.right - panelW : rect.left;
    left = Math.max(margin, Math.min(vw - panelW - margin, left));

    setCoords({
      top: Math.round(top),
      left: Math.round(left),
      width: matchWidth ? Math.round(panelW) : undefined,
      minW: matchWidth ? undefined : Math.round(effectiveMinW),
      maxW: Math.round(maxW),
      maxH: Math.round(availH),
    });
  }, [anchorRef, align, side, matchWidth, minWidth, maxHeight]);

  useLayoutEffect(() => {
    if (!open) return;
    reposition();
    const raf = requestAnimationFrame(reposition);
    return () => cancelAnimationFrame(raf);
  }, [open, reposition]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        anchorRef.current?.focus();
      }
    };
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, onClose, anchorRef, reposition]);

  if (!open) return null;

  return (
    <Portal>
      <div
        ref={panelRef}
        style={{
          position: 'fixed',
          top: coords.top,
          left: coords.left,
          width: coords.width,
          minWidth: matchWidth ? undefined : coords.minW,
          maxWidth: coords.maxW,
          maxHeight: coords.maxH,
          zIndex,
        }}
        className="liquid-dock overflow-hidden rounded-2xl text-[var(--text-primary)]"
      >
        <div
          className="relative z-10 overflow-y-auto overflow-x-hidden"
          style={{ maxHeight: coords.maxH }}
        >
          {children}
        </div>
      </div>
    </Portal>
  );
}
