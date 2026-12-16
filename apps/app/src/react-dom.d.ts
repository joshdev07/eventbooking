// react-dom ships with the web build (React Native Web) but without type definitions here; the admin
// portal (web only) uses createPortal for toasts. Declares just that, instead of adding @types/react-dom.
declare module 'react-dom' {
  import type { ReactNode, ReactPortal } from 'react';
  export function createPortal(children: ReactNode, container: Element | DocumentFragment, key?: string | null): ReactPortal;
}
