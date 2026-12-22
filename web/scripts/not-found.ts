import { createNotFoundLight } from "./not-found-light";

export const initializeNotFound = () => {
  const page = document.querySelector<HTMLElement>("[data-not-found]");
  const video = page?.querySelector<HTMLVideoElement>("video");
  const back = page?.querySelector<HTMLAnchorElement>("[data-not-found-back]");
  if (!page || !video || !back) return;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let scene = video;
  const updateMotion = () => {
    if (reducedMotion.matches || document.hidden) {
      scene.pause();
      return;
    }

    scene.muted = true;
    void scene.play().catch(() => {});
  };
  scene = createNotFoundLight(page, video, reducedMotion, () => {
    scene = video;
    updateMotion();
  }) ?? video;
  reducedMotion.addEventListener("change", updateMotion);
  document.addEventListener("visibilitychange", updateMotion);
  updateMotion();

  if (!document.referrer || window.history.length < 2) return;
  const previous = new URL(document.referrer);
  const archive = new URL(back.href);
  if (previous.origin !== archive.origin || !previous.pathname.startsWith(archive.pathname)) return;
  if (previous.pathname === window.location.pathname) return;

  back.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    window.history.back();
  });
};
