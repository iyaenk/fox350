import React, { useState } from 'react';
import {
  BookmarkCheck,
  CheckCircle2,
  Download,
  HardDrive,
  Smartphone,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { INDONESIA_POIS, OFFLINE_REGION_PACKS } from '../data/indonesiaTouringData';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { formatBytesMb } from '../services/offlineStorage';
import {
  OfflineRegionPack,
  OfflineRegionStatus,
  PlannedRoute,
} from '../types/navigation';

interface OfflineManagerPanelProps {
  isOnline: boolean;
  forceOfflineMode: boolean;
  onToggleForceOffline: (val: boolean) => void;
  regionStatuses: Record<string, OfflineRegionStatus>;
  onDownloadRegion: (
    region: OfflineRegionPack,
    onProgress: (pct: number, detail: string) => void
  ) => Promise<void>;
  onDeleteRegion: (regionId: string) => Promise<void>;
  savedRoutes: PlannedRoute[];
  onLoadSavedRoute: (route: PlannedRoute) => void;
  onDeleteSavedRoute: (id: string) => Promise<void>;
}

export const OfflineManagerPanel: React.FC<OfflineManagerPanelProps> = ({
  isOnline,
  forceOfflineMode,
  onToggleForceOffline,
  regionStatuses,
  onDownloadRegion,
  onDeleteRegion,
  savedRoutes,
  onLoadSavedRoute,
  onDeleteSavedRoute,
}) => {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [progressText, setProgressText] = useState('');
  const [showIOSModal, setShowIOSModal] = useState(false);
  const [showAndroidModal, setShowAndroidModal] = useState(false);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const handleDownload = async (region: OfflineRegionPack) => {
    if (downloadingId) return;
    setDownloadingId(region.id);
    setProgressPct(0);
    setProgressText('Menyiapkan paket vektor...');
    try {
      await onDownloadRegion(region, (pct, detail) => {
        setProgressPct(pct);
        setProgressText(detail);
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const downloadedCount = Object.keys(regionStatuses).length;
  const totalBytes = Object.values(regionStatuses).reduce(
    (sum, r) => sum + r.bytesStored,
    0
  );

  return (
    <div className="space-y-5">
      {/* Offline Engine Status + Force Offline Switch */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Peta Vektor &amp; Rute Offline
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {downloadedCount} wilayah terunduh · {formatBytesMb(totalBytes)} tersimpan ·{' '}
              {INDONESIA_POIS.length} titik EV siap offline
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
            {isOnline && !forceOfflineMode ? 'Online' : 'Offline'}
          </span>
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <WifiOff className="w-4 h-4 text-amber-500 shrink-0" />
            <div>
              <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                Mode Offline Penuh
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Hemat kuota &amp; paksa routing graf lokal tanpa internet
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={forceOfflineMode}
            onClick={() => onToggleForceOffline(!forceOfflineMode)}
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
              forceOfflineMode ? 'bg-amber-500' : 'bg-slate-200 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-6 w-6 transform rounded-full bg-white shadow transition-transform ${
                forceOfflineMode ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Android / PWA Install & APK Guide Card */}
      {!isInstalled && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Smartphone className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Pasang di Android / Head Unit
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {isInstallable
                  ? 'Siap dipasang layar penuh seperti aplikasi Android'
                  : 'Pasang langsung via Chrome Android atau bungkus ke APK'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (isInstallable) {
                install();
              } else if (isIOS) {
                setShowIOSModal(true);
              } else {
                setShowAndroidModal(true);
              }
            }}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            {isInstallable ? 'Install App' : 'Panduan Android'}
          </button>
        </div>
      )}

      {/* Offline Vector Region Packs */}
      <div>
        <div className="flex items-center gap-2 mb-2.5">
          <HardDrive className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Paket Peta Vektor Regional
          </h3>
        </div>
        <div className="space-y-2.5">
          {OFFLINE_REGION_PACKS.map((region) => {
            const status = regionStatuses[region.id];
            const isDownloading = downloadingId === region.id;
            return (
              <div
                key={region.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {region.name}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {region.corridor}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
                      {region.roadKm} km jalur · {region.poiCount} lokasi &amp; spot ·{' '}
                      {status ? formatBytesMb(status.bytesStored) : `~${region.estimatedSizeMb} MB`}
                    </p>
                  </div>

                  {status ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-4 h-4" />
                        Siap
                      </span>
                      <button
                        type="button"
                        onClick={() => onDeleteRegion(region.id)}
                        aria-label={`Hapus peta offline ${region.name}`}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!!downloadingId}
                      onClick={() => handleDownload(region)}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Unduh
                    </button>
                  )}
                </div>

                {isDownloading && (
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      <span>{progressText}</span>
                      <span className="font-mono tabular-nums">{progressPct}%</span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all duration-150"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Saved Offline Touring Routes */}
      <div>
        <div className="flex items-center gap-2 mb-2.5">
          <BookmarkCheck className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Rute Touring Tersimpan Offline
          </h3>
        </div>
        {savedRoutes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada rute disimpan. Rencanakan rute di tab Rute lalu tekan &quot;Simpan Offline&quot;.
          </div>
        ) : (
          <div className="space-y-2">
            {savedRoutes.map((route) => (
              <div
                key={route.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => onLoadSavedRoute(route)}
                  className="text-left min-w-0 flex-1"
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {route.title}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                    {route.totalDistanceKm} km · {route.estimatedDurationMin} mnt · Tiba{' '}
                    {Math.round(route.arrivalSocPercent)}%
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteSavedRoute(route.id)}
                  aria-label={`Hapus rute ${route.title}`}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {showIOSModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 p-5 border border-slate-200 dark:border-slate-800 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Pasang di iPhone / iPad
            </h3>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              1. Ketuk tombol <strong>Bagikan (Share)</strong> di bilah Safari.
              <br />
              2. Gulir ke bawah lalu pilih <strong>Tambah ke Layar Utama</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSModal(false)}
              className="mt-4 w-full min-h-[44px] rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-semibold"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {showAndroidModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-5 border border-slate-200 dark:border-slate-800 shadow-xl space-y-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Pasang di Android atau Buat File .APK
            </h3>
            <div className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <div>
                <p className="font-semibold text-slate-900 dark:text-white">
                  1. Langsung Pasang di HP / Head Unit Android (Tanpa PC):
                </p>
                <p className="mt-0.5">
                  Buka URL aplikasi langsung di browser <strong>Google Chrome</strong> (bukan mode iframe), ketuk ikon menu <strong>⋮</strong> di kanan atas, lalu pilih{' '}
                  <strong>Install aplikasi / Tambahkan ke layar utama</strong>. Aplikasi akan terpasang menjadi ikon Android layar penuh dengan peta offline aktif.
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-900 dark:text-white">
                  2. Build File .APK Otomatis di GitHub:
                </p>
                <p className="mt-0.5">
                  Project ini sudah dilengkapi <strong>Capacitor Android</strong> (mendukung rotasi otomatis <strong>Portrait &amp; Landscape</strong>) dan workflow GitHub Actions. Setelah kode di-push ke GitHub, buka tab <strong>Actions → Build FoxRoute Android APK</strong> lalu unduh artefak <strong>FoxRoute-Android-APK</strong> (<code>FoxRoute-Android.apk</code>). Tambahkan GitHub Secret <code>VITE_GOOGLE_MAPS_API_KEY</code> agar APK juga memakai Google Maps live.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowAndroidModal(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
