type SwipeOptions = {
  shell: HTMLElement;
  stage: HTMLElement;
  panels: HTMLElement[];
  getActivePanel: () => HTMLElement;
  canStart: (target: Element) => boolean;
  onCommit: (panel: HTMLElement) => void;
};

type SwipePreview = {
  active: HTMLElement;
  next: HTMLElement;
  indicator?: HTMLAnchorElement;
  direction: number;
  width: number;
  media: HTMLElement[];
  animations: Animation[];
  previousAriaHidden: string | null;
  previousInert: boolean;
  distance: number;
};

const activationDistance = 12;
const horizontalRatio = 1.25;
const settleEasing = "cubic-bezier(0.2, 0.65, 0.3, 1)";
const paddingEdges = ["block-start", "block-end", "inline-start", "inline-end"];

export const initializePanelSwipe = ({ shell, stage, panels, getActivePanel, canStart, onCommit }: SwipeOptions) => {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const commandBar = shell.querySelector<HTMLElement>(".command-bar");
  const indicators = Array.from(commandBar?.querySelectorAll<HTMLAnchorElement>("[data-panel-target]") ?? []);
  let start: { x: number; y: number; id: number } | null = null;
  let lastX = 0;
  let lastTime = 0;
  let velocity = 0;
  let preview: SwipePreview | null = null;
  let settling = false;

  const reset = () => {
    const current = preview;
    preview = null;
    start = null;
    settling = false;
    if (!current) return;

    current.animations.forEach((animation) => animation.cancel());
    current.indicator?.classList.remove("is-swipe-target");
    current.indicator?.style.removeProperty("--command-swipe-progress");
    current.indicator?.style.removeProperty("--command-swipe-duration");
    const committed = current.next === getActivePanel();
    current.active.classList.remove("is-panel-swipe-source");
    current.next.classList.remove("is-panel-swipe-preview");
    for (const panel of [current.active, current.next]) {
      for (const edge of paddingEdges) panel.style.removeProperty(`--panel-swipe-padding-${edge}`);
    }
    current.next.hidden = !committed;
    current.next.inert = committed ? false : current.previousInert;
    if (current.previousAriaHidden === null) current.next.removeAttribute("aria-hidden");
    else current.next.setAttribute("aria-hidden", current.previousAriaHidden);

    for (const layer of current.media) {
      layer.removeAttribute("data-panel-swipe-fixed-media");
      layer.style.removeProperty("--panel-swipe-media-left");
      layer.style.removeProperty("--panel-swipe-media-top");
      layer.style.removeProperty("--panel-swipe-media-width");
      layer.style.removeProperty("--panel-swipe-media-height");
      layer.style.removeProperty("--panel-swipe-media-clip");
    }
    stage.classList.remove("is-panel-swiping");
    stage.style.removeProperty("--panel-swipe-offset");
    stage.style.removeProperty("--panel-swipe-progress");
    stage.style.removeProperty("--panel-swipe-duration");
    stage.style.removeProperty("--panel-swipe-travel");
    stage.style.removeProperty("--panel-swipe-preview-top");
    stage.style.removeProperty("--panel-swipe-preview-height");
  };

  const setDistance = (current: SwipePreview, distance: number) => {
    current.distance = distance;
    if (reducedMotion.matches) return;
    const progress = distance / current.width;
    stage.style.setProperty("--panel-swipe-offset", `${-current.direction * distance}px`);
    stage.style.setProperty("--panel-swipe-progress", String(progress));
    current.indicator?.style.setProperty("--command-swipe-progress", `${progress * 100}%`);
  };

  const openPreview = (direction: number) => {
    const active = getActivePanel();
    const next = panels[panels.indexOf(active) + direction];
    const width = stage.clientWidth;
    if (!next || width === 0) return;

    // Lay out the preview where the destination will sit with the document at the top.
    const stageTop = stage.getBoundingClientRect().top + window.scrollY;
    const shellStyle = getComputedStyle(shell);
    const barInFlow = commandBar && getComputedStyle(commandBar).position !== "fixed";
    const bottomSpace = parseFloat(shellStyle.paddingBottom) + parseFloat(shellStyle.rowGap) +
      (barInFlow ? commandBar.offsetHeight : 0);
    const height = Math.max(0, window.innerHeight - stageTop - bottomSpace);
    stage.style.setProperty("--panel-swipe-preview-top", `${window.scrollY}px`);
    stage.style.setProperty("--panel-swipe-preview-height", `${height}px`);
    stage.style.setProperty("--panel-swipe-travel", `${direction * 20}px`);

    const current: SwipePreview = {
      active,
      next,
      direction,
      width,
      indicator: indicators.find((link) => link.dataset.panelTarget === next.id),
      previousAriaHidden: next.getAttribute("aria-hidden"),
      previousInert: next.inert,
      media: [],
      animations: [],
      distance: 0,
    };

    next.inert = true;
    next.setAttribute("aria-hidden", "true");
    next.classList.add("is-panel-swipe-preview");
    next.hidden = false;

    // A translated panel becomes the containing block of fixed media. Snapshot
    // each layer in panel coordinates before translating either panel.
    const media = [active, next].flatMap((panel) => {
      const style = getComputedStyle(panel);
      for (const edge of paddingEdges) {
        panel.style.setProperty(`--panel-swipe-padding-${edge}`, style.getPropertyValue(`padding-${edge}`));
      }
      const panelRect = panel.getBoundingClientRect();
      return Array.from(panel.querySelectorAll<HTMLElement>(":scope > [data-panel-background]"))
        .filter((layer) => getComputedStyle(layer).position === "fixed")
        .map((layer) => ({ layer, panelRect, rect: layer.getBoundingClientRect() }));
    });
    for (const { layer, panelRect, rect } of media) {
      layer.setAttribute("data-panel-swipe-fixed-media", "");
      layer.style.setProperty("--panel-swipe-media-left", `${rect.left - panelRect.left}px`);
      layer.style.setProperty("--panel-swipe-media-top", `${rect.top - panelRect.top}px`);
      layer.style.setProperty("--panel-swipe-media-width", `${rect.width}px`);
      layer.style.setProperty("--panel-swipe-media-height", `${rect.height}px`);
      const clipping = [panelRect.top - rect.top, rect.right - panelRect.right, rect.bottom - panelRect.bottom, panelRect.left - rect.left];
      layer.style.setProperty("--panel-swipe-media-clip", `inset(${clipping.map((edge) => `${Math.max(0, edge)}px`).join(" ")})`);
      current.media.push(layer);
    }

    current.indicator?.classList.add("is-swipe-target");
    active.classList.add("is-panel-swipe-source");
    setDistance(current, 0);
    stage.classList.add("is-panel-swiping");
    preview = current;
  };

  const update = (x: number, y: number) => {
    const direction = x < 0 ? 1 : -1;
    const distance = Math.max(0, Math.abs(x) - activationDistance);
    const horizontal = distance > 0 && Math.abs(x) >= Math.abs(y) * horizontalRatio;
    if (preview && preview.direction !== direction && horizontal) {
      const origin = start;
      reset();
      start = origin;
    }
    if (!preview && horizontal) openPreview(direction);
    if (preview) setDistance(preview, preview.direction === direction ? Math.min(preview.width, distance) : 0);
  };

  const settle = (current: SwipePreview, complete: boolean) => {
    const destination = complete ? current.width : 0;
    const remaining = Math.abs(destination - current.distance);
    const finish = () => {
      if (preview !== current) return;
      if (complete) onCommit(current.next);
      reset();
    };

    if (reducedMotion.matches || remaining < 1) {
      finish();
      return;
    }

    settling = true;
    const duration = Math.round(Math.max(65, 280 * Math.sqrt(remaining / current.width) / (1 + Math.abs(velocity) * 0.25)));
    const cardFrame = (panel: HTMLElement) => {
      const { translate, scale, paddingBlockStart, paddingBlockEnd, paddingInlineStart, paddingInlineEnd } = getComputedStyle(panel);
      return { translate, scale, paddingBlockStart, paddingBlockEnd, paddingInlineStart, paddingInlineEnd };
    };
    const cards = [current.active, current.next].map((panel) => ({ panel, from: cardFrame(panel) }));
    // Keep the final positions in CSS while the animations are removed.
    stage.style.setProperty("--panel-swipe-duration", `${duration}ms`);
    current.indicator?.style.setProperty("--command-swipe-duration", `${duration}ms`);
    setDistance(current, destination);
    current.animations = cards.map(({ panel, from }) =>
      panel.animate([from, cardFrame(panel)], { duration, easing: settleEasing }),
    );
    void Promise.all(current.animations.map((animation) => animation.finished)).then(finish, () => {
      if (preview === current) reset();
    });
  };

  stage.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1) {
      reset();
      return;
    }
    if (settling) return;
    reset();
    if (!(event.target instanceof Element) || !canStart(event.target)) return;
    const touch = event.touches[0];
    start = { x: touch.clientX, y: touch.clientY, id: touch.identifier };
    lastX = touch.clientX;
    lastTime = event.timeStamp;
    velocity = 0;
  }, { passive: true });

  stage.addEventListener("touchmove", (event) => {
    if (!start || settling) return;
    if (event.touches.length !== 1) {
      reset();
      return;
    }
    const touch = Array.from(event.touches).find(({ identifier }) => identifier === start?.id);
    if (!touch) return;
    const x = touch.clientX - start.x;
    const y = touch.clientY - start.y;
    if (!preview && Math.abs(y) > activationDistance && Math.abs(y) > Math.abs(x)) {
      reset();
      return;
    }
    const elapsed = event.timeStamp - lastTime;
    if (elapsed > 0) velocity = (touch.clientX - lastX) / elapsed;
    lastX = touch.clientX;
    lastTime = event.timeStamp;
    update(x, y);
  }, { passive: true });

  stage.addEventListener("touchend", (event) => {
    if (!start || settling) return;
    const touch = Array.from(event.changedTouches).find(({ identifier }) => identifier === start?.id);
    if (!touch) return;
    const x = touch.clientX - start.x;
    const y = touch.clientY - start.y;
    update(x, y);
    start = null;
    if (!preview) return;
    if (event.timeStamp - lastTime > 100) velocity = 0;
    const forwardVelocity = -preview.direction * velocity;
    settle(preview, preview.distance >= preview.width * 0.25 || (preview.distance >= 18 && forwardVelocity > 0.45));
  }, { passive: true });

  stage.addEventListener("touchcancel", reset);
  window.addEventListener("resize", reset);
  reducedMotion.addEventListener("change", reset);
  return reset;
};
