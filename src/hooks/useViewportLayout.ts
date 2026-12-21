import { useEffect, useState } from 'react';

export interface ViewportLayoutState {
  width: number;
  height: number;
  isLandscape: boolean;
  /** True when screen should render the side-by-side car head unit split layout (landscape >=560px or wide desktop >=1024px). */
  isHeadUnitSplit: boolean;
  /** True on short landscape viewports (e.g. phones in landscape or 800x480 head units, height <= 520px). */
  isCompactLandscape: boolean;
}

function measureViewport(): ViewportLayoutState {
  if (typeof window === 'undefined') {
    return {
      width: 1280,
      height: 800,
      isLandscape: true,
      isHeadUnitSplit: true,
      isCompactLandscape: false,
    };
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  const isLandscape = width > height;
  const isHeadUnitSplit = (isLandscape && width >= 560) || width >= 1024;
  const isCompactLandscape = isHeadUnitSplit && height <= 520;
  return {
    width,
    height,
    isLandscape,
    isHeadUnitSplit,
    isCompactLandscape,
  };
}

export function useViewportLayout(): ViewportLayoutState {
  const [layout, setLayout] = useState<ViewportLayoutState>(measureViewport);

  useEffect(() => {
    const update = () => {
      setLayout(measureViewport());
    };
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return layout;
}
