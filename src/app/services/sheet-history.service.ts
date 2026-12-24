// Gives an open sheet its own history entry, so the Back button closes the sheet instead of leaving the page.

import { Injectable } from '@angular/core';

const MARK = 'wtSheet';

const onSheetEntry = (): boolean =>
  Boolean((history.state as Record<string, unknown> | null)?.[MARK]);

interface OpenSheet {
  href: string;
  /** Null once the sheet is gone and only its history entry is left to drop. */
  onBack: (() => void) | null;
}

@Injectable({ providedIn: 'root' })
export class SheetHistoryService {
  private current: OpenSheet | null = null;
  private closing = false;

  /**
   * Must be created before the router (see app.config.ts). Listeners run in the order they were added,
   * and the router would answer Back on the same page by scrolling to the top.
   */
  constructor() {
    if (typeof window === 'undefined') return;
    window.addEventListener(
      'popstate',
      event => {
        const sheet = this.current;
        if (!sheet) return;
        this.current = null;
        this.closing = false;
        if (location.href === sheet.href) event.stopImmediatePropagation();
        sheet.onBack?.();
      },
      true,
    );
  }

  /** Adds the entry. Call the returned function once the sheet is gone. `onBack` closes the sheet. */
  open(onBack: () => void): () => void {
    if (typeof window === 'undefined') return () => {};
    const sheet: OpenSheet = { href: location.href, onBack };
    this.current = sheet;
    this.closing = false;
    // After a reload the entry can still be there, so reuse it.
    if (!onSheetEntry()) {
      // Keep the router's own state so it still recognises the entry.
      history.pushState({ ...(history.state ?? {}), [MARK]: true }, '');
    }

    return () => {
      if (this.current !== sheet) return; // Back already closed it.
      sheet.onBack = null;
      // Closed some other way, such as removing the exercise: drop the entry that is left over.
      if (onSheetEntry() && location.href === sheet.href) this.close();
      else this.current = null;
    };
  }

  /** Closes the sheet by going back, so no unused entry is left behind. */
  close(): void {
    // Going back takes a moment, so a double tap must not go back twice.
    if (this.closing) return;
    this.closing = true;
    history.back();
  }
}
