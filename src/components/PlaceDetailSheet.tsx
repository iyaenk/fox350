import React from 'react';
import {
  Clock,
  ExternalLink,
  Eye,
  Flag,
  Globe,
  Navigation,
  Phone,
  Play,
  Plus,
  Star,
  X,
  Zap,
} from 'lucide-react';
import { haversineKm } from '../data/fox350Physics';
import { GooglePlaceResult } from '../types/navigation';

interface PlaceDetailSheetProps {
  place: GooglePlaceResult;
  gpsLat: number;
  gpsLng: number;
  onClose: () => void;
  onRouteTo: (name: string, lat: number, lng: number, elevM?: number) => void;
  onAddStop?: (name: string, lat: number, lng: number, elevM?: number) => void;
  onSetAsStart?: (name: string, lat: number, lng: number, elevM?: number) => void;
  onStartDirectNav: (name: string, lat: number, lng: number, elevM?: number) => void;
  onOpenStreetView: (lat: number, lng: number, title: string) => void;
}

export const PlaceDetailSheet: React.FC<PlaceDetailSheetProps> = ({
  place,
  gpsLat,
  gpsLng,
  onClose,
  onRouteTo,
  onAddStop,
  onSetAsStart,
  onStartDirectNav,
  onOpenStreetView,
}) => {
  const distKm = haversineKm(gpsLat, gpsLng, place.lat, place.lng);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
      {place.photoUrl && (
        <div className="relative h-40 w-full bg-slate-200 dark:bg-slate-800">
          <img
            src={place.photoUrl}
            alt={place.name}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail tempat"
            className="absolute top-2.5 right-2.5 w-9 h-9 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center backdrop-blur-sm"
          >
            <X className="w-4 h-4" />
          </button>
          {place.photoAttribution && (
            <div className="absolute bottom-1.5 right-2 px-2 py-0.5 rounded bg-black/55 text-[10px] text-white/90">
              Foto: {place.photoAttribution.displayName}
            </div>
          )}
        </div>
      )}

      <div className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
              {place.name}
            </h3>

            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-300">
              {typeof place.rating === 'number' && (
                <span className="inline-flex items-center gap-1 font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                  {place.rating.toFixed(1)}
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                  {place.userRatingCount != null && (
                    <span className="font-normal text-slate-500 dark:text-slate-400">
                      ({place.userRatingCount.toLocaleString('id-ID')})
                    </span>
                  )}
                </span>
              )}
              {place.primaryType && (
                <span className="text-slate-500 dark:text-slate-400">
                  · {place.primaryType}
                </span>
              )}
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                · {distKm.toFixed(1)} km
              </span>
            </div>

            {place.isOpenNow !== null && place.isOpenNow !== undefined && (
              <div className="mt-1 flex items-center gap-1.5 text-xs">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                <span
                  className={`font-semibold ${
                    place.isOpenNow
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {place.isOpenNow ? 'Buka sekarang' : 'Tutup'}
                </span>
              </div>
            )}
          </div>

          {!place.photoUrl && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup detail tempat"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Android Google Maps Primary Action Row */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
          <button
            type="button"
            onClick={() =>
              onRouteTo(place.name, place.lat, place.lng, place.elevationM)
            }
            className="min-h-[40px] px-4 rounded-full bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
          >
            <Navigation className="w-3.5 h-3.5" />
            Rute
          </button>

          {onAddStop && (
            <button
              type="button"
              onClick={() =>
                onAddStop(place.name, place.lat, place.lng, place.elevationM)
              }
              className="min-h-[40px] px-3.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Persinggahan
            </button>
          )}

          {onSetAsStart && (
            <button
              type="button"
              onClick={() =>
                onSetAsStart(place.name, place.lat, place.lng, place.elevationM)
              }
              className="min-h-[40px] px-3.5 rounded-full border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <Flag className="w-3.5 h-3.5 text-[#1A73E8]" />
              Titik Awal
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              onStartDirectNav(place.name, place.lat, place.lng, place.elevationM)
            }
            className="min-h-[40px] px-4 rounded-full bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Mulai
          </button>

          <button
            type="button"
            onClick={() => onOpenStreetView(place.lat, place.lng, place.name)}
            className="min-h-[40px] px-3.5 rounded-full border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors"
          >
            <Eye className="w-3.5 h-3.5 text-[#1A73E8]" />
            Street View
          </button>

          {place.googleMapsURI && (
            <a
              href={place.googleMapsURI}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] px-3.5 rounded-full border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Google Maps
            </a>
          )}
        </div>

        {place.evConnectorSummary && (
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-3 py-2 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300">
            <Zap className="w-4 h-4 shrink-0" />
            <span className="font-medium">Konektor EV: {place.evConnectorSummary}</span>
          </div>
        )}

        {place.editorialSummary && (
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {place.editorialSummary}
          </p>
        )}

        <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-100 dark:border-slate-800">
          {place.formattedAddress && (
            <p className="leading-snug">{place.formattedAddress}</p>
          )}
          {place.elevationM !== undefined && (
            <p className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
              Elevasi {place.elevationM} mdpl · {place.lat.toFixed(5)}, {place.lng.toFixed(5)}
            </p>
          )}
          {place.phone && (
            <div className="flex items-center gap-2 pt-0.5">
              <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="font-mono tabular-nums">{place.phone}</span>
            </div>
          )}
          {place.websiteURI && (
            <div className="flex items-center gap-2">
              <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <a
                href={place.websiteURI}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#1A73E8] dark:text-blue-400 truncate hover:underline"
              >
                {place.websiteURI.replace(/^https?:\/\//, '')}
              </a>
            </div>
          )}
        </div>

        {place.reviews && place.reviews.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Ulasan Google Maps
            </h4>
            <div className="space-y-2">
              {place.reviews.slice(0, 2).map((rev, idx) => (
                <div
                  key={idx}
                  className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-2.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {rev.authorName}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0 inline-flex items-center gap-1">
                      {rev.rating != null && (
                        <>
                          {rev.rating}
                          <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                        </>
                      )}
                      {rev.relativeTime ? ` · ${rev.relativeTime}` : ''}
                    </span>
                  </div>
                  {rev.text && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-3 leading-relaxed">
                      {rev.text}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
