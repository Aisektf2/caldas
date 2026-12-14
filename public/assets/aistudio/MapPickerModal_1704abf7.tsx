import React, { useState } from 'react';
import { AdvancedMarker, Map as GoogleMap, Pin } from '@vis.gl/react-google-maps';
import { MapPin, Navigation, Trash2, X } from 'lucide-react';
import { CALDAS_CENTER, CALDAS_URBAN_BOUNDS, clampToBounds, getSectorName, haversineMeters } from '../game/geo';
import type { CustomWaypoint, LatLng, SideMission } from '../game/types';

interface MapPickerModalProps {
  open: boolean;
  playerPos: LatLng;
  missions: SideMission[];
  customWaypoint: CustomWaypoint | null;
  quotaExceeded: boolean;
  onClose: () => void;
  onSelectDestination: (dest: LatLng, label: string) => void;
  onClearDestination: () => void;
}

const QUICK_SECTORS: Array<{ label: string; lat: number; lng: number }> = [
  { label: 'Parque Principal Santander', lat: 6.09185, lng: -75.63567 },
  { label: 'La Inmaculada · Norte', lat: 6.0992, lng: -75.6356 },
  { label: 'Variante Sur · Autopista', lat: 6.0918, lng: -75.6292 },
  { label: 'La Valeria · Sur', lat: 6.0804, lng: -75.6354 },
  { label: 'Cristo Rey · Occidente', lat: 6.0920, lng: -75.6422 },
];

export const MapPickerModal: React.FC<MapPickerModalProps> = ({
  open,
  playerPos,
  missions,
  customWaypoint,
  quotaExceeded,
  onClose,
  onSelectDestination,
  onClearDestination,
}) => {
  const [previewPin, setPreviewPin] = useState<LatLng | null>(
    customWaypoint ? { lat: customWaypoint.lat, lng: customWaypoint.lng } : null
  );

  if (!open) return null;

  const activePin = previewPin ?? (customWaypoint ? { lat: customWaypoint.lat, lng: customWaypoint.lng } : null);
  const activeSectorLabel = activePin ? getSectorName(activePin.lat, activePin.lng) : null;
  const distM = activePin ? Math.round(haversineMeters(playerPos, activePin)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6"
      style={{ backgroundColor: 'rgba(6, 10, 15, 0.85)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Mapa interactivo de Caldas"
    >
      <div className="w-full max-w-4xl rounded-lg border border-white/15 bg-[#0f151e] overflow-hidden shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#f4f1ea] leading-none">
              Mapa de Caldas · Seleccionar Destino GPS
            </h2>
            <p className="text-xs text-[#f4f1ea]/70 mt-1">
              Haz clic en cualquier calle o sector de Caldas para trazar una ruta 3D en tiempo real.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded border border-white/15 flex items-center justify-center text-[#f4f1ea] hover:border-amber-400 cursor-pointer"
            aria-label="Cerrar mapa"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quick Neighborhood Chips */}
        <div className="px-4 py-2 bg-[#0b0f14]/80 border-b border-white/10 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[#f4f1ea]/55 mr-1">Sectores:</span>
          {QUICK_SECTORS.map((sec) => (
            <button
              key={sec.label}
              type="button"
              onClick={() => {
                setPreviewPin({ lat: sec.lat, lng: sec.lng });
                onSelectDestination({ lat: sec.lat, lng: sec.lng }, sec.label);
              }}
              className="px-2.5 py-1 rounded text-[11px] font-medium border border-white/15 bg-white/[0.04] text-[#f4f1ea] hover:border-sky-400/70 hover:text-sky-300 cursor-pointer transition-colors"
            >
              {sec.label}
            </button>
          ))}
        </div>

        {/* Interactive Google Map Canvas (explicit CSS height required) */}
        <div className="relative w-full h-[52vh] md:h-[58vh] bg-[#141c26]">
          {quotaExceeded ? (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-[#f4f1ea]/80">
              <MapPin className="w-10 h-10 text-amber-400 mb-2" />
              <p className="text-sm font-semibold">Usa los botones de sectores arriba para fijar destino GPS.</p>
            </div>
          ) : (
            <GoogleMap
              mapId="DEMO_MAP_ID"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              defaultCenter={CALDAS_CENTER}
              defaultZoom={16}
              gestureHandling="greedy"
              disableDefaultUI={false}
              streetViewControl={false}
              mapTypeControl={true}
              restriction={{
                latLngBounds: {
                  north: CALDAS_URBAN_BOUNDS.north + 0.004,
                  south: CALDAS_URBAN_BOUNDS.south - 0.004,
                  west: CALDAS_URBAN_BOUNDS.west - 0.004,
                  east: CALDAS_URBAN_BOUNDS.east + 0.004,
                },
                strictBounds: false,
              }}
              onClick={(ev) => {
                const ll = ev.detail.latLng;
                if (!ll) return;
                const clamped = clampToBounds({ lat: ll.lat, lng: ll.lng });
                setPreviewPin(clamped);
                onSelectDestination(clamped, getSectorName(clamped.lat, clamped.lng));
              }}
            >
              {/* Player Live Position */}
              <AdvancedMarker position={playerPos} title="Tu ubicación actual">
                <Pin background="#f59e0b" borderColor="#0b0f14" glyphColor="#0b0f14" />
              </AdvancedMarker>

              {/* Mission Targets */}
              {missions
                .filter((m) => m.status !== 'completed')
                .map((m) => (
                  <AdvancedMarker
                    key={m.id}
                    position={{ lat: m.pickupLat, lng: m.pickupLng }}
                    title={m.title}
                    onClick={() => {
                      const dest = { lat: m.pickupLat, lng: m.pickupLng };
                      setPreviewPin(dest);
                      onSelectDestination(dest, m.title);
                    }}
                  >
                    <Pin background="#10b981" borderColor="#06281e" glyphColor="#ffffff" />
                  </AdvancedMarker>
                ))}

              {/* Selected Custom Destination */}
              {activePin && (
                <AdvancedMarker position={activePin} title="Destino GPS seleccionado">
                  <Pin background="#0ea5e9" borderColor="#ffffff" glyphColor="#ffffff" />
                </AdvancedMarker>
              )}
            </GoogleMap>
          )}
        </div>

        {/* Footer Action Bar */}
        <div className="px-4 py-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 bg-[#0b0f14]">
          <div className="text-xs text-[#f4f1ea]/85 flex items-center gap-2">
            <Navigation className="w-4 h-4 text-sky-400 shrink-0" />
            {activePin ? (
              <span>
                Destino: <strong className="text-sky-300">{activeSectorLabel}</strong> ·{' '}
                <span className="font-mono-num">{distM} m</span>
              </span>
            ) : (
              <span>Toca cualquier punto del mapa para marcar un destino GPS</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {customWaypoint && (
              <button
                type="button"
                onClick={() => {
                  setPreviewPin(null);
                  onClearDestination();
                }}
                className="px-3 py-1.5 rounded border border-white/15 text-xs text-[#f4f1ea]/80 hover:border-red-400/70 hover:text-red-300 flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Limpiar ruta</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded bg-sky-500 hover:bg-sky-400 text-[#0b0f14] text-xs font-bold cursor-pointer"
            >
              Volver a Caldas 3D
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
