import { useEffect } from "react";

const arrows = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" } as const;

export function useNodeNavigation(onNavigate?: (direction: typeof arrows[keyof typeof arrows]) => void) {
  useEffect(() => {
    if (!onNavigate) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!Object.hasOwn(arrows, event.key) || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.target instanceof Element && event.target.closest(
        'input, textarea, select, [contenteditable=true], [aria-haspopup], [data-attempt-editor], [data-picker-panel], ' +
        '[role=menu], [role=listbox], [role=dialog], [role=alertdialog], [role=tablist], [role=slider]'
      )) return;
      event.preventDefault();
      onNavigate(arrows[event.key as keyof typeof arrows]);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onNavigate]);
}
