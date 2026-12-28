const stampFont = '400 26px "IBM Plex Mono", monospace';
const stampTime = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit", month: "short", year: "numeric",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function drawDownloadStamp(image: HTMLImageElement, savedAt: Date, origin: string) {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");

  const parts = Object.fromEntries(stampTime.formatToParts(savedAt).map(({ type, value }) => [type, value]));
  const month = parts.month.replace(/\.$/, "");
  context.drawImage(image, 0, 0);
  context.font = stampFont;
  context.fillStyle = "#302027";
  context.fillText(`Salvo em ${parts.day} ${month} ${parts.year}, ${parts.hour}h${parts.minute}`, 1040, canvas.height - 136, 440);
  context.fillStyle = "#655055";
  context.fillText(origin, 1040, canvas.height - 92, 440);
  return canvas.toDataURL("image/png");
}

function initializeCardDownload(dialog: HTMLDialogElement) {
  const save = dialog.querySelector<HTMLAnchorElement>("[data-contact-card-origin]");
  const origin = save?.dataset.contactCardOrigin;
  if (!save || !origin) return;

  let baseImage: HTMLImageElement | undefined;
  let loading: Promise<HTMLImageElement> | undefined;
  const prepare = () => {
    if (loading) return loading;
    const image = new Image();
    image.src = save.href;
    loading = Promise.all([image.decode(), document.fonts.load(stampFont)]).then(() => {
      baseImage = image;
      return image;
    }).catch((error) => {
      loading = undefined;
      throw error;
    });
    return loading;
  };

  dialog.addEventListener("popup:open", () => { void prepare().catch(() => {}); });
  save.addEventListener("click", async (event) => {
    const savedAt = new Date();
    event.preventDefault();

    const download = document.createElement("a");
    download.download = save.download;
    download.href = save.href;
    try {
      const image = baseImage ?? await prepare();
      download.href = drawDownloadStamp(image, savedAt, origin);
    } catch {
      // Preserve the original PNG if unavailable fonts, image decoding or Canvas prevent stamping.
    }
    document.body.append(download);
    download.click();
    download.remove();
  });
}

export function initializeContactCard() {
  const dialog = document.querySelector<HTMLDialogElement>("#contact-card");
  const preview = dialog?.querySelector<HTMLElement>("#contact-card-faces");
  const front = dialog?.querySelector<HTMLElement>("[data-contact-card-front]");
  const back = dialog?.querySelector<HTMLElement>("[data-contact-card-back]");
  const flip = dialog?.querySelector<HTMLButtonElement>("[data-contact-card-flip]");
  if (!dialog || !preview || !front || !back || !flip) return;

  initializeCardDownload(dialog);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let turn: { animation: Animation; showBack: boolean } | undefined;

  const showBack = (visible: boolean) => {
    front.inert = visible;
    back.inert = !visible;
    front.setAttribute("aria-hidden", String(visible));
    back.setAttribute("aria-hidden", String(!visible));
    flip.textContent = visible ? "Ver frente" : "Virar cartão";
  };

  const stopTurn = () => {
    const current = turn;
    turn = undefined;
    current?.animation.cancel();
    flip.removeAttribute("aria-disabled");
  };

  flip.addEventListener("click", async () => {
    if (turn) return;
    if (reducedMotion.matches) {
      showBack(back.inert);
      return;
    }

    const edge = "scaleX(0.035)";
    const folded = preview.animate([
      { transform: "scaleX(1)", easing: "cubic-bezier(0.55, 0.02, 0.85, 0.45)" },
      { transform: edge, offset: 200 / 235 },
      { transform: edge },
    ], { duration: 235, fill: "forwards" });
    const current = { animation: folded, showBack: back.inert };
    turn = current;
    flip.setAttribute("aria-disabled", "true");

    try {
      await folded.finished;
      if (turn !== current) return;
      showBack(current.showBack);
      current.animation = preview.animate([
        { transform: edge },
        { transform: "scaleX(1)" },
      ], { duration: 245, easing: "cubic-bezier(0.18, 0.72, 0.28, 1)", fill: "both" });
      folded.cancel();
      await current.animation.finished;
    } catch {
      if (turn === current) showBack(current.showBack);
    } finally {
      if (turn === current) stopTurn();
    }
  });

  reducedMotion.addEventListener("change", () => {
    if (!reducedMotion.matches || !turn) return;
    showBack(turn.showBack);
    stopTurn();
  });
  dialog.addEventListener("popup:closing", stopTurn);
  dialog.addEventListener("popup:open", () => showBack(false));
}
