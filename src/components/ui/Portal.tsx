import React, { createContext, useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export const Z_HEADER = 10;
export const Z_DRAWER = 30;
export const Z_POPOVER = 40;
export const Z_FULLMAP = 50;
export const Z_FEEDBACK = 55;
export const Z_MODAL = 60;
export const Z_DIALOG = 70;
export const Z_ANNOTATOR = 78;
export const Z_TOAST = 90;

const PortalRootContext = createContext<HTMLElement | null>(null);

export function PortalProvider({ children }: { children: React.ReactNode }) {
  const [rootEl, setRootEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const existing = document.getElementById('osmosis-portal-root');
    if (existing) {
      setRootEl(existing);
      return;
    }
    const el = document.createElement('div');
    el.id = 'osmosis-portal-root';
    document.body.appendChild(el);
    setRootEl(el);
  }, []);

  return (
    <PortalRootContext.Provider value={rootEl}>
      {children}
    </PortalRootContext.Provider>
  );
}

export function Portal({ children }: { children: React.ReactNode }) {
  const rootEl = useContext(PortalRootContext);
  if (!rootEl) return null;
  return createPortal(children, rootEl);
}
