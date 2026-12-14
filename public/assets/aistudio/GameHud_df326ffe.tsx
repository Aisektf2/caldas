import React from 'react';
import {
  Camera,
  CloudFog,
  CloudLightning,
  CloudRain,
  Compass,
  Map as MapIcon,
  Moon,
  Navigation,
  Pause,
  RotateCcw,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { HudSnapshot, SideMission, WeatherType } from '../game/types';
import { VehicleHudPreview } from './VehicleHudPreview';

interface GameHudProps {
  hud: HudSnapshot;
  missions: SideMission[];
  missionBoardOpen: boolean;
  radarCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  onToggleMissionBoard: () => void;
  onStartMission: (missionId: string) => void;
  onCycleWeather: () => void;
  onCycleCamera: () => void;
  onOpenMap: () => void;
  onClearWaypoint: () => void;
  onToggleMute: () => void;
  onPause: () => void;
  onRestart: () => void;
  onTouchInput: (key: 'up' | 'down' | 'left' | 'right' | 'sprintOrBrake', active: boolean) => void;
  onTriggerInteract: () => void;
  onTriggerMissionKey: () => void;
}

function WeatherGlyph({ weather }: { weather: WeatherType }) {
  switch (weather) {
    case 'clear':
      return <Sun className="w-4 h-4 text-amber-400" />;
    case 'rain':
      return <CloudRain className="w-4 h-4 text-sky-400" />;
    case 'storm':
      return <CloudLightning className="w-4 h-4 text-indigo-300" />;
    case 'fog':
      return <CloudFog className="w-4 h-4 text-slate-300" />;
    case 'night':
      return <Moon className="w-4 h-4 text-amber-200" />;
  }
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  missions,
  missionBoardOpen,
  radarCanvasRef,
  onToggleMissionBoard,
  onStartMission,
  onCycleWeather,
  onCycleCamera,
  onOpenMap,
  onClearWaypoint,
  onToggleMute,
  onPause,
  onRestart,
  onTouchInput,
  onTriggerInteract,
  onTriggerMissionKey,
}) => {
  if (hud.phase === 'title') return null;

  const hpPct = Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100));
  const stamPct = Math.max(0, Math.min(100, hud.stamina));
  const speedRatio = hud.inVehicle ? Math.max(0, Math.min(1, (hud.speedKmh - 75) / 70)) : 0;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none">
      {/* Subtle racing speed edge vignette when driving above 75 km/h */}
      {speedRatio > 0.04 && (
        <div
          className="fixed inset-0 pointer-events-none transition-opacity duration-150"
          style={{
            opacity: speedRatio * 0.55,
            background:
              'radial-gradient(ellipse at center, rgba(0,0,0,0) 60%, rgba(245,158,11,0.16) 92%, rgba(245,158,11,0.28) 100%)',
          }}
        />
      )}

      {/* TOP-LEFT: Player Vitality, Cash & 6 Wanted Stars */}
      <div className="absolute top-3 left-3 flex flex-col gap-2">
        <div
          className="rounded-md border border-white/12 px-2.5 py-2 md:px-3.5 md:py-2.5 min-w-[144px] md:min-w-[218px]"
          style={{ backgroundColor: 'rgba(11, 15, 20, 0.88)' }}
        >
          <div className="flex items-baseline justify-between gap-2 md:gap-4">
            <span className="font-mono-num text-lg md:text-2xl font-bold text-emerald-400 leading-none">
              ${Math.round(hud.cash)}
            </span>
            <span className="font-mono-num text-[11px] md:text-xs text-[#f4f1ea]/80">
              HP {Math.round(hud.hp)}
            </span>
          </div>

          {/* Health bar */}
          <div className="mt-1.5 md:mt-2 h-1.5 md:h-2 w-full rounded-sm bg-white/10 overflow-hidden">
            <div
              className={`h-full transition-all duration-150 ${
                hpPct < 30 ? 'bg-red-500' : 'bg-emerald-500'
              }`}
              style={{ width: `${hpPct}%` }}
            />
          </div>

          {/* Stamina / Vehicle Integrity bar */}
          <div className="mt-1 md:mt-1.5 h-1.5 w-full rounded-sm bg-white/10 overflow-hidden">
            <div
              className="h-full bg-amber-400 transition-all duration-100"
              style={{
                width: `${
                  hud.inVehicle && hud.vehicleMaxHp > 0
                    ? Math.max(0, Math.min(100, (hud.vehicleHp / hud.vehicleMaxHp) * 100))
                    : stamPct
                }%`,
              }}
            />
          </div>

          {/* 6-Star Wanted Level */}
          <div className="mt-1.5 md:mt-2 flex items-center justify-between gap-2">
            <div
              className="flex items-center gap-0.5 md:gap-1"
              aria-label={`Nivel de búsqueda ${hud.wantedLevel} de 6`}
            >
              {[1, 2, 3, 4, 5, 6].map((star) => {
                const active = star <= hud.wantedLevel;
                return (
                  <svg
                    key={star}
                    viewBox="0 0 20 20"
                    className={`w-3 h-3 md:w-3.5 md:h-3.5 ${
                      active
                        ? hud.wantedEscaping
                          ? 'text-sky-400 fill-sky-400/35 stroke-sky-300'
                          : 'text-amber-400 fill-amber-400'
                        : 'text-white/20 fill-white/10'
                    }`}
                  >
                    <path d="M10 1.5l2.55 5.17 5.7.83-4.12 4.02.97 5.68L10 14.52l-5.1 2.68.97-5.68L1.75 7.5l5.7-.83L10 1.5z" />
                  </svg>
                );
              })}
            </div>
            <span className="text-[10px] md:text-[11px] text-[#f4f1ea]/65 font-mono-num">
              <span className="sm:hidden">{hud.completedMissionsCount}/5</span>
              <span className="hidden sm:inline">Misiones {hud.completedMissionsCount}/5</span>
            </span>
          </div>

          {/* Escape progress bar when out of police sight */}
          {hud.wantedLevel > 0 && hud.wantedEscaping && (
            <div className="mt-2">
              <div className="flex justify-between text-[10px] font-semibold text-sky-300">
                <span>Escapando</span>
                <span className="font-mono-num">{Math.round(hud.wantedEvadeProgress * 100)}%</span>
              </div>
              <div className="mt-0.5 h-1.5 w-full bg-sky-950 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-sky-400 transition-all duration-100"
                  style={{ width: `${Math.round(hud.wantedEvadeProgress * 100)}%` }}
                />
              </div>
            </div>
          )}

          {hud.bustedProgress > 0.05 && (
            <div className="mt-2">
              <div className="flex justify-between text-[10px] font-semibold text-red-400">
                <span>Arresto en curso</span>
                <span className="font-mono-num">{Math.round(hud.bustedProgress * 100)}%</span>
              </div>
              <div className="mt-0.5 h-1.5 w-full bg-red-950 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-red-500"
                  style={{ width: `${Math.round(hud.bustedProgress * 100)}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* TOP-CENTER: Active Side Mission, Custom GPS Waypoint, or Toast */}
      <div className="absolute top-[104px] md:top-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 w-[92vw] md:w-auto max-w-md">
        {hud.activeMission && (
          <div
            className="rounded-md border border-emerald-500/45 px-4 py-2 w-full md:w-auto"
            style={{ backgroundColor: 'rgba(11, 15, 20, 0.9)' }}
          >
            <div className="flex items-center justify-between gap-5">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-emerald-400 truncate">
                  {hud.activeMission.title} · +${hud.activeMission.rewardCash}
                </div>
                <div className="text-xs text-[#f4f1ea] truncate">
                  {hud.activeMission.objectiveText}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono-num text-sm font-bold text-amber-400">
                  {Math.round(hud.activeMission.distanceM)} m
                </div>
                <div className="font-mono-num text-xs text-[#f4f1ea]/75">
                  {Math.ceil(hud.activeMission.timeLeftSec)}s
                </div>
              </div>
            </div>
          </div>
        )}

        {hud.customWaypoint && (
          <div
            className="pointer-events-auto rounded-md border border-sky-400/50 px-3.5 py-1.5 flex items-center gap-3"
            style={{ backgroundColor: 'rgba(11, 15, 20, 0.9)' }}
          >
            <Navigation className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <div className="text-xs text-[#f4f1ea] truncate max-w-[210px]">
              GPS: <span className="font-semibold text-sky-300">{hud.customWaypoint.label}</span>
            </div>
            <span className="font-mono-num text-xs font-bold text-sky-300 shrink-0">
              {Math.round(hud.customWaypoint.distanceM)} m
            </span>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onClearWaypoint();
              }}
              className="w-5 h-5 rounded hover:bg-white/10 flex items-center justify-center text-[#f4f1ea]/70 hover:text-white cursor-pointer"
              aria-label="Cancelar destino GPS"
              title="Cancelar ruta GPS"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {hud.toastText && !hud.activeMission && (
          <div
            className="rounded-md border border-amber-400/50 px-4 py-2 text-xs font-semibold text-amber-200 max-w-[90vw] truncate"
            style={{ backgroundColor: 'rgba(11, 15, 20, 0.9)' }}
          >
            {hud.toastText}
          </div>
        )}
      </div>

      {/* ZONE TRANSITION BANNER (GTA-style neighborhood arrival) */}
      {hud.zoneBanner && (
        <div className="fixed top-[20%] left-1/2 -translate-x-1/2 text-center pointer-events-none select-none">
          <div
            className="px-6 py-2.5 rounded border border-amber-400/40 shadow-2xl"
            style={{ backgroundColor: 'rgba(11, 15, 20, 0.86)' }}
          >
            <div className="text-[10px] font-bold tracking-[0.22em] uppercase text-amber-400">
              Caldas, Antioquia · {hud.zoneBanner.altitudeM} m s. n. m.
            </div>
            <div className="font-display text-2xl md:text-3xl font-extrabold tracking-wide text-[#f4f1ea] leading-tight">
              {hud.zoneBanner.title}
            </div>
          </div>
        </div>
      )}

      {/* TOP-RIGHT: Map Picker, Missions, Weather, Camera & Utility Controls */}
      <div className="absolute top-3 right-3 flex flex-col items-end gap-2">
        <div className="flex items-center gap-1 md:gap-1.5 pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenMap();
            }}
            className="w-7 h-7 sm:w-auto sm:h-9 sm:px-3 rounded border border-sky-400/45 text-xs font-semibold text-sky-200 hover:border-sky-300 transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'rgba(11, 15, 20, 0.88)' }}
            aria-label="Abrir mapa de Caldas y GPS"
            title="Mapa GPS [G]"
          >
            <MapIcon className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">Mapa</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMissionBoard();
            }}
            className="w-7 h-7 sm:w-auto sm:h-9 sm:px-3 rounded border border-white/15 text-xs font-semibold text-[#f4f1ea] hover:border-amber-400/70 transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'rgba(11, 15, 20, 0.88)' }}
            aria-label="Misiones secundarias"
            title="Misiones secundarias [Tab]"
          >
            <Compass className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Misiones</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleWeather();
            }}
            className="w-7 h-7 sm:w-auto sm:h-9 sm:px-2.5 rounded border border-white/15 text-xs font-medium text-[#f4f1ea] hover:border-amber-400/70 transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'rgba(11, 15, 20, 0.88)' }}
            aria-label="Cambiar clima dinámico"
            title="Cambiar clima [C]"
          >
            <WeatherGlyph weather={hud.weather} />
            <span className="hidden sm:inline">{hud.weatherLabel.split(' · ')[0]}</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleCamera();
            }}
            className="w-7 h-7 sm:w-9 sm:h-9 rounded border border-white/15 text-[#f4f1ea] hover:border-amber-400/70 transition-colors flex items-center justify-center cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 15, 20, 0.88)' }}
            aria-label="Cambiar cámara 3D"
            title="Cámara 3D [V]"
          >
            <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="w-7 h-7 sm:w-9 sm:h-9 rounded border border-white/15 text-[#f4f1ea] hover:border-amber-400/70 transition-colors flex items-center justify-center cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 15, 20, 0.88)' }}
            aria-label={hud.muted ? 'Activar sonido' : 'Silenciar sonido'}
            title="Silenciar [M]"
          >
            {hud.muted ? (
              <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-red-400" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            )}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            className="w-7 h-7 sm:w-9 sm:h-9 rounded border border-white/15 text-[#f4f1ea] hover:border-amber-400/70 transition-colors flex items-center justify-center cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 15, 20, 0.88)' }}
            aria-label="Reiniciar partida"
            title="Reiniciar [R]"
          >
            <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="w-7 h-7 sm:w-9 sm:h-9 rounded border border-white/15 text-[#f4f1ea] hover:border-amber-400/70 transition-colors flex items-center justify-center cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 15, 20, 0.88)' }}
            aria-label="Pausar juego"
            title="Pausar [Esc]"
          >
            <Pause className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        </div>

        {/* Mission Board Drawer */}
        {missionBoardOpen && (
          <div
            className="pointer-events-auto w-72 rounded-md border border-white/15 p-3.5 shadow-xl"
            style={{ backgroundColor: 'rgba(11, 15, 20, 0.94)' }}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-2 mb-2.5">
              <span className="font-display text-lg font-bold tracking-wide text-[#f4f1ea]">
                Misiones en Caldas
              </span>
              <span className="text-[11px] font-mono-num text-[#f4f1ea]/65">
                {hud.completedMissionsCount}/5
              </span>
            </div>
            <div className="flex flex-col gap-2 max-h-64 overflow-y-auto">
              {missions.map((m) => (
                <div
                  key={m.id}
                  className="rounded border border-white/10 p-2.5 bg-white/[0.03]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#f4f1ea] truncate">
                      {m.title}
                    </span>
                    <span className="font-mono-num text-xs font-bold text-emerald-400 shrink-0">
                      +${m.rewardCash}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#f4f1ea]/65 mt-0.5 truncate">
                    Destino: {m.targetName}
                  </div>
                  <div className="mt-2 flex justify-end">
                    {m.status === 'completed' ? (
                      <span className="text-[11px] font-semibold text-emerald-400">
                        Completada
                      </span>
                    ) : m.status === 'active' ? (
                      <span className="text-[11px] font-semibold text-amber-400">
                        En curso
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onStartMission(m.id);
                        }}
                        className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-[#0b0f14] text-[11px] font-bold cursor-pointer"
                      >
                        Aceptar ruta
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* BOTTOM-LEFT: Sector + Elevation + Interactive Radar Minimap */}
      <div className="absolute bottom-9 left-3 flex flex-col items-start gap-1.5">
        <div
          className="px-2.5 py-1 rounded border border-white/12 text-[11px] font-semibold text-[#f4f1ea]/90 flex items-center gap-2"
          style={{ backgroundColor: 'rgba(11, 15, 20, 0.86)' }}
        >
          <span>{hud.sectorName}</span>
          <span className="font-mono-num text-amber-300/90">{hud.altitudeM} m</span>
        </div>
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onOpenMap();
          }}
          className="pointer-events-auto rounded-full cursor-pointer hover:ring-2 hover:ring-sky-400/70 transition-all"
          title="Abrir mapa de Caldas [G]"
          aria-label="Abrir mapa interactivo desde radar"
        >
          <canvas
            ref={radarCanvasRef}
            width={144}
            height={144}
            className="w-[128px] h-[128px] md:w-[144px] md:h-[144px] rounded-full shadow-lg block"
          />
        </button>
      </div>

      {/* BOTTOM-RIGHT: Boarded Vehicle Preview Card, Contextual Actions & Racing Speedometer */}
      <div className="absolute bottom-9 right-3 flex flex-col items-end gap-2">
        {hud.vehicleBanner && (
          <div className="fixed bottom-[266px] right-3 md:static">
            <VehicleHudPreview banner={hud.vehicleBanner} />
          </div>
        )}

        {(hud.nearbyVehicleName || hud.inVehicle) && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerInteract();
            }}
            className="pointer-events-auto px-3 py-1.5 rounded border border-amber-400/70 text-xs font-semibold text-amber-300 cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 15, 20, 0.9)' }}
          >
            {hud.inVehicle
              ? '[F] Bajar del vehículo'
              : `[F] Robar ${hud.nearbyVehicleName}`}
          </button>
        )}

        {hud.nearbyMissionTitle && !hud.activeMission && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerMissionKey();
            }}
            className="pointer-events-auto px-3 py-1.5 rounded border border-emerald-400/70 text-xs font-semibold text-emerald-300 cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 15, 20, 0.9)' }}
          >
            [E] Iniciar: {hud.nearbyMissionTitle}
          </button>
        )}

        {hud.inVehicle && (
          <div
            className="rounded-md border border-white/12 px-3.5 py-2 text-right min-w-[146px]"
            style={{ backgroundColor: 'rgba(11, 15, 20, 0.88)' }}
          >
            <div className="text-[11px] font-medium text-amber-300 truncate">
              {hud.vehicleName}
            </div>
            <div className="flex items-baseline justify-end gap-1.5 mt-0.5">
              <span className="font-mono-num text-3xl font-bold text-[#f4f1ea] leading-none">
                {Math.round(hud.speedKmh)}
              </span>
              <span className="text-[11px] text-[#f4f1ea]/65">KM/H</span>
            </div>
          </div>
        )}
      </div>

      {/* MOBILE TOUCH CONTROLS (<768px only) */}
      <div className="md:hidden fixed bottom-52 left-3 right-3 flex items-end justify-between pointer-events-none">
        <div className="grid grid-cols-3 gap-1 pointer-events-auto">
          <div />
          <button
            type="button"
            onPointerDown={() => onTouchInput('up', true)}
            onPointerUp={() => onTouchInput('up', false)}
            onPointerLeave={() => onTouchInput('up', false)}
            className="w-11 h-11 rounded bg-[#0b0f14]/85 border border-white/20 text-sm font-bold"
            aria-label="Arriba"
          >
            ▲
          </button>
          <div />
          <button
            type="button"
            onPointerDown={() => onTouchInput('left', true)}
            onPointerUp={() => onTouchInput('left', false)}
            onPointerLeave={() => onTouchInput('left', false)}
            className="w-11 h-11 rounded bg-[#0b0f14]/85 border border-white/20 text-sm font-bold"
            aria-label="Izquierda"
          >
            ◀
          </button>
          <button
            type="button"
            onPointerDown={() => onTouchInput('down', true)}
            onPointerUp={() => onTouchInput('down', false)}
            onPointerLeave={() => onTouchInput('down', false)}
            className="w-11 h-11 rounded bg-[#0b0f14]/85 border border-white/20 text-sm font-bold"
            aria-label="Abajo"
          >
            ▼
          </button>
          <button
            type="button"
            onPointerDown={() => onTouchInput('right', true)}
            onPointerUp={() => onTouchInput('right', false)}
            onPointerLeave={() => onTouchInput('right', false)}
            className="w-11 h-11 rounded bg-[#0b0f14]/85 border border-white/20 text-sm font-bold"
            aria-label="Derecha"
          >
            ▶
          </button>
        </div>

        <button
          type="button"
          onPointerDown={() => onTouchInput('sprintOrBrake', true)}
          onPointerUp={() => onTouchInput('sprintOrBrake', false)}
          onPointerLeave={() => onTouchInput('sprintOrBrake', false)}
          className="pointer-events-auto px-4 h-11 rounded bg-amber-500/90 text-[#0b0f14] text-xs font-bold"
        >
          Freno / Sprint
        </button>
      </div>
    </div>
  );
};
