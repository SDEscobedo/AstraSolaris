// jsdom implements neither matchMedia nor canvas rendering; provide minimal stubs
// so tests about those browser APIs can run without weakening their assertions.
if (typeof window.matchMedia !== 'function') {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
}

HTMLCanvasElement.prototype.getContext = function getContext() {
  return {} as unknown as CanvasRenderingContext2D;
} as unknown as HTMLCanvasElement['getContext'];
