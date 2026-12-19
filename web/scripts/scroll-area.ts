const scrollThreshold = 1;

type ScrollAreaState = {
  root: HTMLElement;
  viewport: HTMLElement;
  resizeObserver: ResizeObserver;
  mutationObserver: MutationObserver;
  update: () => void;
};

const scrollAreas = new WeakMap<HTMLElement, ScrollAreaState>();

const updateScrollArea = (root: HTMLElement, viewport: HTMLElement, startAtEnd: boolean) => {
  const vertical = root.dataset.axis === "vertical";
  const scrollSize = vertical ? viewport.scrollHeight : viewport.scrollWidth;
  const clientSize = vertical ? viewport.clientHeight : viewport.clientWidth;
  const maximumScroll = Math.max(0, scrollSize - clientSize);
  const hasOverflow = clientSize > 0 && maximumScroll > scrollThreshold;
  if (hasOverflow && startAtEnd) {
    viewport.scrollTo(vertical
      ? { top: maximumScroll, behavior: "instant" }
      : { left: maximumScroll, behavior: "instant" });
  }
  const position = vertical ? viewport.scrollTop : viewport.scrollLeft;

  root.toggleAttribute("data-scrollable", hasOverflow);
  root.toggleAttribute(
    "data-scroll-start",
    hasOverflow && position > scrollThreshold,
  );
  root.toggleAttribute(
    "data-scroll-end",
    hasOverflow && position < maximumScroll - scrollThreshold,
  );
  return hasOverflow;
};

const connectScrollArea = (root: HTMLElement) => {
  if (scrollAreas.has(root)) return;

  const viewport = root.querySelector<HTMLElement>(
    ":scope > [data-scroll-area-viewport]",
  );
  if (!viewport) return;

  const startsAtEnd = root.dataset.scrollInitial === "end";
  let needsInitialPosition = startsAtEnd;
  const controls = root.querySelectorAll<HTMLButtonElement>(":scope > [data-scroll-step]");
  const update = () => {
    const hasOverflow = updateScrollArea(root, viewport, needsInitialPosition);
    needsInitialPosition = startsAtEnd && !hasOverflow;
    controls.forEach((control) => {
      const edge = control.dataset.scrollStep === "previous" ? "start" : "end";
      control.setAttribute("aria-disabled", String(!root.hasAttribute(`data-scroll-${edge}`)));
    });
  };
  const resizeObserver = new ResizeObserver(update);
  const mutationObserver = new MutationObserver(update);

  controls.forEach((control) => {
    control.onclick = () => {
      if (control.getAttribute("aria-disabled") === "true") return;
      const direction = control.dataset.scrollStep === "previous" ? -1 : 1;
      const step = viewport.firstElementChild?.firstElementChild?.getBoundingClientRect().width
        || viewport.clientWidth;
      viewport.scrollBy({ left: direction * step });
    };
  });

  viewport.addEventListener("scroll", update, { passive: true });
  resizeObserver.observe(viewport);
  if (viewport.firstElementChild)
    resizeObserver.observe(viewport.firstElementChild);
  mutationObserver.observe(viewport, {
    attributes: true,
    attributeFilter: ["class", "hidden", "style"],
    childList: true,
    subtree: true,
    characterData: true,
  });

  scrollAreas.set(root, {
    root,
    viewport,
    resizeObserver,
    mutationObserver,
    update,
  });
  window.requestAnimationFrame(update);
};

const disconnectScrollArea = (root: HTMLElement) => {
  const state = scrollAreas.get(root);
  if (!state) return;

  state.viewport.removeEventListener("scroll", state.update);
  root.querySelectorAll<HTMLButtonElement>(":scope > [data-scroll-step]").forEach((control) => {
    control.onclick = null;
  });
  state.resizeObserver.disconnect();
  state.mutationObserver.disconnect();
  scrollAreas.delete(root);
};

const findScrollAreas = (node: Node) => {
  if (!(node instanceof HTMLElement)) return [];

  const roots = Array.from(
    node.querySelectorAll<HTMLElement>("[data-scroll-area]"),
  );
  if (node.matches("[data-scroll-area]")) roots.unshift(node);
  return roots;
};

export const initializeScrollAreas = () => {
  document
    .querySelectorAll<HTMLElement>("[data-scroll-area]")
    .forEach(connectScrollArea);

  const documentObserver = new MutationObserver((records) => {
    records.forEach((record) => {
      if (record.type === "attributes") {
        findScrollAreas(record.target).forEach((root) => {
          const state = scrollAreas.get(root);
          if (state) window.requestAnimationFrame(state.update);
        });
        return;
      }

      record.removedNodes.forEach((node) =>
        findScrollAreas(node).forEach(disconnectScrollArea),
      );
      record.addedNodes.forEach((node) =>
        findScrollAreas(node).forEach(connectScrollArea),
      );
    });
  });

  documentObserver.observe(document.body, {
    attributes: true,
    attributeFilter: ["hidden"],
    childList: true,
    subtree: true,
  });
};
