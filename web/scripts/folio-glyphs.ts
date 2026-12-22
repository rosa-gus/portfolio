export const cycleFolioGlyphs = (mark: HTMLElement) => {
  const rows = Array.from(mark.querySelectorAll<HTMLElement>(":scope > span"));
  const initialRows = rows.map((row) => (row.textContent ?? "").trim());
  const rowGlyphs = initialRows.map((row) => row.split(/\s+/));
  // Alternate direction so consecutive rows meet at the same side of the diamond.
  const path = rowGlyphs.flatMap((letters, index) => index % 2 === 0 ? letters : letters.reverse());
  if (path.length < 2) return;

  let offset = 0;
  const timer = window.setInterval(() => {
    offset = (offset + 1) % path.length;
    let position = 0;
    rows.forEach((row, index) => {
      const letters = Array.from({ length: rowGlyphs[index].length }, () => {
        const originalPosition = (position + path.length - offset) % path.length;
        position++;
        return path[originalPosition];
      });
      row.textContent = (index % 2 === 0 ? letters : letters.reverse()).join(" ");
    });
  }, 100);


  return () => {
    window.clearInterval(timer);
    rows.forEach((row, index) => { row.textContent = initialRows[index]; });
  };
};
