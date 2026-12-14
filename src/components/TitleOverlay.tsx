import React from 'react';
import { Map as MapIcon } from 'lucide-react';

interface TitleOverlayProps {
  onStart: () => void;
  onOpenMap: () => void;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({ onStart, onOpenMap }) => {
  return (
    <div
      className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-6 md:p-12"
      style={{
        background:
          'linear-gradient(96deg, rgba(8, 12, 18, 0.94) 0%, rgba(8, 12, 18, 0.78) 38%, rgba(8, 12, 18, 0.22) 68%, rgba(8, 12, 18, 0.04) 100%)',
      }}
    >
      {/* Top quiet location header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5 text-[11px] uppercase tracking-[0.2em] text-[#f4f1ea]/70 font-semibold">
          <span className="w-2 h-2 bg-amber-500 inline-block" />
          <span>Caldas, Antioquia</span>
          <span aria-hidden="true">·</span>
          <span>Escala Urbana 1:1</span>
        </div>
      </div>

      {/* Left-third GTA Title Crest & Primary Actions */}
      <div className="max-w-lg my-auto">
        <svg
          viewBox="0 0 470 140"
          className="w-full max-w-[440px] h-auto mb-5"
          role="img"
          aria-label="Caldas: Zona Sur 1:1"
        >
          {/* Aburrá Mountain & Valley Crest */}
          <path
            d="M8 112 L42 40 L68 78 L96 24 L132 112 Z"
            fill="#0b1018"
            fillOpacity="0.65"
            stroke="#f59e0b"
            strokeWidth="3.5"
            strokeLinejoin="round"
          />
          <path d="M54 112 L74 70 L94 112" fill="#f59e0b" fillOpacity="0.24" />
          <path d="M22 112 L118 112" stroke="#f4f1ea" strokeWidth="2.5" strokeOpacity="0.55" />

          {/* Main Display Title */}
          <text
            x="150"
            y="64"
            fill="#f8fafc"
            fontFamily="Barlow Condensed, sans-serif"
            fontWeight="800"
            fontSize="60"
            letterSpacing="2"
          >
            CALDAS
          </text>
          <rect x="150" y="76" width="308" height="34" rx="2" fill="#f59e0b" />
          <text
            x="164"
            y="100"
            fill="#080c12"
            fontFamily="Barlow Condensed, sans-serif"
            fontWeight="800"
            fontSize="21"
            letterSpacing="2.4"
          >
            ZONA SUR · CIUDAD 1:1
          </text>
        </svg>

        <p className="text-sm md:text-[15px] text-[#f4f1ea]/82 leading-relaxed mb-8 max-w-md">
          Explora las calles, manzanas y glorietas reales de Caldas en mundo abierto 3D.
          Navega con radar táctico 1:1, acepta rutas urbanas y evade hasta 6 estrellas policiales.
        </p>

        <div className="flex flex-wrap items-center gap-3 pointer-events-auto">
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStart();
            }}
            className="px-8 py-3.5 bg-amber-500 hover:bg-amber-400 active:translate-y-0.5 text-[#080c12] font-display text-2xl font-extrabold uppercase tracking-wider rounded-sm transition-all cursor-pointer shadow-[0_10px_30px_rgba(245,158,11,0.3)] whitespace-nowrap"
          >
            Jugar ahora
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenMap();
            }}
            className="px-5 py-3.5 border border-white/25 hover:border-amber-400/80 text-[#f4f1ea] font-display text-lg font-bold uppercase tracking-wider rounded-sm transition-colors cursor-pointer flex items-center gap-2 whitespace-nowrap"
            style={{ backgroundColor: 'rgba(11, 16, 24, 0.85)' }}
          >
            <MapIcon className="w-4 h-4 text-amber-400" />
            Mapa 1:1
          </button>
        </div>

        <div className="mt-3 text-[11px] text-[#f4f1ea]/55">
          Pulsa Enter o Espacio para entrar directo a Parque Principal
        </div>
      </div>

      {/* Single flat bottom control hint line */}
      <div className="mb-2 flex flex-wrap items-center gap-2.5 text-[11px] uppercase tracking-wider text-[#f4f1ea]/72">
        <span>WASD Mover</span>
        <span aria-hidden="true">·</span>
        <span>F Subir / Robar</span>
        <span aria-hidden="true">·</span>
        <span>G Mapa 1:1</span>
        <span aria-hidden="true">·</span>
        <span>E Misión</span>
        <span aria-hidden="true">·</span>
        <span>V Cámara</span>
        <span aria-hidden="true">·</span>
        <span>C Clima</span>
        <span aria-hidden="true">·</span>
        <span>Espacio Freno / Sprint</span>
      </div>
    </div>
  );
};
