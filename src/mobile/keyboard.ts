'use client';

import { useEffect, useState } from 'react';

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

const KEYBOARD_HEIGHT_THRESHOLD_PX = 140;
const ORIENTATION_WIDTH_DELTA_PX = 40;
const DESKTOP_BREAKPOINT_PX = 1024;

export function isEditableKeyboardElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA') {
    const ta = el as HTMLTextAreaElement;
    return !ta.readOnly && !ta.disabled;
  }
  if (tag === 'INPUT') {
    const input = el as HTMLInputElement;
    const type = (input.type || 'text').toLowerCase();
    return !input.readOnly && !input.disabled && !NON_TEXT_INPUT_TYPES.has(type);
  }
  return (el as HTMLElement).isContentEditable === true;
}

/**
 * Detects whether the Android/mobile soft keyboard is currently open on compact viewports (`< lg`)
 * using visualViewport height deltas + editable element focus, resetting cleanly on orientation change.
 */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const getWidth = () => window.visualViewport?.width ?? window.innerWidth;
    const getHeight = () => window.visualViewport?.height ?? window.innerHeight;

    let lastWidth = getWidth();
    let baselineHeight = Math.max(getHeight(), window.innerHeight);
    let blurTimer: ReturnType<typeof setTimeout> | null = null;

    const clearBlurTimer = () => {
      if (blurTimer !== null) {
        clearTimeout(blurTimer);
        blurTimer = null;
      }
    };

    const evaluate = () => {
      if (window.innerWidth >= DESKTOP_BREAKPOINT_PX) {
        setOpen(false);
        return;
      }

      const w = getWidth();
      const h = getHeight();

      if (Math.abs(w - lastWidth) > ORIENTATION_WIDTH_DELTA_PX) {
        lastWidth = w;
        baselineHeight = h;
      } else if (h > baselineHeight) {
        baselineHeight = h;
      }

      const heightDrop = baselineHeight - h;
      const focusedEditable = isEditableKeyboardElement(document.activeElement);
      const isShrunk = heightDrop > KEYBOARD_HEIGHT_THRESHOLD_PX && (focusedEditable || heightDrop > 160);

      setOpen(isShrunk);
    };

    const onOrientationChange = () => {
      clearBlurTimer();
      lastWidth = getWidth();
      baselineHeight = Math.max(getHeight(), window.innerHeight);
      evaluate();
    };

    const onFocusIn = () => {
      clearBlurTimer();
      evaluate();
    };

    const onFocusOut = () => {
      clearBlurTimer();
      blurTimer = setTimeout(evaluate, 60);
    };

    const vv = window.visualViewport;
    vv?.addEventListener('resize', evaluate);
    window.addEventListener('resize', evaluate);
    window.addEventListener('orientationchange', onOrientationChange);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);

    evaluate();

    return () => {
      clearBlurTimer();
      vv?.removeEventListener('resize', evaluate);
      window.removeEventListener('resize', evaluate);
      window.removeEventListener('orientationchange', onOrientationChange);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  return open;
}
