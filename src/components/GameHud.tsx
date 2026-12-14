import React from 'react';
import {
  Camera,
  CloudFog,
  CloudLightning,
  CloudRain,
  Compass,
  FileText,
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
import { GtaMinimap, type GtaMinimapLiveState } from './GtaMinimap';
import { VehicleHudPreview } from './VehicleHudPreview';

interface GameHudProps {
  hud: HudSnapshot;
  missions: SideMission[];
  missionBoardOpen: boolean;
  minimapLiveRef: React.MutableRefObject<GtaMinimapLiveState>;
  onToggleMissionBoard: () => void;
  onStartMission: (missionId: string) => void;
  onCycleWeather: () => void;
  onCycleCamera: () => void;
  onOpenMap: () => void;
  onOpenDocs: () => void;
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
      return <Sun className="w-3.5 h-3.5 text-amber-400" />;
    case 'rain':
      return <CloudRain className="w-3.5 h-3.5 text-sky-400" />;
    case 'storm':
      return <CloudLightning className="w-3.5 h-3.5 text-indigo-300" />;
    case 'fog':
      return <CloudFog className="w-3.5 h-3.5 text-slate-300" />;
    case 'night':
      return <Moon className="w-3.5 h-3.5 text-amber-200" />;
  }
}

export const GameHud: React.FC<GameHudProps> = React.memo(({
  hud,
  missions,
  missionBoardOpen,
  minimapLiveRef,
  onToggleMissionBoard,
  onStartMission,
  onCycleWeather,
  onCycleCamera,
  onOpenMap,
  onOpenDocs,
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
  const secondaryPct =
    hud.inVehicle && hud.vehicleMaxHp > 0
      ? Math.max(0, Math.min(100, (hud.vehicleHp / hud.vehicleMaxHp) * 100))
      : Math.max(0, Math.min(100, hud.stamina));
  const speedRatio = hud.inVehicle ? Math.max(0, Math.min(1, (hud.speedKmh - 75) / 70)) : 0;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none">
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

      {/* TOP-CENTER: Concise Zone Transition Chip + Active Mission / GPS Strip */}
      <div className="absolute top-[104px] md:top-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 w-[90vw] md:w-auto max-w-md">
        {hud.zoneBanner && (
          <div
            className="px-3 py-1 rounded-sm border border-amber-400/40 shadow-lg"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.88)' }}
          >
            <div className="text-xs font-bold uppercase tracking-wider text-[#f4f1ea] leading-tight">
              {hud.zoneBanner.title}
            </div>
          </div>
        )}

        {hud.activeMission && (
          <div
            className="rounded-sm border-l-2 border-l-emerald-400 border border-white/15 px-3.5 py-2 w-full md:w-auto shadow-lg"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.92)' }}
          >
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-400 truncate">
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
                <div className="font-mono-num text-[11px] text-[#f4f1ea]/75">
                  {Math.ceil(hud.activeMission.timeLeftSec)}s
                </div>
              </div>
            </div>
          </div>
        )}

        {hud.customWaypoint && (
          <div
            className="pointer-events-auto rounded-sm border-l-2 border-l-sky-400 border border-white/15 px-3 py-1.5 flex items-center gap-2.5 shadow-lg"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.92)' }}
          >
            <Navigation className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <div className="text-xs text-[#f4f1ea] truncate max-w-[190px]">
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
            className="rounded-sm border border-amber-400/45 px-3.5 py-1 text-xs font-semibold text-amber-200 max-w-[90vw] truncate shadow-md"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.9)' }}
          >
            {hud.toastText}
          </div>
        )}
      </div>

      {/* TOP-RIGHT: Iconic GTA V Cash + Wanted Stars + Sleek Utility Controls */}
      <div className="absolute top-3 right-3 flex flex-col items-end gap-2">
        {/* Action Bar */}
        <div className="flex items-center gap-1 md:gap-1.5 pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenMap();
            }}
            className="h-7 px-2 sm:h-8 sm:px-3 rounded-sm border border-amber-400/60 text-[11px] font-bold uppercase tracking-wider text-amber-300 hover:bg-amber-500/20 transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.9)' }}
            aria-label="Abrir mapa táctico 1:1 de Caldas"
            title="Mapa 1:1 [G]"
          >
            <MapIcon className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Mapa 1:1</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMissionBoard();
            }}
            className="h-7 w-7 sm:w-auto sm:h-8 sm:px-2.5 rounded-sm border border-white/15 text-[11px] font-semibold text-[#f4f1ea] hover:border-amber-400/70 transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.88)' }}
            aria-label="Misiones secundarias"
            title="Misiones [Tab]"
          >
            <Compass className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Misiones</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenDocs();
            }}
            className="h-7 w-7 sm:w-auto sm:h-8 sm:px-2.5 rounded-sm border border-white/15 text-[11px] font-semibold text-[#f4f1ea] hover:border-emerald-400/70 transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.88)' }}
            aria-label="Analizar documentos"
            title="Documentos [U]"
          >
            <FileText className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden md:inline">Docs</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleWeather();
            }}
            className="h-7 w-7 sm:w-auto sm:h-8 sm:px-2.5 rounded-sm border border-white/15 text-[11px] font-medium text-[#f4f1ea] hover:border-amber-400/70 transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.88)' }}
            aria-label="Cambiar clima dinámico"
            title="Clima [C]"
          >
            <WeatherGlyph weather={hud.weather} />
            <span className="hidden lg:inline">{hud.weatherLabel.split(' · ')[0]}</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleCamera();
            }}
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-sm border border-white/15 text-[#f4f1ea] hover:border-amber-400/70 transition-colors flex items-center justify-center cursor-pointer"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.88)' }}
            aria-label="Cambiar cámara 3D"
            title="Cámara [V]"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-sm border border-white/15 text-[#f4f1ea] hover:border-amber-400/70 transition-colors flex items-center justify-center cursor-pointer"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.88)' }}
            aria-label={hud.muted ? 'Activar sonido' : 'Silenciar sonido'}
            title="Sonido [M]"
          >
            {hud.muted ? (
              <VolumeX className="w-3.5 h-3.5 text-red-400" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            className="hidden sm:flex w-8 h-8 rounded-sm border border-white/15 text-[#f4f1ea] hover:border-amber-400/70 transition-colors items-center justify-center cursor-pointer"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.88)' }}
            aria-label="Reiniciar partida"
            title="Reiniciar [R]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-sm border border-white/15 text-[#f4f1ea] hover:border-amber-400/70 transition-colors flex items-center justify-center cursor-pointer"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.88)' }}
            aria-label="Pausar juego"
            title="Pausar [Esc]"
          >
            <Pause className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* GTA V Cash + Wanted Stars Readout */}
        <div
          className="rounded-sm border border-white/12 px-3 py-1.5 flex flex-col items-end shadow-lg"
          style={{ backgroundColor: 'rgba(9, 13, 19, 0.82)' }}
        >
          <div className="flex items-baseline gap-2.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#f4f1ea]/55 font-mono-num">
              {hud.completedMissionsCount}/5
            </span>
            <span className="font-mono-num text-xl md:text-2xl font-extrabold text-emerald-400 leading-none tracking-tight">
              ${Math.round(hud.cash)}
            </span>
          </div>

          <div
            className="mt-1 flex items-center gap-0.5"
            aria-label={`Nivel de búsqueda ${hud.wantedLevel} de 6`}
          >
            {[1, 2, 3, 4, 5, 6].map((star) => {
              const active = star <= hud.wantedLevel;
              return (
                <svg
                  key={star}
                  viewBox="0 0 20 20"
                  className={`w-3.5 h-3.5 ${
                    active
                      ? hud.wantedEscaping
                        ? 'text-sky-400 fill-sky-400/40 stroke-sky-300'
                        : 'text-amber-400 fill-amber-400'
                      : 'text-white/15 fill-white/10'
                  }`}
                >
                  <path d="M10 1.5l2.55 5.17 5.7.83-4.12 4.02.97 5.68L10 14.52l-5.1 2.68.97-5.68L1.75 7.5l5.7-.83L10 1.5z" />
                </svg>
              );
            })}
          </div>
        </div>

        {/* Quick Mission Board Drawer */}
        {missionBoardOpen && (
          <div
            className="pointer-events-auto w-72 rounded-sm border border-white/15 p-3.5 shadow-xl"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.95)' }}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-2 mb-2.5">
              <span className="font-display text-lg font-bold tracking-wide uppercase text-[#f4f1ea]">
                Misiones
              </span>
              <span className="text-[11px] font-mono-num text-[#f4f1ea]/65">
                {hud.completedMissionsCount}/5
              </span>
            </div>
            <div className="flex flex-col gap-2 max-h-64 overflow-y-auto">
              {missions.map((m) => (
                <div
                  key={m.id}
                  className="rounded-sm border border-white/10 p-2.5 bg-white/[0.03]"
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
                    {m.targetName}
                  </div>
                  <div className="mt-2 flex justify-end">
                    {m.status === 'completed' ? (
                      <span className="text-[11px] font-semibold text-emerald-400">Completada</span>
                    ) : m.status === 'active' ? (
                      <span className="text-[11px] font-semibold text-amber-400">En curso</span>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onStartMission(m.id);
                        }}
                        className="px-2.5 py-1 rounded-sm bg-amber-500 hover:bg-amber-400 text-[#080c12] text-[11px] font-bold uppercase cursor-pointer"
                      >
                        Aceptar
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* BOTTOM-LEFT: Iconic GTA V Rectangular 1:1 Tactical Radar + Integrated Vitality Bars */}
      <div className="absolute bottom-3 left-3 flex flex-col items-start gap-1.5 pointer-events-auto">
        {/* Compact Street + Sector Indicator */}
        <div
          className="px-2 py-0.5 rounded-sm border border-white/15 text-[10px] md:text-[11px] font-semibold text-[#f4f1ea] max-w-[162px] md:max-w-[252px] truncate flex items-center gap-1.5"
          style={{ backgroundColor: 'rgba(9, 13, 19, 0.88)' }}
        >
          <span className="text-amber-400 shrink-0">{hud.sectorName}</span>
          {hud.roadName &&
            !hud.roadName.toLowerCase().includes(hud.sectorName.toLowerCase()) && (
              <>
                <span className="text-white/30">·</span>
                <span className="text-[#f4f1ea]/80 truncate">{hud.roadName}</span>
              </>
            )}
        </div>

        {/* 1:1 Offline Custom GTA V Tactical Minimap */}
        <GtaMinimap
          liveStateRef={minimapLiveRef}
          onOpenFullMap={onOpenMap}
        />

        {/* Integrated GTA V Vitality & Stamina / Vehicle Armor Bars flush under Minimap */}
        <div
          className="w-[162px] md:w-[252px] grid grid-cols-2 gap-1 p-1 rounded-sm border border-white/15"
          style={{ backgroundColor: 'rgba(9, 13, 19, 0.92)' }}
        >
          <div className="h-2 bg-white/10 overflow-hidden" title={`Salud ${Math.round(hud.hp)}`}>
            <div
              className={`h-full transition-all duration-150 ${
                hpPct < 30 ? 'bg-red-500' : 'bg-emerald-500'
              }`}
              style={{ width: `${hpPct}%` }}
            />
          </div>
          <div
            className="h-2 bg-white/10 overflow-hidden"
            title={hud.inVehicle ? 'Integridad vehículo' : 'Resistencia'}
          >
            <div
              className={`h-full transition-all duration-100 ${
                hud.inVehicle ? 'bg-sky-400' : 'bg-amber-400'
              }`}
              style={{ width: `${secondaryPct}%` }}
            />
          </div>
        </div>

        {/* Wanted Escape / Busted Progress Bars when active */}
        {hud.wantedLevel > 0 && hud.wantedEscaping && (
          <div
            className="w-[162px] md:w-[252px] px-2 py-1 rounded-sm border border-sky-400/40"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.92)' }}
          >
            <div className="flex justify-between text-[10px] font-bold uppercase text-sky-300">
              <span>Escapando</span>
              <span className="font-mono-num">{Math.round(hud.wantedEvadeProgress * 100)}%</span>
            </div>
            <div className="mt-0.5 h-1.5 w-full bg-sky-950 overflow-hidden">
              <div
                className="h-full bg-sky-400 transition-all duration-100"
                style={{ width: `${Math.round(hud.wantedEvadeProgress * 100)}%` }}
              />
            </div>
          </div>
        )}

        {hud.bustedProgress > 0.05 && (
          <div
            className="w-[162px] md:w-[252px] px-2 py-1 rounded-sm border border-red-500/50"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.92)' }}
          >
            <div className="flex justify-between text-[10px] font-bold uppercase text-red-400">
              <span>Arresto</span>
              <span className="font-mono-num">{Math.round(hud.bustedProgress * 100)}%</span>
            </div>
            <div className="mt-0.5 h-1.5 w-full bg-red-950 overflow-hidden">
              <div
                className="h-full bg-red-500"
                style={{ width: `${Math.round(hud.bustedProgress * 100)}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* BOTTOM-RIGHT: Boarded Vehicle Preview, Contextual Actions & Speedometer */}
      <div className="absolute bottom-3 right-3 flex flex-col items-end gap-1.5 md:gap-2">
        {hud.vehicleBanner && (
          <div className="hidden md:block">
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
            className="pointer-events-auto px-2.5 md:px-3 py-1.5 rounded-sm border border-amber-400/75 text-[11px] md:text-xs font-bold text-amber-300 cursor-pointer shadow-lg max-w-[186px] md:max-w-none truncate"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.92)' }}
          >
            {hud.inVehicle
              ? '[F] Bajar'
              : `[F] ${hud.nearbyVehicleName}`}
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
            className="pointer-events-auto px-2.5 md:px-3 py-1.5 rounded-sm border border-emerald-400/75 text-[11px] md:text-xs font-bold text-emerald-300 cursor-pointer shadow-lg max-w-[186px] md:max-w-none truncate"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.92)' }}
          >
            [E] {hud.nearbyMissionTitle}
          </button>
        )}

        {hud.inVehicle && (
          <div
            className="rounded-sm border border-white/15 px-3.5 py-2 text-right min-w-[132px] md:min-w-[154px] shadow-lg"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.9)' }}
          >
            <div className="text-[10px] md:text-[11px] font-bold uppercase tracking-wide text-amber-300 truncate">
              {hud.vehicleName}
            </div>
            <div className="flex items-baseline justify-end gap-1.5 mt-0.5">
              <span className="font-mono-num text-2xl md:text-3xl font-extrabold text-[#f8fafc] leading-none">
                {Math.round(hud.speedKmh)}
              </span>
              <span className="text-[10px] font-bold text-[#f4f1ea]/60">KM/H</span>
            </div>
          </div>
        )}
      </div>

      {/* MOBILE TOUCH CONTROLS (<768px only, cleanly above bottom-left 1:1 radar) */}
      <div className="md:hidden fixed bottom-[168px] left-3 right-3 flex items-end justify-between pointer-events-none">
        <div className="grid grid-cols-3 gap-1 pointer-events-auto">
          <div />
          <button
            type="button"
            onPointerDown={() => onTouchInput('up', true)}
            onPointerUp={() => onTouchInput('up', false)}
            onPointerLeave={() => onTouchInput('up', false)}
            className="w-10 h-10 rounded-sm bg-[#0b0f14]/88 border border-white/20 text-sm font-bold"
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
            className="w-10 h-10 rounded-sm bg-[#0b0f14]/88 border border-white/20 text-sm font-bold"
            aria-label="Izquierda"
          >
            ◀
          </button>
          <button
            type="button"
            onPointerDown={() => onTouchInput('down', true)}
            onPointerUp={() => onTouchInput('down', false)}
            onPointerLeave={() => onTouchInput('down', false)}
            className="w-10 h-10 rounded-sm bg-[#0b0f14]/88 border border-white/20 text-sm font-bold"
            aria-label="Abajo"
          >
            ▼
          </button>
          <button
            type="button"
            onPointerDown={() => onTouchInput('right', true)}
            onPointerUp={() => onTouchInput('right', false)}
            onPointerLeave={() => onTouchInput('right', false)}
            className="w-10 h-10 rounded-sm bg-[#0b0f14]/88 border border-white/20 text-sm font-bold"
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
          className="pointer-events-auto px-3.5 h-10 rounded-sm bg-amber-500/95 text-[#080c12] text-xs font-extrabold uppercase"
        >
          Freno / Sprint
        </button>
      </div>
    </div>
  );
});
