let stylesheet: Promise<void> | undefined;

/** Do not create a canvas before its positioning and vendor styles are ready. */
export function loadMapStyles(): Promise<void> {
  if (stylesheet) return stylesheet;
  stylesheet = new Promise<void>((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/spottr-map.css';
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => {
      link.remove();
      stylesheet = undefined;
      reject(new Error('Map stylesheet could not be loaded'));
    }, { once: true });
    document.head.appendChild(link);
  });
  // Keep the loaded stylesheet across retained tabs and map remounts.
  return stylesheet;
}
