import React, { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { AlertCircle, X } from 'lucide-react';
import { checkAndNotifyGmpQuotaError } from '../utils/gmpQuota';

interface StreetViewModalProps {
  lat: number;
  lng: number;
  title: string;
  onClose: () => void;
}

export const StreetViewModal: React.FC<StreetViewModalProps> = ({
  lat,
  lng,
  title,
  onClose,
}) => {
  const streetViewLib = useMapsLibrary('streetView');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const panoRef = useRef<google.maps.StreetViewPanorama | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>('Memuat Google Street View...');

  useEffect(() => {
    if (!streetViewLib || !containerRef.current) return;
    let cancelled = false;

    const sv = new streetViewLib.StreetViewService();
    setStatusMsg('Memuat Google Street View...');

    sv.getPanorama({
      location: { lat, lng },
      radius: 150,
    })
      .then(({ data }) => {
        if (cancelled || !containerRef.current) return;
        const panoId = data.location?.pano;
        if (!panoId) {
          setStatusMsg('Citra Street View belum tersedia di titik ini.');
          return;
        }
        setStatusMsg(null);
        panoRef.current = new streetViewLib.StreetViewPanorama(containerRef.current, {
          pano: panoId,
          pov: { heading: 0, pitch: 0 },
          zoom: 1,
          addressControl: true,
          linksControl: true,
          panControl: true,
          enableCloseButton: false,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        checkAndNotifyGmpQuotaError(err);
        setStatusMsg('Citra Google Street View tidak ditemukan di sekitar lokasi ini.');
      });

    return () => {
      cancelled = true;
      if (panoRef.current) {
        panoRef.current.setVisible(false);
        panoRef.current = null;
      }
    };
  }, [streetViewLib, lat, lng]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex flex-col"
      role="dialog"
      aria-label={`Street View ${title}`}
    >
      <div className="flex items-center justify-between px-4 py-3 bg-slate-950/90 text-white border-b border-slate-800">
        <div className="min-w-0">
          <div className="text-[11px] text-blue-400 font-semibold">Google Street View</div>
          <div className="text-sm font-bold truncate">{title}</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup Street View"
          className="min-h-[44px] min-w-[44px] rounded-full bg-slate-800 hover:bg-slate-700 flex items-center justify-center shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="relative flex-1 w-full bg-slate-900">
        <div ref={containerRef} className="w-full h-full" />
        {statusMsg && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center pointer-events-none">
            <div className="rounded-2xl bg-slate-950/90 border border-slate-800 px-5 py-4 text-xs text-slate-200 max-w-xs flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
