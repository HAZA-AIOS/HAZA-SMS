import type { KeyboardEvent } from "react";

export function navigateDashboardTabs(event: KeyboardEvent<HTMLElement>) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const current = (event.target as Element).closest<HTMLButtonElement>('button[role="tab"]');
  const list = current?.closest<HTMLElement>('[role="tablist"]');
  if (!current || !list) return;
  const vertical = list.getAttribute("aria-orientation") === "vertical";
  const nextKey = vertical ? "ArrowDown" : "ArrowRight";
  const previousKey = vertical ? "ArrowUp" : "ArrowLeft";
  if (![nextKey, previousKey, "Home", "End"].includes(event.key)) return;
  const tabs = Array.from(list.querySelectorAll<HTMLButtonElement>('button[role="tab"]:not(:disabled):not([aria-disabled="true"])'))
    .filter(tab => tab.closest('[role="tablist"]') === list && tab.getClientRects().length);
  const index = tabs.indexOf(current);
  if (index < 0) return;
  const direction = !vertical && getComputedStyle(list).direction === "rtl" ? -1 : 1;
  const step = event.key === nextKey ? direction : -direction;
  const next = event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[tabs.length - 1] : tabs[(index + step + tabs.length) % tabs.length];
  event.preventDefault();
  next.focus();
  if (next.getAttribute("aria-selected") !== "true") next.click();
}
