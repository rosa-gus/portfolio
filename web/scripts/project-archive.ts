import EmblaCarousel, { type EmblaCarouselType } from "embla-carousel";
import { migrateStorageValue, storageKey } from "./storage";
import { restoreArchivePositions, resolveArchiveCollisions, type ArchiveBounds, type ArchiveRect } from "./archive-layout";
import { initializeArchiveComplaints } from "./archive-complaints";

type ItemPosition = { x: number; y: number };
type ArchiveItem = HTMLButtonElement | HTMLAnchorElement;
type SurfaceDrag = {
  source: ArchiveItem;
  pointerId: number;
  startX: number;
  startY: number;
  initial: ItemPosition;
  items: ArchiveItem[];
  origins: ArchiveRect[];
  bounds: ArchiveBounds;
  snapshot: Map<ArchiveItem, ItemPosition>;
  pushed: Set<ArchiveItem>;
  scroll: ItemPosition;
  zIndex: string;
  moved: boolean;
  readerPreview?: HTMLElement;
};
type ReaderDrag = { pointerId: number; startX: number; startY: number; y: number; preview?: HTMLElement };

const containsPoint = (element: HTMLElement, x: number, y: number) => {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return x >= left && x < right && y >= top && y < bottom;
};

export const initializeProjectArchive = () => {
  const archive = document.querySelector<HTMLElement>("[data-project-archive]");
  const floating = archive?.querySelector<HTMLElement>("[data-archive-floating]");
  const surface = archive?.querySelector<HTMLElement>("[data-archive-surface]");
  const viewport = surface?.closest<HTMLElement>("[data-scroll-area-viewport]");
  const caseArea = archive?.querySelector<HTMLElement>(".project-archive__cases");
  const reader = caseArea?.querySelector<HTMLElement>("[data-archive-reader]");
  const readerStatus = reader?.querySelector<HTMLElement>("[data-archive-reader-status]");
  const readerCartridge = reader?.querySelector<HTMLElement>("[data-archive-reader-cartridge]");
  const readerEmpty = caseArea?.querySelector<HTMLElement>("[data-archive-reader-empty]");
  const dismiss = archive?.querySelector<HTMLButtonElement>("[data-archive-dismiss]");
  const reset = archive?.querySelector<HTMLButtonElement>("[data-archive-reset]");
  const closeButton = floating?.querySelector<HTMLButtonElement>("[data-archive-close]");
  const title = floating?.querySelector<HTMLElement>("[data-archive-divider-title]");
  const count = floating?.querySelector<HTMLElement>("[data-archive-floating-count]");
  const announcement = archive?.querySelector<HTMLElement>("[data-archive-announcement]");
  if (!archive || !floating || !surface || !viewport || !caseArea || !dismiss || !reset || !closeButton || !title || !count) {
    return { close: (_restoreFocus = true, _immediate = false) => {}, onShow: () => {} };
  }

  const cases = Array.from(archive.querySelectorAll<HTMLElement>("[data-archive-case]"));
  const items = Array.from(surface.querySelectorAll<ArchiveItem>("[data-archive-item]"));
  const panel = archive.closest<HTMLElement>(".projects-panel");
  const initialCase = cases.find((card) => card.classList.contains("is-current"));
  const groups = Array.from(floating.querySelectorAll<HTMLElement>("[data-archive-files]"));
  const previousFile = floating.querySelector<HTMLButtonElement>("[data-archive-files-prev]");
  const nextFile = floating.querySelector<HTMLButtonElement>("[data-archive-files-next]");
  const filePosition = floating.querySelector<HTMLElement>("[data-archive-files-position]");
  const resetArchiveCarousels = new Map<string, () => void>();
  const fileCarousels = new Map<HTMLElement, EmblaCarouselType>();
  const positions = new Map<ArchiveItem, ItemPosition>();
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const desktop = window.matchMedia("(min-width: 901px)");
  const canDrag = window.matchMedia("(min-width: 901px) and (pointer: fine)");
  const complaints = initializeArchiveComplaints(surface, viewport, items, canDrag, (item) => returnItemToOrigin(item as ArchiveItem));
  let activeFolder: HTMLButtonElement | null = null;
  let activeGroup: HTMLElement | null = null;
  let drag: SurfaceDrag | null = null;
  let suppressedClick: ArchiveItem | null = null;
  let closing = false;
  let closeTimer = 0;
  let openFrame = 0;
  let synchronizingCarousel = false;
  let itemOrder = 0;
  let dragFrame = 0;
  let pendingMove: ItemPosition | null = null;
  let readerProject = initialCase?.dataset.archiveCase;
  let readerDrag: ReaderDrag | undefined;
  let readerScrollFrame = 0;
  let readerAnimation: Animation | undefined;
  let readerFlight: HTMLElement | undefined;

  const setReaderState = (state: "idle" | "ready" | "targeted" | "loaded" | "ejecting") => {
    if (!reader || !readerStatus || reader.dataset.state === state) return;
    reader.dataset.state = state;
    readerStatus.textContent = state === "ejecting" ? "Solte na grade para retirar" :
      state === "ready" || state === "targeted" ? "Solte para consultar" : "";
  };

  const cancelReaderDrag = () => {
    if (!readerDrag) return;
    const { pointerId, preview } = readerDrag;
    readerDrag = undefined;
    window.cancelAnimationFrame(readerScrollFrame);
    readerScrollFrame = 0;
    preview?.remove();
    if (readerCartridge?.hasPointerCapture(pointerId)) readerCartridge.releasePointerCapture(pointerId);
    setReaderState("loaded");
  };

  const scrollReaderTowardGrid = () => {
    readerScrollFrame = 0;
    if (!readerDrag?.preview || desktop.matches || readerDrag.y >= 80) return;
    const scrollable = panel && getComputedStyle(panel).overflowY === "auto" ? panel : document.scrollingElement;
    if (!scrollable || scrollable.scrollTop <= 0) return;
    scrollable.scrollTop -= Math.min(16, Math.max(2, (80 - readerDrag.y) / 4));
    readerScrollFrame = window.requestAnimationFrame(scrollReaderTowardGrid);
  };

  const copyReaderCartridge = (cartridge: HTMLElement) => {
    const copy = cartridge.cloneNode(true) as HTMLElement;
    copy.classList.add("archive-reader__cartridge--moving");
    copy.removeAttribute("data-archive-reader-cartridge");
    copy.setAttribute("aria-hidden", "true");
    document.body.appendChild(copy);
    return copy;
  };

  const stopReaderAnimation = () => {
    readerAnimation?.cancel();
    readerAnimation = undefined;
    readerFlight?.remove();
    readerFlight = undefined;
    readerCartridge?.style.removeProperty("visibility");
  };

  const seatReaderCartridge = (duration: number) => {
    readerAnimation = readerCartridge?.animate(
      [{ transform: "translateY(-0.625rem)" }, { transform: "translateY(0)" }],
      { duration, easing: "ease-out" },
    );
  };

  const loadReader = (project: HTMLElement, animate: boolean, from?: DOMRect) => {
    const slug = project.dataset.archiveCase;
    if (!readerCartridge || !slug || readerProject === slug) return;

    cancelDrag();
    cancelReaderDrag();
    stopReaderAnimation();
    readerProject = slug;
    for (const item of items) item.toggleAttribute("data-archive-in-reader", item.dataset.archiveProject === slug);
    constrainItems();
    const preview = project.querySelector<HTMLTemplateElement>("[data-archive-reader-preview]");
    readerCartridge.replaceChildren();
    if (preview) readerCartridge.appendChild(preview.content.cloneNode(true));
    readerCartridge.hidden = false;
    if (readerEmpty) readerEmpty.hidden = true;
    setReaderState("loaded");
    if (!animate || reducedMotion.matches) return;
    if (!from) {
      seatReaderCartridge(180);
      return;
    }

    const target = readerCartridge.getBoundingClientRect();
    const slot = readerCartridge.parentElement?.getBoundingClientRect();
    if (!slot || !target.width || !target.height) return;
    const top = slot.bottom - target.height;
    const flight = copyReaderCartridge(readerCartridge);
    flight.style.left = `${target.left}px`;
    flight.style.top = `${top}px`;
    readerCartridge.style.visibility = "hidden";
    readerFlight = flight;

    const animation = flight.animate(
      [
        { transform: `translate(${from.left - target.left}px, ${from.top - top}px) scale(${from.width / target.width}, ${from.height / target.height})` },
        { transform: "none" },
      ],
      { duration: 125, easing: "ease-out" },
    );
    readerAnimation = animation;
    animation.onfinish = () => {
      if (readerAnimation !== animation) return;
      stopReaderAnimation();
      seatReaderCartridge(95);
    };
  };

  const updateReaderPreview = (activeDrag: SurfaceDrag, x: number, y: number) => {
    let preview = activeDrag.readerPreview;
    if (!preview) {
      preview = document.createElement("div");
      preview.className = "archive-reader__drag-preview";
      preview.setAttribute("aria-hidden", "true");
      const parts = activeDrag.source.querySelectorAll(".project-archive__item-icon, .project-archive__item-title");
      preview.append(...Array.from(parts, (part) => part.cloneNode(true)));
      document.body.appendChild(preview);
      activeDrag.readerPreview = preview;
    }
    preview.style.transform = `translate3d(${x + 12}px, ${y - 22}px, 0)`;
  };

  const setItemPosition = (item: ArchiveItem, position: ItemPosition) => {
    positions.set(item, position);
    item.style.setProperty("--item-x", `${position.x}px`);
    item.style.setProperty("--item-y", `${position.y}px`);
  };

  const visibleItems = () => items.filter((item) => !item.hasAttribute("data-archive-in-reader"));

  const itemOrigins = (layoutItems: ArchiveItem[]): ArchiveRect[] => layoutItems.map((item, id) => ({
    id,
    x: item.offsetLeft,
    y: item.offsetTop,
    width: item.offsetWidth,
    height: item.offsetHeight,
  }));

  const returnItemToOrigin = (item: ArchiveItem) => {
    const current = positions.get(item);
    if (drag || item.hasAttribute("data-archive-in-reader") || surface.inert || surface.closest("[hidden]") || document.querySelector("dialog[open]") || !canDrag.matches || !current || Math.hypot(current.x, current.y) < 0.5) return false;
    const layoutItems = visibleItems();
    const origins = itemOrigins(layoutItems);
    const id = layoutItems.indexOf(item);
    const rects = origins.map((origin) => {
      const position = positions.get(layoutItems[origin.id]) ?? { x: 0, y: 0 };
      return { ...origin, x: origin.x + position.x, y: origin.y + position.y };
    });
    rects[id] = { ...origins[id] };
    const layout = resolveArchiveCollisions(rects, id, { width: viewport.clientWidth, height: Math.max(viewport.clientHeight, surface.offsetHeight), inset: 8 }, true);
    if (!layout) return false;
    for (const rect of layout) setItemPosition(layoutItems[rect.id], { x: rect.x - origins[rect.id].x, y: rect.y - origins[rect.id].y });
    item.style.removeProperty("z-index");
    updateResetVisibility();
    saveArchiveState();
    return true;
  };

  const clearPendingMove = () => {
    window.cancelAnimationFrame(dragFrame);
    dragFrame = 0;
    pendingMove = null;
  };

  const moveDraggedItem = (clientX: number, clientY: number, settle = false) => {
    if (!drag || !canDrag.matches) return;
    const dx = clientX - drag.startX;
    const dy = clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    if (!drag.moved) drag.source.style.zIndex = String(++itemOrder);
    drag.moved = true;
    drag.source.classList.add("is-dragging");
    if (reader && drag.source.dataset.archiveProject) {
      const overReader = containsPoint(reader, clientX, clientY) ||
        Boolean(readerEmpty && !readerEmpty.hidden && containsPoint(readerEmpty, clientX, clientY));
      setReaderState(overReader ? "targeted" : "ready");
      if (overReader || !containsPoint(viewport, clientX, clientY)) {
        if (!settle) updateReaderPreview(drag, clientX, clientY);
        return overReader ? "reader" : "outside";
      }
      drag.readerPreview?.remove();
      drag.readerPreview = undefined;
    }
    const layoutItems = drag.items;
    const sourceId = layoutItems.indexOf(drag.source);
    const origin = drag.origins[sourceId];
    const x = Math.max(viewport.scrollLeft + 8, Math.min(
      drag.bounds.width - origin.width - 8,
      viewport.scrollLeft + viewport.clientWidth - origin.width - 8,
      origin.x + drag.initial.x + dx + viewport.scrollLeft - drag.scroll.x,
    ));
    const y = Math.max(viewport.scrollTop + 8, Math.min(
      drag.bounds.height - origin.height - 8,
      viewport.scrollTop + viewport.clientHeight - origin.height - 8,
      origin.y + drag.initial.y + dy + viewport.scrollTop - drag.scroll.y,
    ));
    const rects = drag.origins.map((rect) => {
      const position = positions.get(layoutItems[rect.id]) ?? { x: 0, y: 0 };
      return { ...rect, x: rect.x + position.x, y: rect.y + position.y };
    });
    rects[sourceId] = { ...origin, x, y };
    const layout = resolveArchiveCollisions(rects, sourceId, drag.bounds, settle);
    // If the container is completely packed, keep the last arrangement instead
    // of pushing a neighbour outside the archive or hiding it under another item.
    if (!layout) {
      if (settle) {
        drag.snapshot.forEach((position, item) => setItemPosition(item, position));
        drag.pushed.clear();
        updateResetVisibility();
      }
      return;
    }
    for (const rect of layout) {
      const item = layoutItems[rect.id];
      const position = { x: rect.x - drag.origins[rect.id].x, y: rect.y - drag.origins[rect.id].y };
      const previous = positions.get(item) ?? { x: 0, y: 0 };
      const before = drag.snapshot.get(item) ?? { x: 0, y: 0 };
      if (item !== drag.source && Math.hypot(position.x - before.x, position.y - before.y) >= 3) drag.pushed.add(item);
      if (Math.abs(previous.x - position.x) > 0.01 || Math.abs(previous.y - position.y) > 0.01) setItemPosition(item, position);
    }
    updateResetVisibility();
  };

  const updateResetVisibility = () => {
    reset.hidden = !desktop.matches || !Array.from(positions.values()).some(
      ({ x, y }) => Math.abs(x) > 0.5 || Math.abs(y) > 0.5,
    );
  };

  const legacyStateKey = `document-archive:${window.location.pathname}`;
  const stateKey = storageKey(legacyStateKey);
  const itemKey = (item: ArchiveItem) => item.dataset.archiveId ?? legacyItemKey(item);
  const legacyItemKey = (item: ArchiveItem) => {
    if (item.dataset.archiveFolder) return `folder:${item.dataset.archiveFolder}`;
    if (item.dataset.archiveProject) return `project:${item.dataset.archiveProject}`;
    if (item.dataset.documentNoteTrigger) return `note:${item.dataset.documentNoteTrigger}`;
    if (item.dataset.archiveArticle) return `article:${item.dataset.archiveArticle}`;
    if (item.dataset.popupTrigger) return `popup:${item.dataset.popupTrigger}`;
    return item instanceof HTMLAnchorElement ? `link:${item.href}` : "";
  };
  const saveArchiveState = () => {
    try {
      sessionStorage.setItem(stateKey, JSON.stringify({
        version: 2,
        items: Object.fromEntries(items.map((item) => [itemKey(item), positions.get(item) ?? { x: 0, y: 0 }])),
        selected: readerProject ?? null,
        surfaceScroll: viewport.scrollTop,
        panelScroll: panel?.scrollTop ?? 0,
        pageScroll: window.scrollY,
      }));
    } catch {
      // Reading and navigation remain available when browser storage is disabled.
    }
  };

  const setHighlightedProject = (selected?: HTMLElement) => {
    const slug = selected?.dataset.archiveCase;
    cases.forEach((card) => card.classList.toggle("is-current", card === selected));
    floating.querySelectorAll<HTMLButtonElement>("[data-archive-file]").forEach((button) => {
      button.setAttribute("aria-current", String(button.dataset.archiveFile === slug));
    });
    items.forEach((item) => {
      if (item.dataset.archiveProject) item.setAttribute("aria-current", String(item.dataset.archiveProject === slug));
    });
  };

  const clearReader = () => {
    if (!readerProject || !readerCartridge || !readerEmpty) return;
    cancelDrag();
    cancelReaderDrag();
    stopReaderAnimation();
    readerProject = undefined;
    setHighlightedProject();
    for (const item of items) item.removeAttribute("data-archive-in-reader");
    readerCartridge.hidden = true;
    readerCartridge.replaceChildren();
    readerEmpty.hidden = false;
    setReaderState("idle");
    constrainItems();
    return true;
  };

  const ejectProject = (preview: HTMLElement) => {
    const returnedItem = items.find((item) => item.dataset.archiveProject === readerProject);
    const collection = returnedItem ? undefined : groups.find((group) =>
      Array.from(group.querySelectorAll<HTMLElement>("[data-archive-file]"))
        .some((file) => file.dataset.archiveFile === readerProject),
    );
    const destination = returnedItem ?? items.find((item) => collection && item.dataset.archiveFolder === collection.dataset.archiveFiles);
    const from = preview.getBoundingClientRect();
    const previous = new Map(reducedMotion.matches ? [] : visibleItems().map((item) => [item, item.getBoundingClientRect()] as const));

    surface.classList.add("is-returning-project");
    const ejected = clearReader();
    const icon = destination?.querySelector<HTMLElement>(".project-archive__item-icon");
    const target = icon?.getBoundingClientRect();
    for (const [item, before] of previous) {
      const after = item.getBoundingClientRect();
      const x = before.left - after.left;
      const y = before.top - after.top;
      if (x || y) item.animate([{ translate: `${x}px ${y}px` }, { translate: "0px 0px" }], { duration: 240, easing: "ease-out" });
    }
    surface.classList.remove("is-returning-project");
    if (!ejected) {
      preview.remove();
      return;
    }

    if (!reducedMotion.matches && target?.width && target.height && from.width && from.height) {
      const duration = 240;
      const scale = returnedItem ? 1 : 0.4;
      const width = target.width * scale;
      const height = target.height * scale;
      const left = target.left + (target.width - width) / 2;
      const top = target.top + (target.height - height) / 2;
      const end = `scale(${width / from.width}, ${height / from.height})`;
      preview.style.left = `${left}px`;
      preview.style.top = `${top}px`;
      preview.style.transform = end;
      returnedItem?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.8 }, { opacity: 1 }], { duration });
      const animation = preview.animate([
        { transform: `translate(${from.left - left}px, ${from.top - top}px)`, opacity: 1 },
        { transform: end, opacity: 1, offset: 0.84 },
        { transform: end, opacity: 0 },
      ], { duration, easing: "ease-out" });
      readerFlight = preview;
      readerAnimation = animation;
      animation.onfinish = () => { if (readerAnimation === animation) stopReaderAnimation(); };
    } else {
      preview.remove();
    }
    if (announcement) announcement.textContent = "Projeto devolvido ao acervo.";
    saveArchiveState();
  };

  const selectProject = (slug: string, restart = false) => {
    const selected = cases.find((card) => card.dataset.archiveCase === slug);
    if (!selected) return;
    const changed = !selected.classList.contains("is-current");
    setHighlightedProject(selected);
    initializeArchiveCarousel(selected);
    if (changed || restart) resetArchiveCarousels.get(slug)?.();
    if (changed && announcement) announcement.textContent = `${selected.querySelector("h2")?.textContent ?? "Projeto"} em destaque.`;
    if (!restart && readerProject !== slug) {
      loadReader(selected, false);
      if (!archive.closest("[hidden]")) saveArchiveState();
    }
    return selected;
  };

  const consultProject = (slug: string, from?: DOMRect) => {
    if (readerProject === slug) return;
    const selected = selectProject(slug, true);
    if (!selected) return;
    loadReader(selected, true, from);
    saveArchiveState();
    return selected;
  };

  const updateFileShadows = () => {
    if (!activeGroup) return;
    const carousel = fileCarousels.get(activeGroup);
    if (!carousel) return;
    const hasOverflow = carousel.scrollSnapList().length > 1;
    const progress = carousel.scrollProgress();
    activeGroup.toggleAttribute("data-scrollable", hasOverflow);
    activeGroup.toggleAttribute("data-scroll-start", hasOverflow && progress > 0.001);
    activeGroup.toggleAttribute("data-scroll-end", hasOverflow && progress < 0.999);
  };

  const updateFileNavigation = () => {
    if (!activeGroup) return;
    const carousel = fileCarousels.get(activeGroup);
    if (!carousel) return;
    updateFileShadows();
    if (previousFile) previousFile.disabled = !carousel.canScrollPrev();
    if (nextFile) nextFile.disabled = !carousel.canScrollNext();
    if (filePosition) {
      const total = carousel.slideNodes().length;
      const visible = carousel.slidesInView();
      const first = (visible[0] ?? carousel.selectedScrollSnap()) + 1;
      const last = (visible.at(-1) ?? carousel.selectedScrollSnap()) + 1;
      const range = first === last ? first : `${first}–${last}`;
      filePosition.textContent = `${range} de ${total}`;
    }
  };

  const initializeFileCarousel = (group: HTMLElement) => {
    let carousel = fileCarousels.get(group);
    if (carousel) {
      carousel.reInit({ duration: reducedMotion.matches ? 0 : 24 });
    } else {
      const viewport = group.querySelector<HTMLElement>(".project-archive__floating-files-viewport");
      if (!viewport) return;
      carousel = EmblaCarousel(viewport, {
        align: "start",
        containScroll: "trimSnaps",
        direction: "ltr",
        duration: reducedMotion.matches ? 0 : 24,
        loop: false,
        watchFocus: true,
      });
      fileCarousels.set(group, carousel);
      const update = () => {
        if (activeGroup === group) updateFileNavigation();
      };
      carousel.on("select", (api) => {
        if (activeGroup !== group || closing || synchronizingCarousel) return;
        const file = api.slideNodes()[api.selectedScrollSnap()]?.querySelector<HTMLElement>("[data-archive-file]");
        if (file?.dataset.archiveFile) selectProject(file.dataset.archiveFile);
        update();
      });
      carousel.on("reInit", update);
      carousel.on("slidesInView", update);
      carousel.on("scroll", () => {
        if (activeGroup !== group) return;
        updateFileShadows();
      });
      carousel.on("settle", update);
    }
    updateFileNavigation();
    return carousel;
  };

  previousFile?.addEventListener("click", () => {
    if (activeGroup) fileCarousels.get(activeGroup)?.scrollPrev();
  });
  nextFile?.addEventListener("click", () => {
    if (activeGroup) fileCarousels.get(activeGroup)?.scrollNext();
  });

  const initializeArchiveCarousel = (caseCard: HTMLElement) => {
    const slug = caseCard.dataset.archiveCase;
    const root = caseCard.querySelector<HTMLElement>("[data-archive-carousel]");
    const viewport = root?.querySelector<HTMLElement>(
      "[data-archive-carousel-viewport]",
    );
    const caption = root?.querySelector<HTMLElement>(
      "[data-archive-carousel-caption]",
    );
    const slides = Array.from(
      viewport?.querySelectorAll<HTMLElement>(
        ".project-archive__case-cover-slide",
      ) ?? [],
    );
    const previousButton = caseCard.querySelector<HTMLButtonElement>(
      "[data-archive-carousel-prev]",
    );
    const nextButton = caseCard.querySelector<HTMLButtonElement>(
      "[data-archive-carousel-next]",
    );
    if (
      !slug ||
      !viewport ||
      slides.length === 0 ||
      resetArchiveCarousels.has(slug)
    )
      return;

    const carousel = EmblaCarousel(viewport, {
      align: "start",
      containScroll: "trimSnaps",
      direction: "ltr",
      duration: reducedMotion.matches ? 0 : 24,
      loop: false,
      watchFocus: false,
    });

    const updateCarousel = () => {
      const selectedIndex = carousel.selectedScrollSnap();
      slides.forEach((slide, index) => {
        const active = index === selectedIndex;
        const image = slide.querySelector<HTMLImageElement>(
          "[data-archive-carousel-image]",
        );
        if (active && image && !image.hasAttribute("src")) {
          image.src = image.dataset.src ?? "";
        }
        slide.setAttribute("aria-hidden", String(!active));
        slide.inert = !active;
      });
      const label = slides[selectedIndex]?.dataset.archiveCarouselLabel;
      if (caption && label && caption.textContent !== label) {
        caption.textContent = label;
      }
      if (previousButton) previousButton.disabled = !carousel.canScrollPrev();
      if (nextButton) nextButton.disabled = !carousel.canScrollNext();
    };

    carousel.on("select", updateCarousel);
    carousel.on("reInit", updateCarousel);
    previousButton?.addEventListener("click", () => {
      carousel.scrollPrev();
    });
    nextButton?.addEventListener("click", () => {
      carousel.scrollNext();
    });
    resetArchiveCarousels.set(slug, () => carousel.scrollTo(0));
    updateCarousel();
  };

  const finishClose = (restoreFocus: boolean) => {
    window.clearTimeout(closeTimer);
    window.cancelAnimationFrame(openFrame);
    closeTimer = 0;
    openFrame = 0;
    const source = activeFolder;
    source?.setAttribute("aria-expanded", "false");
    floating.hidden = true;
    floating.inert = false;
    floating.classList.remove("is-open", "is-closing");
    archive.classList.remove("is-consulting");
    dismiss.hidden = true;
    surface.inert = false;
    reset.inert = false;
    activeFolder = null;
    activeGroup = null;
    closing = false;
    if (restoreFocus) source?.focus({ preventScroll: desktop.matches });
  };

  const cancelDrag = () => {
    if (!drag) return;
    clearPendingMove();
    const { source, snapshot, pointerId, zIndex, readerPreview, moved } = drag;
    snapshot.forEach((position, item) => setItemPosition(item, position));
    source.style.zIndex = zIndex;
    updateResetVisibility();
    source.classList.remove("is-dragging");
    readerPreview?.remove();
    if (moved && source.dataset.archiveProject) setReaderState(readerProject ? "loaded" : "idle");
    drag = null;
    if (source.hasPointerCapture(pointerId)) source.releasePointerCapture(pointerId);
  };

  const close = (restoreFocus = true, immediate = false) => {
    complaints.hide();
    cancelDrag();
    cancelReaderDrag();
    if (!activeFolder) return;
    if (immediate || reducedMotion.matches) {
      finishClose(restoreFocus);
      return;
    }
    if (closing) return;
    closing = true;
    floating.inert = true;
    floating.classList.add("is-closing");
    closeTimer = window.setTimeout(() => {
      floating.classList.remove("is-open");
      closeTimer = window.setTimeout(() => finishClose(restoreFocus), 240);
    }, 120);
  };

  const open = (source: HTMLButtonElement) => {
    close(false, true);
    const group = groups.find((item) => item.dataset.archiveFiles === source.dataset.archiveFolder);
    if (!group) return;
    const files = Array.from(group.querySelectorAll<HTMLButtonElement>("[data-archive-file]"));
    if (files.length === 0) return;
    const sourceRect = source.getBoundingClientRect();
    activeFolder = source;
    activeGroup = group;
    source.setAttribute("aria-expanded", "true");
    groups.forEach((item) => { item.hidden = item !== group; });
    title.textContent = source.dataset.folderLabel ?? "Coleção";
    count.textContent = `${files.length} ${files.length === 1 ? "projeto" : "projetos"}`;
    floating.setAttribute("aria-label", `Coleção ${source.dataset.folderLabel ?? ""}`);
    floating.hidden = false;
    floating.inert = false;
    archive.classList.add("is-consulting");
    dismiss.hidden = false;
    surface.inert = true;
    reset.inert = true;
    const currentSlug = cases.find((card) => card.classList.contains("is-current"))?.dataset.archiveCase;
    const selectedIndex = Math.max(0, files.findIndex((file) => file.dataset.archiveFile === currentSlug));
    const slug = files[selectedIndex]?.dataset.archiveFile;
    if (currentSlug && slug) selectProject(slug);
    synchronizingCarousel = true;
    const carousel = initializeFileCarousel(group);
    carousel?.scrollTo(selectedIndex, true);
    synchronizingCarousel = false;
    updateFileNavigation();
    const pane = floating.getBoundingClientRect();
    floating.style.transformOrigin = `${sourceRect.left + sourceRect.width / 2 - pane.left}px ${sourceRect.top + sourceRect.height / 2 - pane.top}px`;
    floating.getBoundingClientRect();
    openFrame = window.requestAnimationFrame(() => {
      openFrame = 0;
      if (activeFolder !== source || closing) return;
      floating.classList.add("is-open");
      closeButton.focus({ preventScroll: true });
    });
  };

  readerCartridge?.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary || surface.inert || drag || readerDrag || !readerProject) return;
    readerDrag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, y: event.clientY };
    readerCartridge.setPointerCapture(event.pointerId);
  });
  readerCartridge?.addEventListener("lostpointercapture", cancelReaderDrag);

  surface.addEventListener("pointerdown", (event) => {
    if (!canDrag.matches || event.pointerType === "touch" || event.button !== 0 || !event.isPrimary || activeFolder || drag || readerDrag) return;
    if (!(event.target instanceof Element)) return;
    const source = event.target.closest<ArchiveItem>("[data-archive-item]");
    if (!source || source.hasAttribute("data-archive-in-reader")) return;
    const layoutItems = visibleItems();
    drag = {
      source,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      initial: positions.get(source) ?? { x: 0, y: 0 },
      items: layoutItems,
      origins: itemOrigins(layoutItems),
      bounds: { width: viewport.clientWidth, height: Math.max(viewport.clientHeight, surface.offsetHeight), inset: 8 },
      snapshot: new Map(layoutItems.map((item) => [item, positions.get(item) ?? { x: 0, y: 0 }])),
      pushed: new Set(),
      scroll: { x: viewport.scrollLeft, y: viewport.scrollTop },
      zIndex: source.style.zIndex,
      moved: false,
    };
    source.setPointerCapture(event.pointerId);
  });

  window.addEventListener("pointermove", (event) => {
    if (readerDrag?.pointerId === event.pointerId && readerCartridge) {
      const { clientX, clientY } = event;
      if (!readerDrag.preview && Math.hypot(clientX - readerDrag.startX, clientY - readerDrag.startY) < 6) return;
      event.preventDefault();
      if (!readerDrag.preview) {
        readerDrag.preview = copyReaderCartridge(readerCartridge);
        setReaderState("ejecting");
      }
      readerDrag.y = clientY;
      if (!desktop.matches && clientY < 80 && !readerScrollFrame) readerScrollFrame = window.requestAnimationFrame(scrollReaderTowardGrid);
      readerDrag.preview.style.transform = `translate3d(${clientX}px, ${clientY}px, 0) translate(-50%, -50%)`;
      return;
    }
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    event.preventDefault();
    pendingMove = { x: event.clientX, y: event.clientY };
    if (!dragFrame) dragFrame = window.requestAnimationFrame(() => {
      dragFrame = 0;
      const point = pendingMove;
      pendingMove = null;
      if (point) moveDraggedItem(point.x, point.y);
    });
  });

  window.addEventListener("pointerup", (event) => {
    if (readerDrag?.pointerId === event.pointerId) {
      const preview = readerDrag.preview;
      const droppedOnGrid = preview && !surface.inert && containsPoint(viewport, event.clientX, event.clientY) &&
        (!panel || containsPoint(panel, event.clientX, event.clientY));
      if (droppedOnGrid) readerDrag.preview = undefined;
      cancelReaderDrag();
      if (droppedOnGrid) ejectProject(preview);
      return;
    }
    if (!drag || drag.pointerId !== event.pointerId) return;
    clearPendingMove();
    const drop = moveDraggedItem(event.clientX, event.clientY, true);
    const { source, pointerId, moved, pushed, readerPreview } = drag;
    if (moved) {
      suppressedClick = source;
      window.setTimeout(() => { if (suppressedClick === source) suppressedClick = null; }, 0);
    }
    if (drop) {
      const thumbnail = drop === "reader" ? readerPreview?.querySelector(".project-archive__item-icon")?.getBoundingClientRect() : undefined;
      cancelDrag();
      if (drop === "reader" && source.dataset.archiveProject) consultProject(source.dataset.archiveProject, thumbnail);
      return;
    }
    drag = null;
    source.classList.remove("is-dragging");
    if (source.hasPointerCapture(pointerId)) source.releasePointerCapture(pointerId);
    if (moved) {
      if (source.dataset.archiveProject) setReaderState(readerProject ? "loaded" : "idle");
      complaints.record([...pushed]);
      saveArchiveState();
    }
  });
  window.addEventListener("pointercancel", (event) => {
    if (drag?.pointerId === event.pointerId) cancelDrag();
    if (readerDrag?.pointerId === event.pointerId) cancelReaderDrag();
  });
  surface.addEventListener("lostpointercapture", cancelDrag);
  window.addEventListener("blur", cancelDrag);
  window.addEventListener("blur", cancelReaderDrag);

  surface.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const source = event.target.closest<ArchiveItem>("[data-archive-item]");
    if (!source) return;
    if (event.detail !== 0 && suppressedClick) {
      event.preventDefault();
      suppressedClick = null;
      return;
    }
    if (source.dataset.archiveArticle) saveArchiveState();
    if (source instanceof HTMLButtonElement && source.dataset.archiveFolder) open(source);
    else if (source.dataset.archiveProject) {
      const selected = consultProject(source.dataset.archiveProject);
      if (!selected) return;
      if (event.detail === 0) selected.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
      if (!desktop.matches) caseArea.scrollIntoView({
        block: "start",
        behavior: reducedMotion.matches ? "auto" : "smooth",
      });
    }
  });

  caseArea.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>("[data-archive-related]");
    const slug = link?.dataset.archiveRelated;
    if (!slug || !cases.some((card) => card.dataset.archiveCase === slug)) return;
    event.preventDefault();
    consultProject(slug)?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  });

  reset.addEventListener("click", () => {
    complaints.reset();
    cancelDrag();
    const firstMoved = items.find((item) => {
      const position = positions.get(item);
      return !item.hasAttribute("data-archive-in-reader") && position && (Math.abs(position.x) > 0.5 || Math.abs(position.y) > 0.5);
    });
    positions.clear();
    itemOrder = 0;
    items.forEach((item) => {
      item.style.removeProperty("--item-x");
      item.style.removeProperty("--item-y");
      item.style.removeProperty("z-index");
    });
    updateResetVisibility();
    if (document.activeElement === reset) firstMoved?.focus({ preventScroll: true });
    saveArchiveState();
    if (announcement) announcement.textContent = "Organização original restaurada.";
  });

  floating.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const file = event.target.closest<HTMLButtonElement>("[data-archive-file]");
    if (file?.dataset.archiveFile) consultProject(file.dataset.archiveFile);
  });
  closeButton.addEventListener("click", () => close());
  dismiss.addEventListener("click", () => close());
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (readerDrag) {
      event.preventDefault();
      cancelReaderDrag();
    } else if (drag) {
      event.preventDefault();
      cancelDrag();
    } else if (activeFolder) {
      event.preventDefault();
      close();
    }
  });

  const constrainItems = () => {
    cancelDrag();
    cancelReaderDrag();
    if (surface.getClientRects().length === 0) return;
    if (!canDrag.matches) {
      updateResetVisibility();
      return;
    }
    const layoutItems = visibleItems();
    const restored = restoreArchivePositions(
      itemOrigins(layoutItems).map((rect) => ({ ...rect, key: itemKey(layoutItems[rect.id]) })),
      Object.fromEntries(layoutItems.map((item) => [itemKey(item), positions.get(item) ?? { x: 0, y: 0 }])),
      { width: viewport.clientWidth, height: Math.max(viewport.clientHeight, surface.offsetHeight) },
    );
    layoutItems.forEach((item) => setItemPosition(item, restored[itemKey(item)] ?? { x: 0, y: 0 }));
    updateResetVisibility();
  };
  window.addEventListener("resize", constrainItems);
  canDrag.addEventListener("change", cancelDrag);
  canDrag.addEventListener("change", cancelReaderDrag);
  reducedMotion.addEventListener("change", () => {
    if (activeFolder && closing && reducedMotion.matches) finishClose(true);
    if (reducedMotion.matches) stopReaderAnimation();
    fileCarousels.forEach((carousel) => carousel.reInit({ duration: reducedMotion.matches ? 0 : 24 }));
  });

  let restoreScroll: (() => void) | undefined;
  let initialSlug: string | null | undefined = initialCase?.dataset.archiveCase;
  window.addEventListener("pagehide", () => {
    if (!archive.closest("[hidden]")) saveArchiveState();
  });
  try {
    const saved = JSON.parse(migrateStorageValue(sessionStorage, stateKey, legacyStateKey) ?? "null") as {
      version?: number;
      items?: Record<string, ItemPosition>;
      selected?: string | null;
      surfaceScroll?: number;
      panelScroll?: number;
      pageScroll?: number;
    } | null;
    if (saved?.version === 1 || saved?.version === 2) {
      items.forEach((item) => {
        const position = saved.items?.[saved.version === 1 ? legacyItemKey(item) : itemKey(item)];
        if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return;
        if (Math.abs(position.x) > 100000 || Math.abs(position.y) > 100000) return;
        if (position.x === 0 && position.y === 0) return;
        positions.set(item, position);
        item.style.setProperty("--item-x", `${position.x}px`);
        item.style.setProperty("--item-y", `${position.y}px`);
      });
      if (saved.selected === null || cases.some((card) => card.dataset.archiveCase === saved.selected)) initialSlug = saved.selected;
      updateResetVisibility();
      restoreScroll = () => {
        if (Number.isFinite(saved.surfaceScroll)) viewport.scrollTop = Math.max(0, saved.surfaceScroll ?? 0);
        if (panel && Number.isFinite(saved.panelScroll)) panel.scrollTop = Math.max(0, saved.panelScroll ?? 0);
        if (Number.isFinite(saved.pageScroll)) window.scrollTo({ top: Math.max(0, saved.pageScroll ?? 0), behavior: "instant" });
      };
    }
  } catch {
    // Ignore unavailable storage and old or malformed layouts.
  }
  if (initialSlug === null) clearReader();
  else if (initialSlug) selectProject(initialSlug);

  return {
    close,
    onShow() {
      restoreScroll?.();
      restoreScroll = undefined;
      constrainItems();
    },
  };
};
