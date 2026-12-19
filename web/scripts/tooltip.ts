const viewportMargin = 8;

function positionTooltip(trigger: HTMLElement, bubble: HTMLElement) {
  const viewport = window.visualViewport;
  const left = (viewport?.offsetLeft ?? 0) + viewportMargin;
  const top = (viewport?.offsetTop ?? 0) + viewportMargin;
  const right = left + (viewport?.width ?? document.documentElement.clientWidth) - 2 * viewportMargin;
  const bottom = top + (viewport?.height ?? document.documentElement.clientHeight) - 2 * viewportMargin;

  bubble.style.setProperty("--tooltip-available-width", `${Math.max(0, right - left)}px`);
  const { width, height } = bubble.getBoundingClientRect();
  const anchor = trigger.getBoundingClientRect();
  const gap = Number.parseFloat(getComputedStyle(bubble).getPropertyValue("--tooltip-gap"));
  const above = anchor.top - top - gap;
  const below = bottom - anchor.bottom - gap;
  const placeBelow = above < height && below > above;

  const fragments = trigger.getClientRects();
  const edge = fragments[placeBelow ? fragments.length - 1 : 0] ?? anchor;
  const start = getComputedStyle(trigger).direction === "rtl" ? edge.right - width : edge.left;
  const y = placeBelow ? anchor.bottom + gap : anchor.top - gap - height;

  bubble.toggleAttribute("data-tooltip-below", placeBelow);
  bubble.style.left = `${Math.max(left, Math.min(start, right - width))}px`;
  bubble.style.top = `${Math.max(top, Math.min(y, bottom - height))}px`;
}

export const initializeTooltips = () => {
  const tooltips = document.querySelectorAll<HTMLElement>("[data-tooltip]");
  if (!tooltips.length) return;

  const opened = new Map<HTMLElement, HTMLElement>();
  const anchorObserver = new IntersectionObserver((entries) => {
    entries.forEach(({ target, isIntersecting }) => {
      if (target instanceof HTMLElement) {
        opened.get(target)?.toggleAttribute("data-tooltip-anchor-hidden", !isIntersecting);
      }
    });
  });

  let positionFrame = 0;
  const schedulePosition = () => {
    if (!opened.size || positionFrame) return;
    positionFrame = requestAnimationFrame(() => {
      positionFrame = 0;
      opened.forEach((bubble, trigger) => positionTooltip(trigger, bubble));
    });
  };

  const dismiss = new Set<() => void>();
  tooltips.forEach((tooltip) => {
    const bubble = tooltip.querySelector<HTMLElement>(":scope > [data-tooltip-bubble]");
    const trigger = tooltip.firstElementChild;
    if (!bubble || !(trigger instanceof HTMLElement) || trigger === bubble) return;

    const enhanced = typeof bubble.showPopover === "function";
    if (enhanced) bubble.setAttribute("popover", "manual");

    let hovered = false;
    const isActive = () => hovered || tooltip.contains(document.activeElement);
    const update = () => {
      if (!enhanced) return;
      if (isActive() && !tooltip.hasAttribute("data-tooltip-dismissed")) {
        if (!bubble.matches(":popover-open")) {
          bubble.showPopover();
          opened.set(trigger, bubble);
          anchorObserver.observe(trigger);
        }
        positionTooltip(trigger, bubble);
      } else if (opened.delete(trigger)) {
        anchorObserver.unobserve(trigger);
        bubble.hidePopover();
        bubble.removeAttribute("data-tooltip-anchor-hidden");
      }
    };

    const activate = () => {
      tooltip.removeAttribute("data-tooltip-dismissed");
      update();
    };
    tooltip.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "touch") return;
      hovered = true;
      activate();
    });
    tooltip.addEventListener("pointerleave", () => {
      hovered = false;
      update();
    });
    tooltip.addEventListener("focusin", activate);
    tooltip.addEventListener("focusout", () => queueMicrotask(update));
    if (enhanced && trigger.hasAttribute("data-tooltip-inline-trigger")) {
      trigger.addEventListener("click", (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        trigger.focus({ preventScroll: true });
        activate();
      });
    }
    dismiss.add(() => {
      if (!isActive()) return;
      tooltip.setAttribute("data-tooltip-dismissed", "");
      update();
    });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") dismiss.forEach((close) => close());
  });
  window.addEventListener("resize", schedulePosition);
  window.addEventListener("scroll", schedulePosition, { capture: true, passive: true });
  window.visualViewport?.addEventListener("resize", schedulePosition);
  window.visualViewport?.addEventListener("scroll", schedulePosition);
};
